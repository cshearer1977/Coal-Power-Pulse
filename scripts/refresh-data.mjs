// Downloads Ember's monthly release, checks it, and rewrites
// data/ember-monthly.json only when the numbers have changed.
//
//   node scripts/refresh-data.mjs            download from Ember
//   node scripts/refresh-data.mjs a.csv b.csv c.csv  use local copies (world,
//                                      China by province, India by region)

import { readFile, writeFile } from "node:fs/promises";
import { PROVINCES_URL, PROVINCE_COLUMNS, SOURCE_URL, checkProvinces, checkRows, findIncomplete, packProvinces, packRows, parseCsv } from "./ember.mjs";
import { INDIA_URL, checkIndia, packIndia, parseDaily } from "./india.mjs";

const OUTPUT = new URL("../data/ember-monthly.json", import.meta.url);

const download = async (url) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Download failed: ${response.status} ${response.statusText}`);
  return response.text();
};

const readExisting = async () => {
  try {
    return JSON.parse(await readFile(OUTPUT, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
};

const [localFile, localProvinces, localIndia] = process.argv.slice(2);
const rows = parseCsv(localFile ? await readFile(localFile, "utf8") : await download(SOURCE_URL));
const { errors, stats } = checkRows(rows);

console.log(
  `Checked ${rows.length} rows, ${stats.areas} areas. Fuels compared with ${stats.totals} totals; ` +
    `${stats.compared} year-on-year changes compared with Ember's, ${stats.disagreements} differ.`
);
if (errors.length) {
  console.error(`Refresh stopped: ${errors.length} problem(s) in the release.`);
  errors.slice(0, 20).forEach((error) => console.error(`  ${error}`));
  process.exit(1);
}

const incomplete = findIncomplete(rows);
if (incomplete.length) console.log(`Treated as missing, because major fuels are absent: ${incomplete.join(", ").replaceAll("|", " ")}.`);

const packed = packRows(rows);
const existing = await readExisting();

// Provinces feed one figure, so a problem with them keeps their last good data
// and does not hold back the rest of the refresh.
try {
  const provinceRows = parseCsv(localProvinces ? await readFile(localProvinces, "utf8") : await download(PROVINCES_URL), PROVINCE_COLUMNS);
  const problems = checkProvinces(provinceRows);
  if (problems.length) throw new Error(`${problems.length} problem(s), first: ${problems.slice(0, 3).join("; ")}`);
  packed.provinces = packProvinces(provinceRows, packed.months);
  console.log(`Checked ${provinceRows.length} rows for China by province.`);
} catch (error) {
  console.warn(`::warning::China by province was not updated. ${error.message}`);
  // Months only ever extend, so older series still line up with the new list.
  if (existing?.provinces) packed.provinces = existing.provinces;
}

// The same goes for India's grid regions.
try {
  const india = packIndia(parseDaily(localIndia ? await readFile(localIndia, "utf8") : await download(INDIA_URL)), packed.months);
  const problems = checkIndia(india, packed.months);
  if (problems.length) throw new Error(`${problems.length} problem(s), first: ${problems.slice(0, 3).join("; ")}`);
  const newest = (regions) => regions?.[0].demand.findLastIndex((value) => value !== null) ?? -1;
  // A month that was complete before should not disappear.
  if (newest(india) < newest(existing?.india)) throw new Error(`Data now ends in ${packed.months[newest(india)]}, earlier than the ${packed.months[newest(existing.india)]} already published.`);
  packed.india = india;
  console.log(`Checked India's grid regions (through ${packed.months[newest(india)]}).`);
} catch (error) {
  console.warn(`::warning::India's grid regions were not updated. ${error.message}`);
  if (existing?.india) packed.india = existing.india;
}
if (existing) {
  const { updated, ...previous } = existing;
  if (JSON.stringify(previous) === JSON.stringify(packed)) {
    console.log(`No change since ${updated}.`);
    process.exit(0);
  }
}

await writeFile(OUTPUT, `${JSON.stringify({ updated: new Date().toISOString().slice(0, 10), ...packed })}\n`);
console.log(`Wrote data/ember-monthly.json (through ${packed.months.at(-1)}).`);
