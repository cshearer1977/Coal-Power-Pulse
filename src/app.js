import * as M from "./metrics.js";
import * as C from "./charts.js";
import { downloadCsv, downloadFigure } from "./export.js";
import { CURRENT_YEAR, EARLIER_YEAR, FUEL_COLORS, PREVIOUS_YEAR, highlightColor } from "./theme.js";

const FIRST_YEAR = 2020;
const SOURCE = "Source: Ember, Monthly Electricity Data (CC BY 4.0).";
const MEASURES = {
  generation: { label: "Generation (TWh)", unit: "TWh", subtitle: "in terawatt-hours (TWh)" },
  share: { label: "Share of generation (%)", unit: "%", subtitle: "as a share of total generation (%)" },
  emissions: { label: "Lifecycle emissions (MtCO₂e)", unit: "MtCO₂e", subtitle: "in million tonnes of CO₂ equivalent (MtCO₂e)" },
};

const $ = (id) => document.getElementById(id);
const setText = (id, text) => { $(id).textContent = text; };
const escape = (text) => String(text).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const cap = (text) => text[0].toUpperCase() + text.slice(1);

let data;
const state = { area: "World", fuel: "Coal", measure: "generation", through: 0, scope: "countries", sort: "current", descending: true, highlighted: new Set() };

/* ---------- wording and number formats ---------- */

const MINUS = "−";
const number = (value, digits) => Math.abs(value).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const digitsFor = (value) => (Math.abs(value) >= 100 || value === 0 ? 0 : Math.abs(value) >= 1 ? 1 : 2);
const unit = () => MEASURES[state.measure].unit;
const withUnit = (text) => (state.measure === "share" ? `${text}%` : `${text} ${unit()}`);
const plain = (value) => (value === null ? "–" : number(value, state.measure === "share" ? 1 : digitsFor(value)));
const amount = (value) => (value === null ? "–" : withUnit(plain(value)));
const signed = (value, digits) => {
  const text = number(value, digits);
  return Number(text.replace(/,/g, "")) === 0 ? text : `${value < 0 ? MINUS : "+"}${text}`;
};
const changeText = (value) => {
  if (value === null) return "–";
  if (state.measure === "share") return `${signed(value, 1)} pts`;
  return `${signed(value, digitsFor(value))} ${unit()}`;
};
const pctText = (value) => (value === null ? "–" : `${signed(value, 1)}%`);
const axisFormat = (value) => {
  const text = `${value < 0 ? MINUS : ""}${Math.abs(value).toLocaleString("en-US", { maximumFractionDigits: 3 })}`;
  return state.measure === "share" ? `${text}%` : `${text} ${state.measure === "emissions" ? "Mt" : "TWh"}`;
};
const changeAxisFormat = (value) => (state.measure === "share" ? axisFormat(value).replace("%", " pts") : axisFormat(value));

const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const yearOf = (i) => Number(data.months[i].slice(0, 4));
const monthName = (i) => LONG[i % 12];
const monthYear = (i) => `${monthName(i)} ${yearOf(i)}`;
const shortMonthYear = (i) => `${monthName(i).slice(0, 3)} ${yearOf(i)}`;
const span = (i) => (i % 12 === 0 ? "January" : `January–${monthName(i)}`);

const THE = new Set(["United States", "United Kingdom", "Netherlands", "Dominican Republic", "European Union", "G7", "G20", "OECD"]);
const areaPhrase = (name) => (THE.has(name) ? `the ${name}` : name.replace(/^The /, "the "));
const inArea = (name) => (name === "World" ? "worldwide" : `in ${areaPhrase(name)}`);
const fuelPhrase = (fuel) => (fuel === M.TOTAL ? "total" : fuel.toLowerCase());
const subject = (fuel = state.fuel) => {
  if (state.measure === "share") return `${fuelPhrase(fuel)}’s share of generation`;
  if (state.measure === "emissions") return fuel === M.TOTAL ? "power sector emissions" : `emissions from ${fuelPhrase(fuel)} power`;
  return fuel === M.TOTAL ? "electricity generation" : `${fuelPhrase(fuel)} generation`;
};

const be = () => (state.measure === "emissions" ? "were" : "was");

const movement = (result) => {
  if (result.change === null) return null;
  const size = result.pct === null ? result.change : result.pct;
  if (result.current === 0) return `${be()} zero`;
  if (Number(Math.abs(size).toFixed(result.pct === null ? 2 : 1)) === 0) return `${be()} unchanged`;
  const by = result.pct === null
    ? `by ${state.measure === "share" ? `${number(result.change, 1)} points` : withUnit(number(result.change, digitsFor(result.change)))}`
    : `${number(result.pct, 1)}%`;
  return `${size > 0 ? "rose" : "fell"} ${by}`;
};

const tipRow = (label, value, color) => `<div>${color ? `<i style="background:${color}"></i>` : ""}${escape(label)}: ${escape(value)}</div>`;
const comparisonTip = (title, result) =>
  `<strong>${escape(title)}</strong>${tipRow(yearOf(result.to), amount(result.current))}${tipRow(yearOf(result.to) - 1, amount(result.previous))}` +
  tipRow("Change", `${changeText(result.change)}${result.pct === null ? "" : ` (${pctText(result.pct)})`}`);

