// Every number on the dashboard comes from this file. No DOM code here, so the
// calculations can be tested on their own (tests/metrics.test.mjs).

export const TOTAL = "Total generation";
export const GROUPS = {
  "Wind and solar": ["Wind", "Solar"],
  Fossil: ["Coal", "Gas", "Other fossil"],
  Clean: ["Nuclear", "Hydro", "Wind", "Solar", "Bioenergy", "Other renewables"],
};

// Below this base (TWh or Mt) a percentage change is mostly noise, so only the
// absolute change is reported.
export const MIN_BASE = 0.05;

export const indexData = (data) => ({
  ...data,
  position: new Map(data.months.map((month, i) => [month, i])),
  byName: new Map(data.areas.map((area) => [area.name, area])),
  // China's own row comes first, then its 31 provinces.
  china: data.provinces?.[0] ?? null,
  provinces: data.provinces?.slice(1) ?? [],
});

// False when Ember shows no generation from the fuel in any month.
export const reports = (area, source) => (GROUPS[source] ?? [source]).some((part) => area.generation[part]);

const isNumber = (value) => typeof value === "number" && Number.isFinite(value);

// Monthly values for one fuel, group or total. null means no data that month.
export const amounts = (area, source, field = "generation") => {
  const total = area.generation[TOTAL];
  const parts = GROUPS[source] ?? [source];
  return total.map((value, i) =>
    value === null ? null : parts.reduce((sum, part) => sum + (area[field][part]?.[i] ?? 0), 0)
  );
};

export const lastReported = (area) => area.generation[TOTAL].findLastIndex(isNumber);

const sumRange = (values, from, to) => {
  if (from < 0) return null;
  let sum = 0;
  for (let i = from; i <= to; i += 1) {
    if (!isNumber(values[i])) return null;
    sum += values[i];
  }
  return sum;
};

// Value of a measure over months from..to. A share is always the ratio of the
// two sums, never an average of monthly shares.
export const measureOver = (area, source, measure, from, to) => {
  const field = measure === "emissions" ? "emissions" : "generation";
  const value = sumRange(amounts(area, source, field), from, to);
  if (measure !== "share" || value === null) return value;
  const total = sumRange(area.generation[TOTAL], from, to);
  return total > 0 ? (value / total) * 100 : null;
};

// current and previous always cover the same calendar months, one year apart.
// change is in TWh, Mt, or percentage points; pct is null for shares and for
// bases too small to support a percentage.
export const compare = (current, previous, measure) => {
  const change = isNumber(current) && isNumber(previous) ? current - previous : null;
  const pct = change !== null && measure !== "share" && previous >= MIN_BASE ? (change / previous) * 100 : null;
  return { current, previous, change, pct };
};

export const comparePeriod = (area, source, measure, from, to) => ({
  from,
  to,
  ...compare(
    measureOver(area, source, measure, from, to),
    measureOver(area, source, measure, from - 12, to - 12),
    measure
  ),
});

export const januaryOf = (index) => index - (index % 12); // months[] starts in January

export const compareMonth = (area, source, measure, i) => comparePeriod(area, source, measure, i, i);
export const compareYearToDate = (area, source, measure, i) =>
  comparePeriod(area, source, measure, januaryOf(i), i);
export const compareLast12 = (area, source, measure, i) => comparePeriod(area, source, measure, i - 11, i);

// Each year split into the months reported so far this year and the rest, so a
// part-year is never set against a full one.
export const yearTotals = (area, source, measure, months, through) =>
  months.flatMap((month, january) => {
    if (!month.endsWith("-01") || january > through) return [];
    const cutoff = january + (through % 12);
    const toDate = measureOver(area, source, measure, january, cutoff);
    const full = january + 11 < months.length ? measureOver(area, source, measure, january, january + 11) : null;
    return toDate === null ? [] : [{ year: Number(month.slice(0, 4)), toDate, full }];
  });

const hasMonths = (area, from, to) => sumRange(area.generation[TOTAL], from, to) !== null;

const countriesOf = (data) => data.areas.filter((area) => !area.region);

// Year-to-date comparison of all areas over one common set of months. Areas
// without every month are listed separately, never mixed in.
export const compareAreas = (data, source, measure, through, regions = false) => {
  const from = januaryOf(through);
  const pool = data.areas.filter((area) => area.region === regions && area.name !== "World");
  const included = pool.filter((area) => hasMonths(area, from, through) && hasMonths(area, from - 12, through - 12));
  const rows = included
    .map((area) => ({ area, ...comparePeriod(area, source, measure, from, through) }))
    .filter((row) => row.current > 0 || row.previous > 0);
  return { from, through, rows, excluded: pool.filter((area) => !included.includes(area)) };
};

