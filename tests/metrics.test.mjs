import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { TOTAL, amounts, compareAreas, compareMonth, compareYearToDate, defaultThrough, fuelShift, acrossYears, growthByArea, REST, beforeAndAfter, compareShifts, whatRoseMost, LOWER, compareDemand, compareRegions, howFarMet, indexData, lastReported, measureOver, yearTotals } from "../src/metrics.js";
import { FUELS, checkProvinces, checkRows, findIncomplete, packProvinces, packRows } from "../scripts/ember.mjs";
import { REGIONS, checkIndia, packIndia, parseDaily } from "../scripts/india.mjs";

const months = ["2019", "2020"].flatMap((y) => Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, "0")}`));
const fill = (a, b, bCount = 12) => months.map((_, i) => (i < 12 ? a : i < 12 + bCount ? b : null));
const area = (name, coal, total, region = false) => ({ name, region, generation: { Coal: coal, [TOTAL]: total }, emissions: { Coal: coal, [TOTAL]: coal } });

test("year to date uses the same months in both years", () => {
  const a = area("A", fill(10, 12, 3), fill(20, 20, 3));
  const ytd = compareYearToDate(a, "Coal", "generation", lastReported(a));
  assert.equal(ytd.current, 36);
  assert.equal(ytd.previous, 30);
  assert.ok(Math.abs(ytd.pct - 20) < 1e-9);
});

test("a gap makes a period unavailable rather than understated", () => {
  const coal = fill(10, 12, 6);
  const total = fill(20, 20, 6);
  coal[13] = null;
  total[13] = null;
  assert.equal(compareYearToDate(area("A", coal, total), "Coal", "generation", 17).current, null);
});

test("a phase-out counts as a fall of 100%", () => {
  const a = area("A", fill(1, 0), fill(20, 20));
  assert.equal(compareYearToDate(a, "Coal", "generation", 23).pct, -100);
});

test("tiny bases report no percentage, and shares report points", () => {
  assert.equal(compareMonth(area("A", fill(0.01, 0.03), fill(1, 1)), "Coal", "generation", 12).pct, null);
  const share = compareMonth(area("A", fill(10, 5), fill(20, 20)), "Coal", "share", 12);
  assert.equal(share.change, -25);
  assert.equal(share.pct, null);
});

test("period share is a ratio of sums, not a mean of monthly shares", () => {
  const a = area("A", fill(0, 0), fill(1, 1));
  a.generation.Coal[0] = 90;
  a.generation[TOTAL][0] = 100;
  assert.ok(Math.abs(measureOver(a, "Coal", "share", 0, 1) - (90 / 101) * 100) < 1e-9);
});

test("a part-year is not reported as a full year", () => {
  const years = yearTotals(area("A", fill(10, 12, 3), fill(20, 20, 3)), "Coal", "generation", months, 14);
  assert.deepEqual(years, [{ year: 2019, toDate: 30, full: 120 }, { year: 2020, toDate: 36, full: null }]);
});

test("countries without every month are excluded from the common comparison", () => {
  const data = indexData({ months, areas: [area("World", fill(30, 30), fill(60, 60), true), area("A", fill(10, 12), fill(20, 20)), area("B", fill(10, 12, 2), fill(20, 20, 2))] });
  const result = compareAreas(data, "Coal", "generation", 17);
  assert.deepEqual(result.rows.map((r) => r.area.name), ["A"]);
  assert.deepEqual(result.excluded.map((a) => a.name), ["B"]);
});

test("fuel changes add up to the change in total, over the country's own months", () => {
  const a = area("A", fill(10, 14, 5), fill(30, 31, 5));
  a.generation.Gas = fill(15, 9, 5);
  const shift = fuelShift(a, 12);
  assert.equal(shift.to, 16);
  assert.equal(shift.fuels.Gas.change, -30);
  assert.equal(shift.fuels.Coal.change, 20);
  assert.equal(shift.fuels.Other.change, 15);
  assert.equal(Object.values(shift.fuels).reduce((sum, f) => sum + f.change, 0), shift.total.change);
  assert.equal(whatRoseMost(shift), "Coal");
  const weaker = area("C", fill(10, 11, 5), fill(30, 26, 5));
  weaker.generation.Gas = fill(15, 9, 5);
  assert.equal(whatRoseMost(fuelShift(weaker, 12)), LOWER);
  assert.equal(fuelShift(area("B", fill(1, 1, 2), fill(2, 2, 2)), 12), null);
});

test("before and after averages use only months with a year-earlier figure", () => {
  const long = ["2018", "2019", "2020"].flatMap(() => Array(12).fill(0)).map((_, i) => (i < 12 ? 10 : i < 24 ? 11 : i < 27 ? 14 : null));
  const a = area("A", long, long.map((v) => (v === null ? null : v + 5)));
  const result = beforeAndAfter(a, "Coal", 24);
  assert.equal(result.before, 1);
  assert.equal(result.since, 3);
  assert.equal(result.months.length, 15);
  long[25] = null;
  a.generation[TOTAL][25] = null;
  assert.equal(beforeAndAfter(a, "Coal", 24).since, 3);
});

test("the same months are taken from every year", () => {
  const rows = acrossYears(area("A", fill(10, 12, 5), fill(20, 30, 5)), 14, 16);
  assert.deepEqual(rows.map((r) => [r.from, r.to, r.fuels.Coal, r.total]), [[2, 4, 30, 60], [14, 16, 36, 90]]);
});

test("growth by area ends at the slowest reporter and adds up to the world", () => {
  const data = indexData({ months, areas: [area("World", fill(30, 36, 8), fill(60, 70, 8), true), area("A", fill(10, 14, 8), fill(20, 24, 8)), area("B", fill(5, 4, 6), fill(20, 21, 6))] });
  const { to, panels } = growthByArea(data, ["A", "B"], [TOTAL, "Coal"], 14);
  assert.equal(to, 17);
  assert.deepEqual(panels[1].rows.map((r) => [r.name, r.change]), [["A", 16], ["B", -4], [REST, 12]]);
  for (const panel of panels) assert.equal(panel.rows.reduce((sum, r) => sum + r.change, 0), panel.world.change);
});

test("a fuel absent from a reported month packs as zero; an unreported month as null", () => {
  const row = (source, month, generation) => ({ area: "A", isRegion: false, month, source, generation, generationYoy: null, emissions: 0 });
  const packed = packRows([row("Coal", "2019-01", 1), row("Gas", "2019-01", 9), row(TOTAL, "2019-01", 10), row("Gas", "2019-03", 9), row(TOTAL, "2019-03", 9)]);
  assert.deepEqual(packed.areas[0].generation.Coal, [1, null, 0]);
});

test("a month that omits the main fuel is treated as missing", () => {
  const row = (source, month, generation) => ({ area: "A", isRegion: false, month, source, generation, generationYoy: null, emissions: 0 });
  const month = (m, hydro, solar) => [...(hydro === null ? [] : [row("Hydro", m, hydro)]), row("Solar", m, solar), row(TOTAL, m, (hydro ?? 0) + solar)];
  const rows = [...month("2019-01", 9, 1), ...month("2019-02", null, 1), ...month("2019-03", null, 1), ...month("2019-04", 9, 1)];
  assert.deepEqual(findIncomplete(rows), ["A|2019-02", "A|2019-03"]);
  assert.deepEqual(packRows(rows).areas[0].generation.Solar, [1, null, null, 1]);
});

test("demand growth is compared over the same months, and grouped by how much was met", () => {
  const make = (name, clean, demand, region = false) => ({ ...area(name, fill(1, 1, 6), fill(20, 20, 6), region), demand, generation: { Wind: clean, [TOTAL]: fill(20, 20, 6) } });
  const data = indexData({ months, areas: [
    make("World", fill(1, 5, 6), fill(20, 25, 6), true), make("All", fill(1, 4, 6), fill(20, 23, 6)), make("Half", fill(1, 3, 6), fill(20, 24, 6)),
    make("Less", fill(1, 2, 6), fill(20, 24, 6)), make("None", fill(1, 2, 6), fill(20, 19, 6)), make("Gap", fill(1, 2, 6), fill(20, 21, 4)),
  ] });
  const { rows, excluded, world } = compareDemand(data, "Wind and solar", 12);
  assert.deepEqual(rows.map(howFarMet), ["all", "half", "less", "none"]);
  assert.deepEqual([rows[0].demand.change, rows[0].supply.change, world.demand.change], [18, 18, 30]);
  assert.deepEqual(excluded.map((a) => a.name), ["Gap"]);
  assert.equal(compareDemand(data, "Wind and solar", 12, { whole: true }).rows.length, 0);
});

test("demand is missing where trade data drops out, and equals generation where there is none", () => {
  const row = (name, source, month, generation) => ({ area: name, isRegion: false, month, source, generation, generationYoy: null, emissions: 0 });
  const month = (name, m, imports) => [row(name, "Coal", m, 10), row(name, TOTAL, m, 10), row(name, "Demand", m, 10 + (imports ?? 0)), ...(imports === null ? [] : [row(name, "Net imports", m, imports)])];
  const packed = packRows([...month("A", "2019-01", -2), ...month("A", "2019-02", null), ...month("B", "2019-01", null), ...month("B", "2019-02", null)]);
  assert.deepEqual(packed.areas.map((a) => [a.trade, a.demand]), [[true, [8, null]], [false, [10, 10]]]);
});

test("the refresh check rejects fuels that do not add up", () => {
  const rows = [{ area: "World", isRegion: true, month: "2019-01", source: "Coal", generation: 1, generationYoy: null, emissions: 1 }, { area: "World", isRegion: true, month: "2019-01", source: TOTAL, generation: 5, generationYoy: null, emissions: 1 }];
  assert.ok(checkRows(rows).errors.some((e) => e.includes("Fuels sum to")));
});

test("published data: fuels sum to totals and the default window is usable", async () => {
  const data = indexData(JSON.parse(await readFile(new URL("../data/ember-monthly.json", import.meta.url), "utf8")));
  assert.ok(data.months[0].endsWith("-01"));
  for (const a of data.areas) {
    const parts = FUELS.map((fuel) => amounts(a, fuel));
    a.generation[TOTAL].forEach((total, i) => {
      if (total !== null) assert.ok(Math.abs(parts.reduce((s, p) => s + p[i], 0) - total) < 0.02, `${a.name} ${data.months[i]}`);
    });
  }
  for (const a of data.areas) if (!a.trade) assert.deepEqual(a.demand, a.generation[TOTAL], a.name);
  assert.ok(compareAreas(data, TOTAL, "generation", defaultThrough(data)).rows.length > 30);
});

test("provinces must add up to the national figure", () => {
  const row = (area, source, generation) => ({ area, month: "2019-01", source, generation });
  const names = Array.from({ length: 31 }, (_, i) => `P${String(i).padStart(2, "0")}`);
  const rows = (national) => [...names.flatMap((name) => [row(name, "Coal", 2), row(name, TOTAL, 2)]), row("China", "Coal", national), row("China", TOTAL, national)];
  assert.deepEqual(checkProvinces(rows(62)), []);
  assert.ok(checkProvinces(rows(70)).some((e) => e.startsWith("Provinces sum to")));
  assert.ok(checkProvinces(rows(62).slice(2)).some((e) => e.includes("30 provinces")));
  const packed = packProvinces(rows(62), ["2019-01", "2019-02"]);
  assert.deepEqual([packed[0].name, packed.length, packed[1].generation.Coal], ["China", 32, [2, null]]);
});

test("daily grid data adds up to months, and incomplete months are dropped", () => {
  const codes = Object.keys(REGIONS);
  const header = ["yyyymmdd", ...codes.flatMap((c) => [`${c}: EnergyMet`, `${c}: WindGen`, `${c}: SolarGen`])].join(",");
  const day = (date) => [date, ...codes.flatMap((c) => (c === "India" ? [500, 30, 50] : [100, ["ER", "NER"].includes(c) ? "" : 10, 10]))].join(",");
  const days = (month, n) => Array.from({ length: n }, (_, i) => day(`${month}${String(i + 1).padStart(2, "0")}`));
  const packed = packIndia(parseDaily([header, ...days("201901", 31), ...days("201902", 27), ...days("201903", 10)].join("\n")), ["2019-01", "2019-02", "2019-03"]);
  assert.deepEqual(packed[0].demand, [15.5, 14, null]);
  assert.deepEqual(packed.find((r) => r.name === "East").wind, [0, 0, null]);
  assert.deepEqual(checkIndia(packed, []), ["Fewer than 24 complete months"]);
  packed[1].demand[0] = 9;
  assert.ok(checkIndia(packed, ["2019-01"])[0].startsWith("Regions sum to"));
});

test("blank wind is missing data, except where a region has none to report", () => {
  const codes = Object.keys(REGIONS);
  const months = Array.from({ length: 26 }, (_, i) => `${2019 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`);
  const header = ["yyyymmdd", ...codes.flatMap((c) => [`${c}: EnergyMet`, `${c}: WindGen`, `${c}: SolarGen`])].join(",");
  const build = (isBlank) => packIndia(parseDaily([header, ...months.flatMap((month) => Array.from({ length: new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 0).getDate() }, (_, d) => [
    `${month.replace("-", "")}${String(d + 1).padStart(2, "0")}`,
    ...codes.flatMap((c) => (c === "India" ? [500, isBlank(c, month) ? "" : 30, 50] : [100, ["ER", "NER"].includes(c) || isBlank(c, month) ? "" : 10, 10])),
  ].join(",")))].join("\n")), months);

  assert.deepEqual(checkIndia(build(() => false), months), []);
  // Every wind column blank in the newest month: that month is left out.
  const latest = build((_, month) => month === "2021-02");
  assert.deepEqual(checkIndia(latest, months), []);
  for (const region of latest) for (const key of ["demand", "wind", "solar"]) assert.equal(region[key].at(-1), null);
  assert.equal(compareRegions(latest, 22).to, 24);
  // One region blank is enough. An older blank month stops the refresh.
  assert.equal(build((c, month) => c === "WR" && month === "2021-02")[0].demand.at(-1), null);
  assert.deepEqual(checkIndia(build((_, month) => month === "2020-06"), months), ["Incomplete data for 2020-06"]);
  assert.ok(checkIndia(build(() => true), months).includes("Fewer than 24 complete months"));
});

test("published data: India's regions add up to India", async () => {
  const data = indexData(JSON.parse(await readFile(new URL("../data/ember-monthly.json", import.meta.url), "utf8")));
  const { india, rows } = compareRegions(data.india, data.position.get("2026-03"));
  for (const key of ["demand", "wind", "solar"]) assert.ok(Math.abs(rows.reduce((sum, r) => sum + r[key].change, 0) - india[key].change) < 0.5, key);
});

test("published data: provincial coal changes add up to China's", async () => {
  const data = indexData(JSON.parse(await readFile(new URL("../data/ember-monthly.json", import.meta.url), "utf8")));
  const from = data.position.get("2026-03");
  const sum = data.provinces.reduce((acc, p) => acc + fuelShift(p, from).fuels.Coal.change, 0);
  assert.equal(data.provinces.length, 31);
  assert.ok(Math.abs(sum - fuelShift(data.china, from).fuels.Coal.change) < 2);
});

test("published data: every country's fuel changes add up", async () => {
  const data = indexData(JSON.parse(await readFile(new URL("../data/ember-monthly.json", import.meta.url), "utf8")));
  const { rows, world } = compareShifts(data, data.position.get("2026-03"));
  assert.ok(rows.length > 30 && world);
  for (const r of rows) assert.ok(Math.abs(Object.values(r.fuels).reduce((s, f) => s + f.change, 0) - r.total.change) < 1e-6, r.area.name);
});