// "India had the largest rise in coal generation, and the United States the
// largest fall". Movements too small to matter are not named.
const moversTitle = (rows, nameOf, what) => {
  const least = state.measure === "share" ? 0.05 : M.MIN_BASE;
  const rising = rows.filter((r) => r.change >= least).sort((a, b) => b.change - a.change);
  const falling = rows.filter((r) => r.change <= -least).sort((a, b) => a.change - b.change);
  const [up, down] = [rising[0] && nameOf(rising[0]), falling[0] && nameOf(falling[0])];
  if (up && down) return `${cap(up)} had the largest rise in ${what}, and ${rows.filter((r) => r.change < 0).length === 1 ? `only ${down} fell` : `${down} the largest fall`}`;
  if (up) return `${cap(up)} had the largest rise in ${what}`;
  if (down) return `${cap(down)} had the largest fall in ${what}`;
  return null;
};

/* ---------- downloads ---------- */

// Filled in as each figure is drawn, so a file always matches what is shown.
const tables = {};
const changeUnit = () => (state.measure === "share" ? "percentage points" : unit());
const hasPct = () => state.measure !== "share";
const withPct = (cells, pct) => (hasPct() ? [...cells, pct] : cells);

const slug = (text) => text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const fileName = (figure) => {
  const last = M.lastReported(data.byName.get(state.area));
  const parts = {
    years: [state.area, state.fuel, state.measure, "by-month", data.months[last]],
    change: [state.area, state.fuel, state.measure, "yearly-change", data.months[last]],
    annual: [state.area, state.fuel, state.measure, "by-year", data.months[last]],
    mix: [state.area, "fuel-mix", state.measure, data.months[last]],
    monthly: [state.area, "all-fuels", state.measure, "by-month", data.months[last]],
    areas: [state.scope, state.fuel, state.measure, `jan-to-${data.months[state.through]}`],
  }[figure];
  return ["power-pulse", ...parts.map(slug)].join("_");
};

/* ---------- editable text ---------- */

// Rewritten titles, subtitles and footers. Each belongs to one figure and one
// selection, so custom wording can never appear above different data. Edits
// last until the page is reloaded.
const FIGURES = ["years", "change", "annual", "mix", "monthly", "areas"];
const FIELDS = { title: "Title", subtitle: "Subtitle", note: "Footer" };
const edits = new Map();
const editKey = (figure, field) => `${fileName(figure)}/${field}`;
const isEdited = (figure) => Object.keys(FIELDS).some((field) => edits.has(editKey(figure, field)));

const applyEdits = () => {
  for (const figure of FIGURES) {
    for (const field of Object.keys(FIELDS)) {
      const text = edits.get(editKey(figure, field));
      $(`${figure}-${field}`).classList.toggle("edited", text !== undefined);
      if (text !== undefined) setText(`${figure}-${field}`, text);
    }
    const reset = document.querySelector(`[data-figure="${figure}"] .reset`);
    if (reset) reset.hidden = !isEdited(figure);
  }
};

const addEditor = (bar) => {
  const key = bar.dataset.figure;
  const figure = bar.closest("figure");
  const fields = Object.keys(FIELDS).map((field) => ({ field, node: $(`${key}-${field}`) }));
  const row = document.createElement("div");
  row.className = "downloads no-export";
  row.innerHTML = '<button type="button" class="edit" aria-pressed="false">Edit text</button><button type="button" class="reset" hidden>Reset text</button><span role="status"></span>';
  row.dataset.figure = key;
  const [edit, reset, status] = row.children;

  const setEditing = (on) => {
    figure.classList.toggle("editing", on);
    edit.textContent = on ? "Done" : "Edit text";
    edit.setAttribute("aria-pressed", on);
    status.textContent = on ? "Click the title, subtitle or footer to change it. Edits stay with this selection until you reload the page." : "";
    for (const { field, node } of fields) {
      if (on) {
        node.setAttribute("contenteditable", "plaintext-only");
        if (node.contentEditable !== "plaintext-only") node.setAttribute("contenteditable", "true"); // older browsers
        node.setAttribute("role", "textbox");
        node.setAttribute("aria-multiline", "true");
        node.setAttribute("aria-label", FIELDS[field]);
      } else for (const name of ["contenteditable", "role", "aria-multiline", "aria-label"]) node.removeAttribute(name);
    }
  };

  for (const { field, node } of fields) {
    // The hint about highlighting years is for the page, not part of the footer.
    node.addEventListener("focus", () => node.querySelector(".no-export")?.remove());
    node.addEventListener("input", () => {
      edits.set(editKey(key, field), node.innerText.replace(/\u00a0/g, " ").trim());
      node.classList.add("edited");
      reset.hidden = false;
    });
    node.addEventListener("paste", (event) => {
      if (node.contentEditable === "plaintext-only") return;
      event.preventDefault();
      document.execCommand("insertText", false, event.clipboardData.getData("text/plain"));
    });
    node.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      setEditing(false);
      edit.focus();
    });
  }
  edit.addEventListener("click", () => {
    const on = !figure.classList.contains("editing");
    setEditing(on);
    if (on) fields[0].node.focus();
  });
  reset.addEventListener("click", () => {
    for (const { field } of fields) edits.delete(editKey(key, field));
    render();
    edit.focus({ preventScroll: true });
  });
  bar.after(row);
};

