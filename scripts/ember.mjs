// Reads Ember's monthly electricity release (CSV), checks it, and packs it
// into the compact structure the dashboard loads.

export const SOURCE_URL =
  "https://files.ember-energy.org/public-downloads/generation/outputs/release_generation_monthly_global.csv";

export const PROVINCES_URL =
  "https://files.ember-energy.org/public-downloads/generation/outputs/release_chn_subnational_generation_monthly.csv";

// 2019 is loaded only as the baseline for 2020 year-on-year changes.
export const START_MONTH = "2019-01";

export const FUELS = [
  "Coal",
  "Gas",
  "Other fossil",
  "Nuclear",
  "Hydro",
  "Wind",
  "Solar",
  "Bioenergy",
  "Other renewables",
];
export const TOTAL = "Total generation";
export const DEMAND = "Demand"; // total generation plus net imports
export const TRADE = "Net imports";

const COLUMNS = {
  area: "Area",
  date: "Date",
  type: "Area type",
  source: "Electricity source",
  generation: "Generation (TWh)",
  generationYoy: "Generation YoY change (%)",
  emissions: "Emissions (MtCO2e)",
};

// The China file has one row per province, and none for demand or trade.
export const PROVINCE_COLUMNS = { ...COLUMNS, area: "Province", type: "ISO 3 code" };

const AREA_NAMES = { EU: "European Union", "China (total)": "China" };

