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