const addDownloads = () => {
  for (const bar of document.querySelectorAll(".downloads")) {
    const key = bar.dataset.figure;
    const figure = bar.closest("figure");
    const status = document.createElement("span");
    status.setAttribute("role", "status");
    const buttons = ["png", "svg", "csv"].map((format) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = format.toUpperCase();
      button.setAttribute("aria-label", format === "csv" ? "Download the data as CSV" : `Download the figure as ${format.toUpperCase()}`);
      button.addEventListener("click", async () => {
        buttons.forEach((b) => { b.disabled = true; });
        status.textContent = "";
        try {
          if (format === "csv") downloadCsv(tables[key], fileName(key));
          else await downloadFigure(figure, format, fileName(key), render);
        } catch (error) {
          console.error(error);
          status.textContent = "The download failed. Please try again.";
        } finally {
          buttons.forEach((b) => { b.disabled = false; });
          button.focus({ preventScroll: true });
        }
      });
      return button;
    });
    bar.append("Download", ...buttons, status);
    // Figures are captured the moment a button is pressed, so wait for the
    // fonts that decide where the text goes before offering them.
    const figureButtons = buttons.slice(0, 2);
    figureButtons.forEach((b) => { b.disabled = true; });
    document.fonts.ready.then(() => figureButtons.forEach((b) => { b.disabled = false; }));
    addEditor(bar);
  }
};

/* ---------- selected area ---------- */

const yearColor = (year, latest) => {
  if (year === latest) return CURRENT_YEAR;
  if (year === latest - 1) return PREVIOUS_YEAR;
  return state.highlighted.has(year) ? highlightColor(year) : EARLIER_YEAR;
};

const seriesByYear = (area, fuel, last) => {
  const latest = yearOf(last);
  const years = [];
  for (let january = 0; january <= last; january += 12) {
    const year = yearOf(january);
    if (year < FIRST_YEAR) continue;
    const values = Array.from({ length: 12 }, (_, m) => (january + m < data.months.length ? M.measureOver(area, fuel, state.measure, january + m, january + m) : null));
    if (values.some((v) => v !== null)) years.push({ year, january, values, color: yearColor(year, latest), emphasis: year >= latest - 1 || state.highlighted.has(year) });
  }
  return years.sort((a, b) => a.emphasis - b.emphasis || a.year - b.year);
};

const renderYears = (area, last) => {
  const month = M.compareMonth(area, state.fuel, state.measure, last);
  const moved = movement(month);
  const where = inArea(area.name);
  const statement = !moved
    ? `${be()} ${amount(month.current)} in ${monthYear(last)}`
    : `${moved} in ${monthYear(last)}${month.current === 0 ? "" : " from a year earlier"}`;
  setText("years-title", `${cap(subject())} ${where} ${statement}`);
  setText("years-subtitle", `${cap(subject())} ${where} by month, ${FIRST_YEAR}–${yearOf(last)}, ${state.measure === "share" ? "in percent" : MEASURES[state.measure].subtitle}`);

  const blocks = [
    [monthYear(last), month],
    [`${span(last)} ${yearOf(last)}`, M.compareYearToDate(area, state.fuel, state.measure, last)],
    [`12 months to ${monthYear(last)}`, M.compareLast12(area, state.fuel, state.measure, last)],
  ];
  $("stats").innerHTML = blocks
    .map(([label, r]) => {
      const change = r.change === null ? "No comparison with a year earlier" : `${r.pct === null ? "" : `${pctText(r.pct)}, `}${changeText(r.change)} on a year earlier`;
      return `<div><dt>${escape(label)}</dt><dd class="big">${escape(amount(r.current))}</dd><dd>${escape(change)}</dd></div>`;
    })
    .join("");

  const series = seriesByYear(area, state.fuel, last);
  const latest = yearOf(last);
  $("years-legend").replaceChildren(
    ...[...series].sort((a, b) => b.year - a.year).map((s) => {
      const fixed = s.year >= latest - 1;
      const item = document.createElement(fixed ? "span" : "button");
      item.innerHTML = `<i style="background:${s.color}"></i>${s.year}`;
      if (!fixed) {
        item.type = "button";
        item.title = `Highlight ${s.year}`;
        item.setAttribute("aria-pressed", s.emphasis);
        item.addEventListener("click", () => {
          if (!state.highlighted.delete(s.year)) state.highlighted.add(s.year);
          renderArea();
          [...$("years-legend").querySelectorAll("button")].find((b) => b.textContent === String(s.year))?.focus();
        });
      }
      return item;
    })
  );

  const newestFirst = [...series].sort((a, b) => b.year - a.year);
  const { truncated } = C.yearLines($("years-chart"), {
    series, format: axisFormat, label: `Line chart. ${$("years-title").textContent}`,
    tooltipFor: (m) => {
      const rows = newestFirst.filter((s) => s.values[m] !== null).map((s) => tipRow(s.year, amount(s.values[m]), s.color)).join("");
      const newest = newestFirst.find((s) => s.values[m] !== null);
      const change = newest && M.compareMonth(area, state.fuel, state.measure, newest.january + m);
      return `<strong>${LONG[m]}</strong>${rows}${change?.change != null ? tipRow(`${newest.year} vs ${newest.year - 1}`, change.pct === null ? changeText(change.change) : pctText(change.pct)) : ""}`;
    },
  });
  const note = `${SOURCE}${truncated ? " The vertical axis does not start at zero." : ""}`;
  const absent = state.fuel === "Wind and solar" ? M.GROUPS[state.fuel].filter((fuel) => !M.reports(area, fuel)) : [];
  const partial = absent.length ? ` Ember shows no ${absent[0].toLowerCase()} generation for ${areaPhrase(area.name)}.` : "";
  setText("years-note", area.region ? `${note} Figures include Ember's estimates for countries that have not reported.` : note + partial);
  $("years-note").insertAdjacentHTML("beforeend", '<span class="no-export"> Select an earlier year to highlight it.</span>');

  tables.years = [
    withPct(["Month", ...newestFirst.map((s) => `${s.year} (${unit()})`), `Change ${latest - 1} to ${latest} (${changeUnit()})`], `Change ${latest - 1} to ${latest} (%)`),
    ...LONG.map((name, m) => {
      const i = M.januaryOf(last) + m;
      const r = i < data.months.length ? M.compareMonth(area, state.fuel, state.measure, i) : { change: null, pct: null };
      return withPct([name, ...newestFirst.map((s) => s.values[m]), r.change], r.pct);
    }),
  ];
  $("years-table").innerHTML = `<table><thead><tr><th scope="col">${escape(unit())}</th>${newestFirst.map((s) => `<th scope="col">${s.year}</th>`).join("")}<th scope="col">Change, ${latest - 1}–${latest}</th></tr></thead><tbody>${LONG.map((name, m) => {
    const i = M.januaryOf(last) + m;
    const r = i < data.months.length ? M.compareMonth(area, state.fuel, state.measure, i) : { change: null, pct: null };
    return `<tr><th scope="row">${name}</th>${newestFirst.map((s) => `<td>${plain(s.values[m])}</td>`).join("")}<td>${r.pct === null ? changeText(r.change) : pctText(r.pct)}</td></tr>`;
  }).join("")}</tbody></table>`;
};

