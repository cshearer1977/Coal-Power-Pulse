// Downloads Ember's monthly release, checks it, and rewrites
// data/ember-monthly.json only when the numbers have changed.
//
//   node scripts/refresh-data.mjs            download from Ember
//   node scripts/refresh-data.mjs file.csv   use a local copy

import { readFile, writeFile } from "node:fs/promises";
import { SOURCE_URL, checkRows, findIncomplete, packRows, parseCsv } from "./ember.mjs";

const OUTPUT = new URL("../data/ember-monthly.json", import.meta.url);

const download = async () => {
  const response = await fetch(SOURCE_URL);
  if (!response.ok) throw new Error(`Ember download failed: ${response.status} ${response.statusText}`);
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

const localFile = process.argv[2];
const rows = parseCsv(localFile ? await readFile(localFile, "utf8") : await download());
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
if (existing) {
  const { updated, ...previous } = existing;
  if (JSON.stringify(previous) === JSON.stringify(packed)) {
    console.log(`No change since ${updated}.`);
    process.exit(0);
  }
}

await writeFile(OUTPUT, `${JSON.stringify({ updated: new Date().toISOString().slice(0, 10), ...packed })}\n`);
console.log(`Wrote data/ember-monthly.json (through ${packed.months.at(-1)}).`);