// Share of the World figure accounted for by countries that have reported
// through the given month, measured on the same months a year earlier.
export const coverage = (data, source, through) => {
  const from = januaryOf(through);
  const world = measureOver(data.byName.get("World"), source, "generation", from - 12, through - 12);
  const { included } = countriesOf(data).reduce(
    (acc, area) => {
      if (hasMonths(area, from, through) && hasMonths(area, from - 12, through - 12)) {
        acc.included += measureOver(area, source, "generation", from - 12, through - 12);
      }
      return acc;
    },
    { included: 0 }
  );
  return world > 0 ? (included / world) * 100 : null;
};

export const MIN_COVERAGE = 80;

// Default end month for country comparisons: the most recent one for which
// reporting countries make up at least 80% of world generation.
export const defaultThrough = (data) => {
  const latest = data.months.length - 1;
  let best = { index: latest, share: -1 };
  for (let i = latest; i > latest - 12; i -= 1) {
    const share = coverage(data, TOTAL, i) ?? 0;
    if (share >= MIN_COVERAGE) return i;
    if (share > best.share) best = { index: i, share };
  }
  return best.index;
};

/* ---------- what changed alongside gas ---------- */

export const SHIFT_FUELS = ["Gas", "Coal", "Wind and solar", "Hydro", "Nuclear", "Other"];
export const MIN_SHIFT_MONTHS = 3;

// Change in every fuel from a start month to an area's latest month, against
// the same months a year earlier. Never longer than 12 months, so the two
// periods cannot overlap. Changes over all fuels add up to the total's.
export const fuelShift = (area, from) => {
  const to = Math.min(lastReported(area), from + 11);
  if (to - from + 1 < MIN_SHIFT_MONTHS || !hasMonths(area, from, to) || !hasMonths(area, from - 12, to - 12)) return null;
  const total = comparePeriod(area, TOTAL, "generation", from, to);
  const fuels = {};
  const rest = { current: total.current, previous: total.previous };
  for (const fuel of SHIFT_FUELS.slice(0, -1)) {
    fuels[fuel] = comparePeriod(area, fuel, "generation", from, to);
    rest.current -= fuels[fuel].current;
    rest.previous -= fuels[fuel].previous;
  }
  fuels.Other = compare(rest.current, rest.previous, "generation");
  for (const result of Object.values(fuels)) {
    result.share = (result.current / total.current) * 100;
    result.previousShare = (result.previous / total.previous) * 100;
    result.shareChange = result.share - result.previousShare;
  }
  return { area, from, to, total, fuels };
};

// Every country that generates power from gas, each to its own latest month.
export const compareShifts = (data, from) => {
  const users = countriesOf(data).filter((area) => reports(area, "Gas"));
  const rows = users.map((area) => fuelShift(area, from)).filter((row) => row && row.fuels.Gas.previous >= MIN_BASE);
  return { rows, excluded: users.filter((area) => !fuelShift(area, from)), world: fuelShift(data.byName.get("World"), from) };
};

// Where gas fell: the source that rose most, or "Lower generation" when total
// generation fell by at least half as much as gas did.
export const LOWER = "Lower generation";
export const whatRoseMost = ({ fuels, total }) => {
  if (total.change <= fuels.Gas.change / 2) return LOWER;
  const [top] = SHIFT_FUELS.filter((fuel) => fuel !== "Gas").sort((a, b) => fuels[b].change - fuels[a].change);
  return fuels[top].change > 0 ? top : LOWER;
};

// Year-on-year change in each month, for the 12 months before a start month and
// every month since, with the average of each side.
export const beforeAndAfter = (area, source, from) => {
  const months = [];
  for (let i = from - 12; i <= Math.min(lastReported(area), from + 11); i += 1) months.push({ index: i, ...compareMonth(area, source, "generation", i) });
  const average = (rows) => {
    const values = rows.map((row) => row.change).filter(isNumber);
    return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  };
  return { months, before: average(months.filter((m) => m.index < from)), since: average(months.filter((m) => m.index >= from)) };
};