const renderChange = (area, last) => {
  const first = data.months.indexOf(`${FIRST_YEAR}-01`);
  const results = [];
  for (let i = first; i <= last; i += 1) results.push(M.compareMonth(area, state.fuel, state.measure, i));
  const recent = results.slice(-12).filter((r) => r.change !== null);
  const falls = recent.filter((r) => r.change < 0).length;
  const rises = recent.filter((r) => r.change > 0).length;
  const counts = [rises && `rose in ${rises}`, falls && `fell in ${falls}`].filter(Boolean).join(" and ");
  setText("change-title", counts
    ? `${cap(subject())} ${inArea(area.name)} ${counts} of the last ${recent.length} months, year on year`
    : `${cap(subject())} ${inArea(area.name)} ${be()} unchanged over the last 12 months`);
  setText("change-subtitle", `Change from the same month a year earlier, in ${state.measure === "share" ? "percentage points" : unit()}`);
  const latest = yearOf(last);
  C.changeBars($("change-chart"), {
    bars: results.map((r) => ({ value: r.change, color: { [latest]: CURRENT_YEAR, [latest - 1]: PREVIOUS_YEAR }[yearOf(r.to)] ?? EARLIER_YEAR })),
    years: Array.from({ length: latest - FIRST_YEAR + 1 }, (_, n) => ({ label: FIRST_YEAR + n, start: n * 12 })),
    format: changeAxisFormat, label: `Bar chart. ${$("change-title").textContent}`,
    tooltipFor: (i) => comparisonTip(monthYear(results[i].to), results[i]),
  });
  tables.change = [
    withPct(["Month", `Value (${unit()})`, `Same month a year earlier (${unit()})`, `Change (${changeUnit()})`], "Change (%)"),
    ...results.map((r) => withPct([data.months[r.to], r.current, r.previous, r.change], r.pct)),
  ];
  setText("change-note", `${SOURCE} February 2020 and 2024 had an extra day.`);
};