const splitCsvLine = (line) => {
  if (!line.includes('"')) return line.split(",");
  const cells = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (quoted) {
      if (char === '"' && line[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      cells.push(cell);
      cell = "";
    } else cell += char;
  }
  cells.push(cell);
  return cells;
};

const toNumber = (text) => {
  if (text === undefined || text === "") return null;
  const value = Number(text);
  if (!Number.isFinite(value)) throw new Error(`Unexpected non-numeric value in Ember CSV: "${text}"`);
  return value;
};

export const parseCsv = (text, columns = COLUMNS) => {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter(Boolean);
  const header = splitCsvLine(lines[0]);
  const at = Object.fromEntries(
    Object.entries(columns).map(([key, name]) => {
      const index = header.indexOf(name);
      if (index === -1) throw new Error(`Ember CSV no longer has the column "${name}"`);
      return [key, index];
    })
  );
  const wanted = new Set([...FUELS, TOTAL, DEMAND, TRADE]);

  return lines
    .slice(1)
    .map(splitCsvLine)
    .filter((cells) => wanted.has(cells[at.source]) && cells[at.date].slice(0, 7) >= START_MONTH)
    .map((cells) => ({
      area: AREA_NAMES[cells[at.area]] ?? cells[at.area],
      isRegion: cells[at.type] === "Region",
      month: cells[at.date].slice(0, 7),
      source: cells[at.source],
      generation: toNumber(cells[at.generation]),
      generationYoy: toNumber(cells[at.generationYoy]),
      emissions: toNumber(cells[at.emissions]),
    }));
};

const monthRange = (first, last) => {
  const months = [];
  let [year, month] = first.split("-").map(Number);
  for (;;) {
    const label = `${year}-${String(month).padStart(2, "0")}`;
    months.push(label);
    if (label >= last) return months;
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
};

const priorYear = (month) => `${Number(month.slice(0, 4)) - 1}${month.slice(4)}`;

// Any failure here stops the refresh, so the site keeps its last good data.
export const checkRows = (rows, today = new Date()) => {
  const errors = [];
  const byKey = new Map();
  for (const row of rows) {
    const key = `${row.area}|${row.source}|${row.month}`;
    if (byKey.has(key)) errors.push(`Duplicate row: ${key}`);
    byKey.set(key, row);
    if (row.source !== TRADE && row.generation !== null && row.generation < 0) errors.push(`Negative generation: ${key}`);
  }

  const areas = new Set(rows.map((row) => row.area));
  if (areas.size < 80) errors.push(`Only ${areas.size} areas in the release; expected about 99`);
  if (!areas.has("World")) errors.push("World is missing from the release");

  const thisMonth = today.toISOString().slice(0, 7);
  const future = rows.find((row) => row.month > thisMonth);
  if (future) errors.push(`Data dated in the future: ${future.area} ${future.month}`);

  // The nine fuels must add up to the published total in every area and month.
  // This is also what makes it safe to read an absent fuel row as zero.
  let totals = 0;
  let compared = 0;
  let disagreements = 0;
  for (const row of rows) {
    if (row.source === TOTAL) {
      totals += 1;
      const sum = FUELS.reduce((acc, fuel) => acc + (byKey.get(`${row.area}|${fuel}|${row.month}`)?.generation ?? 0), 0);
      if (row.generation === null || Math.abs(sum - row.generation) > 0.02) {
        errors.push(`Fuels sum to ${sum.toFixed(3)}, not ${row.generation} TWh: ${row.area} ${row.month}`);
      }
      // Demand must be generation plus net imports wherever Ember lists both.
      const demand = byKey.get(`${row.area}|${DEMAND}|${row.month}`)?.generation ?? null;
      const supply = row.generation + (byKey.get(`${row.area}|${TRADE}|${row.month}`)?.generation ?? 0);
      if (demand === null || Math.abs(demand - supply) > 0.02) {
        errors.push(`Demand is ${demand}, not ${supply.toFixed(3)} TWh: ${row.area} ${row.month}`);
      }
    } else if (!byKey.has(`${row.area}|${TOTAL}|${row.month}`)) {
      errors.push(`No total generation for ${row.area} ${row.month}`);
    }

    // Our year-on-year arithmetic must reproduce Ember's own published figure.
    const before = byKey.get(`${row.area}|${row.source}|${priorYear(row.month)}`)?.generation;
    if (row.source !== TRADE && row.generationYoy !== null && before > 0.5) {
      compared += 1;
      if (Math.abs((row.generation / before - 1) * 100 - row.generationYoy) > 0.5) disagreements += 1;
    }
  }
  if (compared && disagreements / compared > 0.001) {
    errors.push(`${disagreements} of ${compared} year-on-year changes disagree with Ember's published figures`);
  }

  return { errors, stats: { areas: areas.size, totals, compared, disagreements } };
};

// A month is incomplete when the fuels Ember omits from it supplied more than a
// quarter of the last complete month. Example: Kyrgyzstan, April to June 2026,
// lists solar only, although hydro is most of the country's supply.
const INCOMPLETE_SHARE = 0.25;

export const findIncomplete = (rows) => {
  const areas = new Map();
  for (const row of rows) {
    if (!areas.has(row.area)) areas.set(row.area, new Map());
    const months = areas.get(row.area);
    if (!months.has(row.month)) months.set(row.month, new Map());
    months.get(row.month).set(row.source, row.generation ?? 0);
  }
  const incomplete = [];
  for (const [area, months] of areas) {
    let complete = null;
    for (const month of [...months.keys()].sort()) {
      const values = months.get(month);
      if (complete) {
        const omitted = FUELS.reduce((sum, fuel) => sum + (values.has(fuel) ? 0 : complete.get(fuel) ?? 0), 0);
        if (omitted > INCOMPLETE_SHARE * complete.get(TOTAL)) {
          incomplete.push(`${area}|${month}`);
          continue;
        }
      }
      complete = values;
    }
  }
  return incomplete;
};

// Each area holds one array per fuel, aligned to `months`.
//   null = no data, or incomplete data, for that area and month
//   0    = the month was reported and Ember attributes nothing to the fuel
// A fuel with no generation in any month is left out of the area altogether.
// Demand is also null in months without trade data, for an area that has trade
// data in other months: there it would be generation alone, and comparing the
// two would show a change that never happened. `trade` is false where Ember
// lists no trade in any month, so that demand always equals generation.
export const packRows = (rows) => {
  const months = monthRange(
    START_MONTH,
    rows.reduce((max, row) => (row.month > max ? row.month : max), START_MONTH)
  );
  const position = new Map(months.map((month, index) => [month, index]));
  const areas = new Map();
  const incomplete = new Set(findIncomplete(rows));

  for (const row of rows) {
    if (incomplete.has(`${row.area}|${row.month}`)) continue;
    if (!areas.has(row.area)) {
      areas.set(row.area, { name: row.area, region: row.isRegion, cells: new Map(), reported: new Set() });
    }
    const area = areas.get(row.area);
    const index = position.get(row.month);
    if (row.source === TOTAL) area.reported.add(index);
    area.cells.set(`${row.source}|${index}`, row);
  }

  return {
    months,
    fuels: FUELS,
    areas: [...areas.values()]
      .sort((a, b) => a.name.localeCompare(b.name, "en"))
      .map((area) => {
        const pack = (field) =>
          Object.fromEntries(
            [...FUELS, TOTAL]
              .filter((source) => months.some((_, i) => (area.cells.get(`${source}|${i}`)?.[field] ?? 0) !== 0))
              .map((source) => [
                source,
                months.map((_, i) => (area.reported.has(i) ? area.cells.get(`${source}|${i}`)?.[field] ?? 0 : null)),
              ])
          );
        const value = (source, i) => area.cells.get(`${source}|${i}`)?.generation ?? null;
        const trade = months.some((_, i) => value(TRADE, i) !== null);
        const demand = months.map((_, i) => (area.reported.has(i) && (!trade || value(TRADE, i) !== null) ? value(DEMAND, i) : null));
        return { name: area.name, region: area.region, trade, demand, generation: pack("generation"), emissions: pack("emissions") };
      }),
  };
};

/* ---------- China by province ---------- */

export const PROVINCE_COUNT = 31;

export const checkProvinces = (rows, today = new Date()) => {
  const errors = [];
  const byKey = new Map();
  for (const row of rows) {
    const key = `${row.area}|${row.source}|${row.month}`;
    if (byKey.has(key)) errors.push(`Duplicate row: ${key}`);
    byKey.set(key, row.generation);
    if (row.generation === null || row.generation < 0) errors.push(`Missing or negative generation: ${key}`);
  }
  const names = [...new Set(rows.map((row) => row.area))].filter((name) => name !== "China");
  if (names.length !== PROVINCE_COUNT) errors.push(`${names.length} provinces in the release; expected ${PROVINCE_COUNT}`);
  const months = [...new Set(rows.map((row) => row.month))].sort();
  if (months.at(-1) > today.toISOString().slice(0, 7)) errors.push(`Data dated in the future: ${months.at(-1)}`);

  for (const month of months) {
    for (const name of [...names, "China"]) {
      const total = byKey.get(`${name}|${TOTAL}|${month}`);
      const sum = FUELS.reduce((acc, fuel) => acc + (byKey.get(`${name}|${fuel}|${month}`) ?? 0), 0);
      if (total === undefined || Math.abs(sum - total) > 0.02) errors.push(`Fuels sum to ${sum.toFixed(3)}, not ${total} TWh: ${name} ${month}`);
    }
    // Ember scales provinces to the national figure for each fuel.
    for (const source of ["Coal", TOTAL]) {
      const national = byKey.get(`China|${source}|${month}`);
      const sum = names.reduce((acc, name) => acc + (byKey.get(`${name}|${source}|${month}`) ?? 0), 0);
      if (!(Math.abs(sum - national) <= 0.005 * national)) errors.push(`Provinces sum to ${sum.toFixed(1)}, not ${national} TWh: ${source} ${month}`);
    }
  }
  return errors;
};

// The same shape as the main areas, generation only, with China first.
export const packProvinces = (rows, months) => {
  const values = new Map(rows.map((row) => [`${row.area}|${row.source}|${row.month}`, row.generation]));
  const names = [...new Set(rows.map((row) => row.area))].sort((a, b) => (b === "China") - (a === "China") || a.localeCompare(b, "en"));
  return names.map((name) => ({
    name,
    generation: Object.fromEntries(
      [...FUELS, TOTAL]
        .map((source) => [source, months.map((month) => values.get(`${name}|${source}|${month}`) ?? null)])
        .filter(([, series]) => series.some((value) => value))
    ),
  }));
};
