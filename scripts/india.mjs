// India's five grid regions: daily demand, wind and solar from Grid-India's
// power supply reports, compiled by Robbie Andrew. Checked, then added up by
// month to line up with the Ember data.

import { START_MONTH } from "./ember.mjs";

export const INDIA_URL = "https://robbieandrew.github.io/india/data/POSOCO_data.csv";

export const REGIONS = { India: "India", NR: "North", WR: "West", SR: "South", ER: "East", NER: "Northeast" };
const FIELDS = { demand: "EnergyMet", wind: "WindGen", solar: "SolarGen" };
const MAX_GAPS = 2; // days in a month that may be missing before it is dropped

const daysIn = (month) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();

// { "NR": { demand: Map(month -> [daily GWh]), ... } }. Blank cells are left out.
export const parseDaily = (text) => {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter(Boolean);
  const header = lines[0].split(",").map((name) => name.replaceAll('"', ""));
  const column = (name) => {
    const index = header.indexOf(name);
    if (index === -1) throw new Error(`Grid-India file no longer has the column "${name}"`);
    return index;
  };
  const date = column("yyyymmdd");
  const series = {};
  const seen = new Set();
  for (const region of Object.keys(REGIONS)) {
    series[region] = Object.fromEntries(Object.entries(FIELDS).map(([key, name]) => [key, { at: column(`${region}: ${name}`), months: new Map() }]));
  }
  for (const line of lines.slice(1)) {
    const cells = line.split(",").map((cell) => cell.replaceAll('"', ""));
    if (!/^\d{8}$/.test(cells[date])) throw new Error(`Unexpected date in the Grid-India file: "${cells[date]}"`);
    if (seen.has(cells[date])) throw new Error(`Duplicate day in the Grid-India file: ${cells[date]}`);
    seen.add(cells[date]);
    const month = `${cells[date].slice(0, 4)}-${cells[date].slice(4, 6)}`;
    if (month < START_MONTH) continue;
    for (const fields of Object.values(series)) {
      for (const { at, months } of Object.values(fields)) {
        if (cells[at] === undefined || cells[at] === "") continue;
        const value = Number(cells[at]);
        if (!Number.isFinite(value) || value < 0) throw new Error(`Unexpected value in the Grid-India file on ${cells[date]}: "${cells[at]}"`);
        if (!months.has(month)) months.set(month, []);
        months.get(month).push(value);
      }
    }
  }
  return series;
};

// Only these regions may leave wind blank: they have none to report. Anywhere
// else a blank or all-zero month is missing data, never a fall in generation.
const NO_WIND = new Set(["ER", "NER"]);

// Monthly TWh on the given months. A month needs all but two of its days, and
// a missing day is filled with the month's daily average. A month that is short
// in any series is dropped from all of them, so that every comparison covers
// the same months in every region.
export const packIndia = (series, months) => {
  const monthly = (region, key, month) => {
    const values = series[region][key].months.get(month) ?? [];
    const sum = values.reduce((acc, value) => acc + value, 0);
    if (key === "wind" && NO_WIND.has(region)) return Math.round(sum) / 1000;
    if (values.length < daysIn(month) - MAX_GAPS) return null;
    if (sum === 0 && region !== "NER") return null;
    return Math.round((sum / values.length) * daysIn(month)) / 1000;
  };
  const packed = Object.entries(REGIONS).map(([code, name]) => ({
    name,
    ...Object.fromEntries(Object.keys(FIELDS).map((key) => [key, months.map((month) => monthly(code, key, month))])),
  }));
  months.forEach((_, i) => {
    if (packed.some((region) => Object.keys(FIELDS).some((key) => region[key][i] === null))) {
      for (const region of packed) for (const key of Object.keys(FIELDS)) region[key][i] = null;
    }
  });
  return packed;
};

export const checkIndia = ([india, ...regions], months) => {
  const errors = [];
  for (const key of Object.keys(FIELDS)) {
    india[key].forEach((national, i) => {
      if (national === null) return;
      const parts = regions.map((region) => region[key][i]);
      const sum = parts.reduce((acc, value) => acc + (value ?? 0), 0);
      if (parts.includes(null) || Math.abs(sum - national) > Math.max(0.05, 0.01 * national)) errors.push(`Regions sum to ${sum.toFixed(2)}, not ${national} TWh: ${key} ${months[i]}`);
    });
  }
  // The newest months may still be incomplete. A gap before them means data
  // that was there has gone, so the refresh keeps its last good copy.
  const last = india.demand.findLastIndex((value) => value !== null);
  india.demand.slice(0, last + 1).forEach((value, i) => {
    if (value === null) errors.push(`Incomplete data for ${months[i]}`);
  });
  if (last + 1 < 24) errors.push("Fewer than 24 complete months");
  return errors;
};