const ORDINAL = ["", "", "second-", "third-"];
const renderAnnual = (area, last) => {
  const years = M.yearTotals(area, state.fuel, state.measure, data.months, last).filter((y) => y.year >= FIRST_YEAR);
  const now = years.at(-1);
  const figure = $("annual-chart").closest("figure");
  figure.hidden = !now || now.year !== yearOf(last) || !years.some((y) => y.toDate > 0);
  if (figure.hidden) return;
  const higher = years.filter((y) => y.toDate > now.toDate).length + 1;
  const lower = years.filter((y) => y.toDate < now.toDate).length + 1;
  const [rank, word] = higher <= lower ? [higher, "highest"] : [lower, "lowest"];
  const wholeYear = last % 12 === 11;
  const period = wholeYear ? `${now.year}` : `${span(last)} ${now.year}`;
  setText("annual-title", years.length < 3 || higher + lower - 1 < years.length || rank > 3
    ? `${cap(subject())} ${inArea(area.name)}, ${period}`
    : `${cap(subject())} ${inArea(area.name)} in ${period} ${be()} the ${ORDINAL[rank]}${word} of the past ${years.length} years`);
  const isShare = state.measure === "share";
  setText("annual-subtitle", isShare
    ? `${cap(subject())} ${inArea(area.name)}, ${wholeYear ? "full year" : `${span(last)} of each year`}`
    : `${cap(subject())} ${inArea(area.name)} by year, ${FIRST_YEAR}–${now.year}, in ${unit()}`);
  const pale = { [CURRENT_YEAR]: "#FFD6CD", [PREVIOUS_YEAR]: "#8CBCC7", [EARLIER_YEAR]: "#DCE3E5" };
  const rows = years.map((y) => {
    const color = y.year === now.year ? CURRENT_YEAR : y.year === now.year - 1 ? PREVIOUS_YEAR : EARLIER_YEAR;
    return { ...y, rest: isShare || wholeYear || y.full === null ? null : y.full - y.toDate, color, restColor: pale[color], ink: color === PREVIOUS_YEAR ? "#FFFFFF" : color === CURRENT_YEAR ? "#002430" : "#3A4A50" };
  });
  $("annual-legend").innerHTML = isShare || wholeYear ? "" : `<span><i style="background:${PREVIOUS_YEAR}"></i>${span(last)}</span><span><i style="background:${pale[PREVIOUS_YEAR]}"></i>Rest of year</span>`;
  C.annualBars($("annual-chart"), {
    rows, format: axisFormat, valueFormat: plain, label: `Bar chart. ${$("annual-title").textContent}`,
    tooltipFor: (i) => {
      const r = rows[i];
      const before = rows.find((other) => other.year === r.year - 1);
      const c = M.compare(r.toDate, before?.toDate ?? null, state.measure);
      return `<strong>${r.year}</strong>${tipRow(wholeYear ? "Full year" : span(last), amount(r.toDate))}${wholeYear ? "" : tipRow("Full year", r.full === null ? "not yet complete" : amount(r.full))}${c.change === null ? "" : tipRow(`${wholeYear ? "" : `${span(last)} `}change on ${r.year - 1}`.trim(), c.pct === null ? changeText(c.change) : pctText(c.pct))}`;
    },
  });
  tables.annual = [
    ["Year", ...(wholeYear ? [] : [`${span(last).replace("–", " to ")} (${unit()})`]), `Full year (${unit()})`],
    ...years.map((y) => [String(y.year), ...(wholeYear ? [] : [y.toDate]), y.full]),
  ];
  setText("annual-note", `${SOURCE}${wholeYear ? "" : isShare ? " Every bar covers the same months." : " Compare the solid bars: they cover the same months in every year."}`);
};

const renderMix = (area, last) => {
  const present = data.fuels.filter((fuel) => area.generation[fuel]);
  const rows = present.map((fuel) => ({ fuel, ...M.compareYearToDate(area, fuel, state.measure, last) }));
  const share = (fuel) => M.measureOver(area, fuel, "share", M.januaryOf(last), last);
  const known = rows.filter((r) => r.change !== null).sort((a, b) => b.change - a.change);
  const noun = { generation: "generation", share: "share of generation", emissions: "emissions" }[state.measure];
  const period = `${span(last)} ${yearOf(last)}`;
  const title = moversTitle(known, (r) => fuelPhrase(r.fuel), `${noun} ${inArea(area.name)}`) ?? `Fuel mix ${inArea(area.name)}, ${period}`;
  setText("mix-title", title);
  setText("mix-subtitle", `${period} compared with the same months of ${yearOf(last) - 1}, in ${state.measure === "share" ? "percent of generation" : unit()}`);

  const low = Math.min(0, ...known.map((r) => r.change));
  const high = Math.max(0, ...known.map((r) => r.change));
  const showShare = state.measure === "generation";
  const total = state.measure === "share" ? null : { fuel: M.TOTAL, ...M.compareYearToDate(area, M.TOTAL, state.measure, last) };
  const table = document.createElement("table");
  table.innerHTML = `<thead><tr><th scope="col">Fuel</th><th scope="col">${yearOf(last)}</th><th scope="col">${yearOf(last) - 1}</th><th scope="col" colspan="2">Change</th>${state.measure === "share" ? "" : '<th scope="col">Change (%)</th>'}${showShare ? `<th scope="col">Share of ${yearOf(last)} generation</th>` : ""}</tr></thead>`;
  const body = table.createTBody();
  for (const r of [...rows, ...(total ? [total] : [])]) {
    const isTotal = r.fuel === M.TOTAL;
    const tr = body.insertRow();
    if (isTotal) tr.className = "total";
    else if (r.fuel === state.fuel) tr.className = "selected";
    tr.innerHTML = `<th scope="row">${isTotal ? "" : `<i class="swatch" style="background:${FUEL_COLORS[r.fuel]}"></i>`}<button type="button" class="link">${isTotal ? "Total" : r.fuel}</button></th><td>${plain(r.current)}</td><td>${plain(r.previous)}</td><td class="bar"></td><td>${changeText(r.change).replace(` ${unit()}`, "")}</td>${state.measure === "share" ? "" : `<td>${pctText(r.pct)}</td>`}${showShare ? `<td>${isTotal ? "100%" : share(r.fuel) === null ? "–" : `${number(share(r.fuel), 1)}%`}</td>` : ""}`;
    tr.querySelector("button").addEventListener("click", () => choose({ fuel: r.fuel }));
    if (!isTotal && r.change !== null) tr.querySelector(".bar").append(C.inlineBar(r.change, low, high, FUEL_COLORS[r.fuel]));
  }
  $("mix-table").replaceChildren(table);

  const csvPeriod = `${span(last).replace("–", " to ")}`;
  tables.mix = [
    [...withPct(["Fuel", `${csvPeriod} ${yearOf(last)} (${unit()})`, `${csvPeriod} ${yearOf(last) - 1} (${unit()})`, `Change (${changeUnit()})`], "Change (%)"), ...(showShare ? [`Share of ${yearOf(last)} generation (%)`] : [])],
    ...[...rows, ...(total ? [total] : [])].map((r) => [...withPct([r.fuel, r.current, r.previous, r.change], r.pct), ...(showShare ? [r.fuel === M.TOTAL ? 100 : share(r.fuel)] : [])]),
  ];

  setText("mix-note", hasPct() ? `${SOURCE} Percentages are left blank when the earlier figure is below ${M.MIN_BASE} ${state.measure === "emissions" ? "Mt" : "TWh"}.` : SOURCE);
};