// The same calendar months in every year on record, oldest first, for one area:
// generation by source and in total, and demand (null where it is missing).
export const acrossYears = (area, from, to) => {
  const rows = [];
  for (let shift = Math.floor(from / 12) * 12; shift >= 0; shift -= 12) {
    const [start, end] = [from - shift, to - shift];
    const total = measureOver(area, TOTAL, "generation", start, end);
    if (total === null) continue;
    const fuels = {};
    for (const fuel of SHIFT_FUELS.slice(0, -1)) fuels[fuel] = measureOver(area, fuel, "generation", start, end);
    fuels.Other = total - Object.values(fuels).reduce((sum, value) => sum + value, 0);
    rows.push({ from: start, to: end, total, fuels, demand: sumRange(area.demand ?? [], start, end) });
  }
  return rows;
};

// Change in generation for named areas and for the rest of the world, over the
// months that every one of them has reported. The rest is the world less the
// areas named, so the rows always add up to the world.
export const REST = "Everyone else";
export const growthByArea = (data, names, sources, from) => {
  const world = data.byName.get("World");
  const areas = names.map((name) => data.byName.get(name));
  const to = Math.min(from + 11, ...[world, ...areas].map(lastReported));
  if (to < from || ![world, ...areas].every((area) => hasMonths(area, from, to) && hasMonths(area, from - 12, to - 12))) return null;
  const panels = sources.map((source) => {
    const total = comparePeriod(world, source, "generation", from, to);
    const rows = areas.map((area) => ({ name: area.name, ...comparePeriod(area, source, "generation", from, to) }));
    const sum = (key) => rows.reduce((acc, row) => acc + row[key], 0);
    rows.push({ name: REST, ...compare(total.current - sum("current"), total.previous - sum("previous"), "generation") });
    return { source, world: total, rows };
  });
  return { from, to, panels };
};

/* ---------- growth in demand ---------- */

// Demand and one source over from..to, against the same months `gap` months
// earlier. null when any month is missing.
export const demandShift = (area, source, from, to, gap = 12) => {
  const over = (start, end) => sumRange(area.demand ?? [], start, end);
  const demand = compare(over(from, to), over(from - gap, to - gap), "generation");
  const supply = compare(
    measureOver(area, source, "generation", from, to),
    measureOver(area, source, "generation", from - gap, to - gap),
    "generation"
  );
  return demand.change === null || supply.change === null ? null : { area, from, to, demand, supply };
};

// How far a source's growth covered the growth in demand.
export const MET = { all: "all", half: "half", less: "less", none: "none" };
export const howFarMet = ({ demand, supply }) => {
  if (demand.change < MIN_BASE) return MET.none; // demand did not grow
  // Allow for rounding in the source, or an all-hydro grid could fall just short.
  if (supply.change >= demand.change - 0.01) return MET.all;
  return supply.change >= demand.change / 2 ? MET.half : MET.less;
};

// Every country over up to 12 months from a start month. With whole set, all 12
// months are required; otherwise each country runs to its own latest month.
export const compareDemand = (data, source, from, { gap = 12, whole = false } = {}) => {
  const shift = (area) => {
    const to = whole ? from + 11 : Math.min(lastReported(area), from + 11);
    return to - from + 1 < MIN_SHIFT_MONTHS ? null : demandShift(area, source, from, to, gap);
  };
  const results = countriesOf(data).map((area) => [area, shift(area)]);
  return {
    rows: results.flatMap(([, row]) => row ?? []),
    excluded: results.filter(([, row]) => !row).map(([area]) => area),
    world: shift(data.byName.get("World")),
  };
};

// India's grid regions, India first: demand against wind and solar over up to
// 12 months from a start month, compared with a year earlier.
export const compareRegions = (regions, from) => {
  const to = Math.min(regions[0].demand.findLastIndex(isNumber), from + 11);
  if (to - from + 1 < MIN_SHIFT_MONTHS) return null;
  const change = (values) => compare(sumRange(values, from, to), sumRange(values, from - 12, to - 12), "generation");
  const rows = regions.map((region) => {
    const [demand, wind, solar] = [change(region.demand), change(region.wind), change(region.solar)];
    const supply = compare(wind.current + solar.current, wind.previous + solar.previous, "generation");
    return { name: region.name, from, to, demand, wind, solar, supply };
  });
  if (rows.some((row) => [row.demand, row.wind, row.solar].some((part) => part.change === null))) return null;
  return { from, to, india: rows[0], rows: rows.slice(1) };
};