const renderMonthly = (area, last) => {
  const present = data.fuels.filter((fuel) => M.reports(area, fuel));
  const changes = present.map((fuel) => M.compareMonth(area, fuel, state.measure, last).change);
  const where = inArea(area.name);
  const noun = { generation: "generation", share: "share of generation", emissions: "emissions" }[state.measure];
  const higher = changes.filter((change) => change > 0).length;
  const count = higher === present.length ? `All ${present.length} fuels` : higher === 0 ? `None of the ${present.length} fuels` : `${higher} of ${present.length} fuels`;
  setText("monthly-title", present.length < 2 || changes.includes(null)
    ? `${cap(noun)} by fuel and month ${where}`
    : `${count} had ${state.measure === "share" ? "a higher" : "higher"} ${noun} ${where} in ${monthYear(last)} than a year earlier`);
  setText("monthly-subtitle", `${cap(noun)} ${where} by fuel and month, ${FIRST_YEAR}–${yearOf(last)}, in ${state.measure === "share" ? "percent" : unit()}`);

  const charts = present.map((fuel) => ({ fuel, series: seriesByYear(area, fuel, last) }));
  const years = [...(charts[0]?.series ?? [])].sort((a, b) => b.year - a.year);
  const key = years.filter((s) => s.emphasis).map((s) => [s.color, s.year]);
  if (years.some((s) => !s.emphasis)) key.push([EARLIER_YEAR, key.length > 2 ? "Other years" : "Earlier years"]);
  $("monthly-legend").innerHTML = key.map(([color, label]) => `<span><i style="background:${color}"></i>${label}</span>`).join("");

  const cells = charts.map(({ fuel }) => {
    const cell = document.createElement("div");
    cell.innerHTML = `<p><strong>${fuel}</strong></p><div></div>`;
    return cell;
  });
  $("monthly-charts").replaceChildren(...cells);
  charts.forEach(({ fuel, series }, i) => C.smallLines(cells[i].lastElementChild, { series, format: axisFormat, label: `${fuel} by month and year` }));

  const columns = state.measure === "share" ? present : [...present, M.TOTAL];
  tables.monthly = [["Month", ...columns.map((fuel) => `${fuel} (${unit()})`)]];
  for (let i = data.months.indexOf(`${FIRST_YEAR}-01`); i <= last; i += 1) {
    tables.monthly.push([data.months[i], ...columns.map((fuel) => M.measureOver(area, fuel, state.measure, i, i))]);
  }
  setText("monthly-note", `${SOURCE} Each chart has its own vertical scale.`);
};

/* ---------- all areas ---------- */

const COLUMNS = [
  ["name", "Area"], ["latest", "Latest month"], ["latestValue", "Value"], ["latestPct", "Change on year"],
  ["current", ""], ["previous", ""], ["change", "Change"], ["pct", "Change (%)"],
];

const renderAreas = () => {
  const { through, fuel, measure } = state;
  const regions = state.scope === "regions";
  const { rows, excluded } = M.compareAreas(data, fuel, measure, through, regions);
  const ranked = [...rows].sort((a, b) => b.change - a.change);
  const what = subject();
  const period = `${span(through)} ${yearOf(through)}`;
  const title = moversTitle(ranked, (r) => areaPhrase(r.area.name), what) ?? `${cap(what)} by ${regions ? "region" : "country"}`;
  setText("areas-title", title);
  setText("areas-subtitle", `Change in ${period} from the same months of ${yearOf(through) - 1}, in ${measure === "share" ? "percentage points" : unit()}`);

  const top = ranked.filter((r) => r.change > 0).slice(0, 8);
  const bottom = ranked.filter((r) => r.change < 0).slice(-8);
  const shown = [...top, ...bottom];
  if (shown.length) {
    C.divergingBars($("areas-chart"), {
      rows: shown.map((r) => ({ name: r.area.name, value: r.change, text: signed(r.change, measure === "share" ? 1 : digitsFor(r.change)) })),
      color: FUEL_COLORS[fuel], label: `Bar chart. ${title}`,
      tooltipFor: (i) => comparisonTip(`${shown[i].area.name}, ${span(through)}`, shown[i]),
      onPick: (i) => pickArea(shown[i].area.name),
    });
  } else $("areas-chart").textContent = "No comparable data for this selection.";

  const withPeriod = new Map(rows.map((r) => [r.area.name, r]));
  const uses = (area) => M.reports(area, fuel);
  const table = data.areas.filter((a) => a.region === regions && uses(a)).map((area) => {
    const last = M.lastReported(area);
    const month = M.compareMonth(area, fuel, measure, last);
    const r = withPeriod.get(area.name);
    return { name: area.name, latest: last, latestValue: month.current, latestPct: measure === "share" ? month.change : month.pct, latestChange: month, current: r?.current ?? null, previous: r?.previous ?? null, change: r?.change ?? null, pct: r?.pct ?? null };
  });
  const direction = state.descending ? -1 : 1;
  table.sort((a, b) => {
    if (a.name === "World" || b.name === "World") return a.name === "World" ? -1 : 1;
    const [p, q] = [a[state.sort], b[state.sort]];
    if (p === null || q === null) return (p === null) - (q === null);
    return typeof p === "string" ? direction * p.localeCompare(q, "en") : direction * (p - q);
  });
  // World sits outside compareAreas, so its period is worked out here.
  const world = table.find((r) => r.name === "World");
  if (world) Object.assign(world, M.compareYearToDate(data.byName.get("World"), fuel, measure, through));

  const shortSpan = through % 12 === 0 ? "Jan" : `Jan–${monthName(through).slice(0, 3)}`;
  const labels = { current: `${shortSpan} ${yearOf(through)}`, previous: `${shortSpan} ${yearOf(through) - 1}` };
  const csvSpan = span(through).replace("–", " to ");
  tables.areas = [
    withPct(["Area", "Latest month", `Latest month value (${unit()})`, `Latest month change on a year earlier (${hasPct() ? "%" : changeUnit()})`,
      `${csvSpan} ${yearOf(through)} (${unit()})`, `${csvSpan} ${yearOf(through) - 1} (${unit()})`, `Change (${changeUnit()})`], "Change (%)"),
    ...table.map((r) => withPct([r.name, data.months[r.latest], r.latestValue, r.latestPct, r.current, r.previous, r.change], r.pct)),
  ];
  const columns = COLUMNS.filter(([key]) => measure !== "share" || key !== "pct");
  const el = document.createElement("table");
  el.innerHTML = `<thead><tr>${columns.map(([key, label]) => `<th scope="col" aria-sort="${state.sort === key ? (state.descending ? "descending" : "ascending") : "none"}"><button type="button" class="link" data-key="${key}">${labels[key] ?? label}${state.sort === key ? (state.descending ? " ↓" : " ↑") : ""}</button></th>`).join("")}</tr></thead><tbody>${table.map((r) => `<tr class="${r.name === state.area ? "selected" : ""}"><th scope="row"><button type="button" class="link" data-area="${escape(r.name)}">${escape(r.name)}</button></th><td>${shortMonthYear(r.latest)}</td><td>${plain(r.latestValue)}</td><td>${measure === "share" ? changeText(r.latestPct) : pctText(r.latestPct)}</td><td>${plain(r.current)}</td><td>${plain(r.previous)}</td><td>${changeText(r.change).replace(` ${unit()}`, "")}</td>${measure === "share" ? "" : `<td>${pctText(r.pct)}</td>`}</tr>`).join("")}</tbody>`;
  el.addEventListener("click", (event) => {
    const { key, area } = event.target.dataset;
    if (area) pickArea(area);
    if (!key) return;
    state.descending = state.sort === key ? !state.descending : key !== "name";
    state.sort = key;
    renderAreas();
    $("areas-table").querySelector(`[data-key="${key}"]`).focus();
  });
  $("areas-table").replaceChildren(el);

  const covered = M.coverage(data, fuel, through);
  const missing = excluded.filter(uses).map((a) => `${areaPhrase(a.name)} (${M.lastReported(a) < through ? `to ${shortMonthYear(M.lastReported(a))}` : "gaps in the data"})`);
  setText("areas-note", [
    SOURCE,
    `Values in ${measure === "share" ? "percent" : unit()}.`,
    regions || covered === null ? "" : `The countries compared made up ${number(covered, 0)}% of world ${fuel === M.TOTAL ? "" : `${fuelPhrase(fuel)} `}generation in the same months of ${yearOf(through) - 1}.`,
    missing.length ? `Not compared, because months are missing: ${missing.join(", ")}.` : "",
  ].filter(Boolean).join(" "));
  applyEdits();
};

/* ---------- wiring ---------- */

const renderArea = () => {
  const area = data.byName.get(state.area);
  const last = M.lastReported(area);
  const behind = M.lastReported(data.byName.get("World")) - last;
  $("stale").hidden = behind < 6;
  if (behind >= 6) setText("stale", `Ember's latest monthly data for ${areaPhrase(area.name)} is ${monthYear(last)}. The comparisons below end there.`);
  const reported = M.reports(area, state.fuel);
  $("absent").hidden = reported;
  $("years-chart").closest("figure").hidden = !reported;
  $("change-chart").closest("figure").hidden = !reported;
  $("annual-chart").closest("figure").hidden = !reported;
  if (reported) {
    renderYears(area, last);
    renderChange(area, last);
    renderAnnual(area, last);
  } else setText("absent", `Ember’s monthly data shows no ${fuelPhrase(state.fuel)} generation for ${areaPhrase(area.name)}. Choose another fuel, or see the fuel mix below.`);
  renderMix(area, last);
  renderMonthly(area, last);
  applyEdits();
};

const render = () => {
  C.hideTooltip();
  renderArea();
  renderAreas();
};

// The comparison month goes in the link only when it differs from the default,
// so an ordinary link keeps up with new data and a chosen month stays fixed.
const writeHash = () => {
  const params = new URLSearchParams({ area: state.area, fuel: state.fuel, measure: state.measure });
  if (state.through !== M.defaultThrough(data)) params.set("through", data.months[state.through]);
  if (state.scope !== "countries") params.set("scope", state.scope);
  history.replaceState(null, "", `#${params}`);
};

const throughOptions = () => {
  const newest = data.months.length - 1;
  const months = Array.from({ length: 12 }, (_, n) => newest - n);
  if (!months.includes(state.through)) months.push(state.through); // from an older link
  return options(months.map((i) => [i, monthYear(i)]));
};

const choose = (changes) => {
  Object.assign(state, changes);
  // Total generation is always 100% of itself, so it is not offered as a share.
  $("fuel").querySelector(`option[value="${M.TOTAL}"]`).disabled = state.measure === "share";
  if (state.measure === "share" && state.fuel === M.TOTAL) state.fuel = "Coal";
  for (const key of ["area", "fuel", "measure"]) $(key).value = state[key];
  $("through").innerHTML = throughOptions();
  $("through").value = state.through;
  $("scope").value = state.scope;
  writeHash();
  render();
};
const pickArea = (area) => {
  choose({ area });
  $("main").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
};

const readHash = () => {
  const params = new URLSearchParams(location.hash.slice(1));
  if (data.byName.has(params.get("area"))) state.area = params.get("area");
  if (FUEL_COLORS[params.get("fuel")]) state.fuel = params.get("fuel");
  if (Object.hasOwn(MEASURES, params.get("measure"))) state.measure = params.get("measure");
  const through = data.position.get(params.get("through"));
  state.through = through >= 12 ? through : M.defaultThrough(data); // needs a year earlier to compare with
  state.scope = params.get("scope") === "regions" ? "regions" : "countries";
};

const options = (items) => items.map(([value, label = value]) => `<option value="${escape(value)}">${escape(label)}</option>`).join("");

const start = async () => {
  const response = await fetch("./data/ember-monthly.json", { cache: "no-cache" });
  if (!response.ok) throw new Error(`Data file: ${response.status}`);
  data = M.indexData(await response.json());
  readHash();

  const regions = data.areas.filter((a) => a.region && a.name !== "World");
  const countries = data.areas.filter((a) => !a.region);
  $("area").innerHTML = `${options([["World"]])}<optgroup label="Regions">${options(regions.map((a) => [a.name]))}</optgroup><optgroup label="Countries">${options(countries.map((a) => [a.name]))}</optgroup>`;
  $("fuel").innerHTML = `${options([[M.TOTAL, "All fuels"]])}<optgroup label="Groups">${options(Object.keys(M.GROUPS).map((g) => [g]))}</optgroup><optgroup label="Fuels">${options(data.fuels.map((f) => [f]))}</optgroup>`;
  $("measure").innerHTML = options(Object.entries(MEASURES).map(([key, m]) => [key, m.label]));

  const newest = data.months.length - 1;
  const worldLast = M.lastReported(data.byName.get("World"));
  const updated = new Date(`${data.updated}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  setText("data-status", `World data through ${monthYear(worldLast)}; some countries through ${monthYear(newest)}. Data last updated ${updated}.`);

  document.querySelectorAll("figcaption").forEach((caption) => caption.insertAdjacentHTML("beforeend", '<img src="./assets/gem-logo.svg" alt="Global Energy Monitor" height="40" />'));

  addDownloads();

  $("controls").addEventListener("submit", (event) => event.preventDefault());
  for (const key of ["area", "fuel", "measure"]) $(key).addEventListener("change", (event) => choose({ [key]: event.target.value }));
  $("through").addEventListener("change", (event) => { state.through = Number(event.target.value); writeHash(); renderAreas(); });
  $("scope").addEventListener("change", (event) => { state.scope = event.target.value; writeHash(); renderAreas(); });
  window.addEventListener("hashchange", () => { readHash(); choose({}); });

  $("main").hidden = false;
  choose({});
  let width = $("main").clientWidth;
  new ResizeObserver(() => {
    if ($("main").clientWidth === width) return;
    width = $("main").clientWidth;
    render();
  }).observe($("main"));
};

start().catch((error) => {
  console.error(error);
  $("error").hidden = false;
  setText("error", "The data could not be loaded. If you opened this file directly, serve the folder instead: npm start.");
});
