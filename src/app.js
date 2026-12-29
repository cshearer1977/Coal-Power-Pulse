import * as M from "./metrics.js";
import * as C from "./charts.js";
import { downloadCsv, downloadFigure } from "./export.js";
import { CURRENT_YEAR, EARLIER_YEAR, FUEL_COLORS, PREVIOUS_YEAR, highlightColor, pale as paleOf } from "./theme.js";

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
// Default start for the gas figures: the first full month of the Hormuz closure.
const HORMUZ = "2026-03";
const SINCE_HORMUZ = `since-${HORMUZ}`; // its value in the period menu and in links
const state = { provinceView: "change", indiaPeriod: 0, growthArea: "World", provincePeriod: 0, window: "year", demandPeriod: 0, demandSource: "Wind and solar", from: 0, year: 0, spot: "South Korea", contextArea: "World", contextFuel: "Coal", area: "World", fuel: "Coal", measure: "generation", through: 0, scope: "countries", sort: "current", descending: true, highlighted: new Set() };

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
    yearly: ["world-growth-by-country", state.year === SINCE_HORMUZ ? `from-${HORMUZ}` : String(state.year)],
    context: [state.contextArea, state.contextFuel, "in-context", `from-${data.months[state.from]}`],
    growth: [state.growthArea, "demand-growth-by-source", $("window").value === SINCE_HORMUZ ? `from-${HORMUZ}` : `jan-to-${data.months[M.lastReported(data.byName.get(state.growthArea))]}`],
    provinces: [state.provinceView === "mix" ? "china-mix-by-province" : "china-coal-by-province", state.provincePeriod === SINCE_HORMUZ ? `from-${HORMUZ}` : String(state.provincePeriod)],
    india: ["india-demand-growth-by-region", state.indiaPeriod === SINCE_HORMUZ ? `from-${HORMUZ}` : String(state.indiaPeriod)],
    demand: ["demand-growth", state.demandSource, state.demandPeriod === SINCE_HORMUZ ? `from-${HORMUZ}` : String(state.demandPeriod)],
    shift: ["gas-fell", "what-rose", `from-${data.months[state.from]}`],
    spot: [state.spot, "before-and-after", `from-${data.months[state.from]}`],
    swap: ["gas-share", "coal-wind-solar", `from-${data.months[state.from]}`],
    areas: [state.scope, state.fuel, state.measure, `jan-to-${data.months[state.through]}`],
  }[figure];
  return ["power-pulse", ...parts.map(slug)].join("_");
};

/* ---------- editable text ---------- */

// Rewritten titles, subtitles and footers. Each belongs to one figure and one
// selection, so custom wording can never appear above different data. Edits
// last until the page is reloaded.
const FIGURES = ["years", "change", "annual", "mix", "monthly", "growth", "demand", "areas", "yearly", "provinces", "india", "context", "shift", "swap", "spot"];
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

/* ---------- gas since the Hormuz closure ---------- */

const twh = (value) => signed(value, digitsFor(value));
const points = (value) => `${signed(value, 1)} pts`;
const shortMonth = (i) => monthName(i).slice(0, 3);
const SHIFT_ROWS = 20;
const MIN_SYSTEM = 10; // TWh over the period, below which countries are left off the chart
const SWAP_POINTS = 1; // smallest share change, in points, that counts as a shift
const MIN_GAS_SHARE = 5; // percent of generation, below which a shift in gas says little

const shiftTip = (row) =>
  `<strong>${escape(row.area.name)}, ${shortMonthYear(row.from)} to ${shortMonthYear(row.to)}</strong><div>Change on a year earlier, TWh</div>` +
  M.SHIFT_FUELS.map((fuel) => tipRow(fuel, twh(row.fuels[fuel].change), FUEL_COLORS[fuel])).join("") + tipRow("Total generation", twh(row.total.change));

// Comparisons stop after 12 months, so with an older start month some end
// before a country's latest data. The wording has to say so.
const isCapped = (areas) => areas.some((area) => M.lastReported(area) > state.from + 11);
const periodText = (areas) => (isCapped(areas)
  ? `Change from ${monthYear(state.from)} to ${monthYear(state.from + 11)} at the latest`
  : `Change since ${monthYear(state.from)}`);
const endText = (areas) => (isCapped(areas)
  ? `each to its latest month or ${monthYear(state.from + 11)}, whichever comes first, because comparisons stop after 12 months`
  : "each to its latest month");

const leftOut = (areas) => {
  const names = areas.map((a) => `${areaPhrase(a.name)} (${M.lastReported(a) < state.from + M.MIN_SHIFT_MONTHS - 1 ? `to ${shortMonthYear(M.lastReported(a))}` : "gaps in the data"})`);
  return names.length ? ` Left out, with fewer than ${M.MIN_SHIFT_MONTHS} comparable months: ${names.join(", ")}.` : "";
};

const GROUP_HEADINGS = {
  Coal: "Coal rose most",
  "Wind and solar": "Wind and solar rose most",
  Hydro: "Hydro rose most",
  Nuclear: "Nuclear rose most",
  Other: "Other sources rose most",
  [M.LOWER]: "Mainly lower total generation",
};
const OUTPACED = 5; // total generation grew by this many times the fall in gas

const whenText = (areas) => (isCapped(areas) ? `in the 12 months from ${monthYear(state.from)}`
  : data.months[state.from] === HORMUZ ? "since Hormuz" : `since ${monthYear(state.from)}`);
const periodOf = (row) => (row.from === row.to ? monthYear(row.from) : yearOf(row.from) === yearOf(row.to) ? `${monthName(row.from)}–${monthYear(row.to)}` : `${monthYear(row.from)}–${monthYear(row.to)}`);
const yearLabel = (row) => (yearOf(row.from) === yearOf(row.to) ? String(yearOf(row.to)) : `${yearOf(row.from)}–${String(yearOf(row.to)).slice(2)}`);
const NET_KEY = '<span><svg viewBox="0 0 18 18"><circle cx="9" cy="9" r="5" fill="#FFFFFF" stroke="#3A4A50" stroke-width="2"></circle></svg>Total generation</span>';

const TIMES = ["", "", "twice", "three times", "four times", "five times", "six times", "seven times", "eight times", "nine times", "ten times"];

const POWER = { Coal: "Coal power", Gas: "Gas power", Hydro: "Hydropower", Nuclear: "Nuclear power", "Wind and solar": "Wind and solar power" };
const CONTEXT_FUELS = Object.keys(POWER);
const contextYears = (area) => M.acrossYears(area, state.from, Math.min(M.lastReported(area), state.from + 11));
// Needs data since the start month and for the same months a year earlier.
const canContext = (area) => {
  if (M.lastReported(area) < state.from) return false;
  const [before, now] = contextYears(area).slice(-2);
  return now?.from === state.from && before.from === state.from - 12;
};

// One fuel in one place since the start month, set beside every other source
// and beside its own share of generation in earlier years.
const renderContext = () => {
  const area = data.byName.get(state.contextArea);
  const fuel = state.contextFuel;
  const isWorld = area.name === "World";
  const years = contextYears(area);
  const [before, now] = years.slice(-2);
  const change = (name) => now.fuels[name] - before.fuels[name];
  const moved = change(fuel);
  const { pct } = M.compare(now.fuels[fuel], before.fuels[fuel], "generation");
  const when = whenText([area]);
  const flat = pct === null ? Math.abs(moved) < 0.005 : Math.abs(pct) < 0.05;
  const rival = fuel === "Wind and solar" ? "Coal" : "Wind and solar";
  const other = change(rival);
  const ratio = Math.floor(other / moved);
  const { pct: coalPct } = M.compare(now.fuels.Coal, before.fuels.Coal, "generation");
  const coalMoved = coalPct !== null && Math.abs(coalPct) < 0.05 ? "was unchanged"
    : `${change("Coal") > 0 ? "rose" : "fell"} ${coalPct === null ? `${number(change("Coal"), digitsFor(change("Coal")))} TWh` : `${number(coalPct, 1)}%`}`;
  const contrast = Math.abs(other) < M.MIN_BASE ? ""
    : rival === "Coal" ? `, while coal power ${coalMoved}`
    : other < 0 ? `, while wind and solar fell ${number(other, digitsFor(other))} TWh`
    : moved > 0 && !flat && ratio >= 2 ? `, while wind and solar added more than ${TIMES[Math.min(ratio, 10)]} as much power`
    : moved > 0 && !flat && ratio < 1 ? ", more than wind and solar"
    : `, while wind and solar rose ${number(other, digitsFor(other))} TWh`;
  const none = now.fuels[fuel] < 0.005 && before.fuels[fuel] < 0.005;
  const movement = flat ? "was unchanged" : `${moved > 0 ? "rose" : "fell"} ${pct === null ? `${number(moved, 2)} TWh` : `${number(pct, 1)}%`}`;
  setText("context-title", none
    ? `Ember shows no ${POWER[fuel].toLowerCase()} ${inArea(area.name)} ${when}${contrast}`
    : `${POWER[fuel]} ${isWorld ? "" : `${inArea(area.name)} `}${movement} ${when}${contrast}`);

  setText("context-subtitle", `${isWorld ? "World electricity generation" : `Electricity generation ${inArea(area.name)}`}, ${periodOf(now)}, compared with the same months of earlier years`);
  setText("context-change-label", "Change from a year earlier, in TWh");
  const bars = M.SHIFT_FUELS.filter((name) => now.fuels[name] >= 0.005 || before.fuels[name] >= 0.005)
    .map((name) => ({ name, value: change(name) })).sort((a, b) => b.value - a.value);
  const label = (name) => (name === "Other" ? "All other sources" : name);
  C.divergingBars($("context-change"), {
    rows: bars.map((bar) => ({ name: label(bar.name), value: bar.value, text: twh(bar.value), color: FUEL_COLORS[bar.name] })),
    label: `Bar chart. ${$("context-title").textContent}`,
    tooltipFor: (i) => {
      const { name, value } = bars[i];
      const show = (row) => `${number(row.fuels[name], digitsFor(row.fuels[name]))} TWh`;
      const relative = M.compare(now.fuels[name], before.fuels[name], "generation").pct;
      return `<strong>${label(name)}</strong>${tipRow(periodOf(now), show(now))}${tipRow(periodOf(before), show(before))}${tipRow("Change", `${twh(value)} TWh${relative === null ? "" : ` (${pctText(relative)})`}`)}`;
    },
  });

  const months = now.from === now.to ? monthName(now.from) : `${monthName(now.from)}–${monthName(now.to)}`;
  const share = (row, name = fuel) => (row.fuels[name] / row.total) * 100;
  const darkInk = ["Hydro", "Wind and solar"].includes(fuel);
  setText("context-share-label", `${fuel}’s share of generation, ${months} of each year`);
  // Bars from zero, so the size of any change is not exaggerated.
  C.annualBars($("context-share"), {
    chartHeight: 260,
    rows: years.map((row) => ({
      year: yearLabel(row), toDate: Math.max(0, share(row)), rest: null,
      color: row === now ? FUEL_COLORS[fuel] : paleOf(FUEL_COLORS[fuel]), ink: row === now && !darkInk ? "#FFFFFF" : "#002430",
    })),
    format: (v) => `${v}%`, valueFormat: (v) => `${number(v, 1)}%`, label: `Bar chart of ${fuel.toLowerCase()}’s share of generation ${inArea(area.name)}, ${months} of each year`,
    tooltipFor: (i) => {
      const row = years[i];
      const show = (value) => `${number(value, digitsFor(value))} TWh`;
      return `<strong>${periodOf(row)}</strong>${tipRow(`${fuel}’s share`, `${number(share(row), 1)}%`)}${tipRow(fuel, show(row.fuels[fuel]))}${tipRow("Total", show(row.total))}`;
    },
  });

  setText("context-note", [
    SOURCE,
    fuel === "Coal" ? "Covers electricity only, not coal used in industry." : fuel === "Gas" ? "Covers electricity only, not gas used in heating or industry." : "",
    area.region ? `${isWorld ? "World" : "Regional"} totals include Ember’s estimates for countries that have not reported.` : "",
  ].filter(Boolean).join(" "));
  tables.context = [
    ["From", "To", ...M.SHIFT_FUELS.map((name) => `${name} (TWh)`), "Total generation (TWh)", ...M.SHIFT_FUELS.map((name) => `${name} share (%)`), ...M.SHIFT_FUELS.map((name) => `${name} change on a year earlier (TWh)`), "Total change on a year earlier (TWh)"],
    ...years.map((row, i) => {
      const prior = years[i - 1]?.from === row.from - 12 ? years[i - 1] : null;
      const on = (value, previous) => (prior ? value - previous : null);
      return [data.months[row.from], data.months[row.to], ...M.SHIFT_FUELS.map((name) => row.fuels[name]), row.total, ...M.SHIFT_FUELS.map((name) => share(row, name)),
        ...M.SHIFT_FUELS.map((name) => on(row.fuels[name], prior?.fuels[name])), on(row.total, prior?.total)];
    }),
  ];
};

// Coal first, so its changes start from zero and compare across years.
const GROWTH_ORDER = ["Coal", "Wind and solar", "Gas", "Hydro", "Nuclear", "Other"];

const DEMAND_KEY = NET_KEY.replace("Total generation", "Electricity demand");

// The months shown for each year: January to an area's latest month, or since
// the Hormuz closure where there are enough months to compare.
const growthRange = (area, sinceHormuz) => {
  const last = M.lastReported(area);
  const from = sinceHormuz ? data.position.get(HORMUZ) : M.januaryOf(last);
  const to = Math.min(last, from + 11);
  return sinceHormuz && to - from + 1 < M.MIN_SHIFT_MONTHS ? null : M.demandShift(area, "Wind and solar", from, to) && { from, to };
};

// Each year's change in demand beside the change in every source, for one area,
// over the same months of each year.
const canShowGrowth = (area) => Boolean(growthRange(area, false));
const renderGrowth = () => {
  const area = data.byName.get(state.growthArea);
  const hormuz = growthRange(area, true);
  const range = (state.window === SINCE_HORMUZ && hormuz) || growthRange(area, false);
  const sinceHormuz = range === hormuz;
  const last = M.lastReported(area);
  $("window").innerHTML = options([["year", last % 12 === 11 ? "Full year" : span(last)], [SINCE_HORMUZ, `Since ${monthYear(data.position.get(HORMUZ))} (Hormuz crisis)`]]);
  $("window").lastElementChild.disabled = !hormuz;
  $("window").value = sinceHormuz ? SINCE_HORMUZ : "year";

  const rows = M.acrossYears(area, range.from, range.to);
  const years = rows.flatMap((row, i) => {
    const before = rows[i - 1];
    if (before?.from !== row.from - 12 || row.demand === null || before.demand === null) return [];
    const demand = row.demand - before.demand;
    const changes = Object.fromEntries(GROWTH_ORDER.map((fuel) => [fuel, row.fuels[fuel] - before.fuels[fuel]]));
    changes["Net imports"] = demand - (row.total - before.total);
    // A share of growth means nothing in a year when demand did not grow.
    const shareOf = (fuel) => (demand >= M.MIN_BASE ? (changes[fuel] / demand) * 100 : null);
    return [{ row, changes, demand, growth: (demand / before.demand) * 100, clean: shareOf("Wind and solar"), coal: shareOf("Coal") }];
  });
  const now = years.at(-1);
  const isWorld = area.name === "World";
  const when = !sinceHormuz ? `in ${last % 12 === 11 ? yearOf(last) : periodOf(range)}`
    : last > range.to ? `in the 12 months from ${monthYear(range.from)}` : "since Hormuz";
  const whole = (value) => `${value < 0 ? MINUS : ""}${number(value, 0)}%`;
  const what = isWorld ? "world electricity demand" : `electricity demand ${inArea(area.name)}`;
  const growthIn = isWorld ? "world electricity demand growth" : `electricity demand growth ${inArea(area.name)}`;
  const clean = now.changes["Wind and solar"];
  const coal = Math.abs(now.changes.Coal) < M.MIN_BASE ? "" : now.changes.Coal < 0 ? ", while coal fell" : `, and coal growth ${whole(now.coal)}`;
  setText("growth-title", now.clean === null
    ? `${cap(what)} ${Math.abs(now.demand) < M.MIN_BASE || Math.abs(now.growth) < 0.05 ? "barely changed" : `fell ${number(now.growth, 1)}%`} ${when}${Math.abs(clean) < M.MIN_BASE ? "" : clean > 0 ? ", while wind and solar grew" : `, ${now.growth <= -0.05 ? "and so did wind and solar" : "while wind and solar fell"}`}`
    : clean <= 0 ? `${cap(what)} rose ${number(now.growth, 1)}% ${when}, while wind and solar ${clean > -M.MIN_BASE ? "did not grow" : "fell"}`
    : now.clean >= 100 ? `Wind and solar growth exceeded ${growthIn} ${when}`
    : `Wind and solar growth equaled ${whole(now.clean)} of ${growthIn} ${when}${coal}`);
  const months = range.to - range.from === 11 && range.from % 12 === 0 ? "full years" : `${range.from === range.to ? monthName(range.from) : `${monthName(range.from)}–${monthName(range.to)}`} of each year`;
  setText("growth-subtitle", `Change in electricity demand and in each source from a year earlier, ${months}, in TWh`);
  const sources = [...GROWTH_ORDER, "Net imports"].filter((name) => years.some((y) => Math.abs(y.changes[name]) >= 0.005));
  $("growth-legend").innerHTML = sources.map((name) => `<span><i style="background:${FUEL_COLORS[name]}"></i>${name}${name === "Wind and solar" ? " (% = size relative to demand growth)" : ""}</span>`).join("") + DEMAND_KEY;
  // Where demand hardly grew, the ratio is enormous and says nothing more.
  const shareLabel = (value) => (value === null ? "" : value > 300 ? ">300%" : whole(value));
  C.stackedColumns($("growth-chart"), {
    columns: years.map((y) => ({
      label: yearLabel(y.row), net: y.demand,
      parts: sources.map((name) => ({ value: y.changes[name], color: FUEL_COLORS[name], text: name === "Wind and solar" ? shareLabel(y.clean) : "" })),
    })),
    format: (v) => `${v < 0 ? MINUS : v > 0 ? "+" : ""}${Math.abs(v).toLocaleString("en-US")}`, label: `Stacked column chart. ${$("growth-title").textContent}`,
    tooltipFor: (i) => `<strong>${periodOf(years[i].row)}</strong><div>Change on a year earlier, TWh</div>${sources.map((name) => tipRow(name, twh(years[i].changes[name]), FUEL_COLORS[name])).join("")}${tipRow("Electricity demand", `${twh(years[i].demand)} (${pctText(years[i].growth)})`)}`,
  });
  setText("growth-note", [
    SOURCE,
    NOT_HOURLY,
    coal && now.clean > 0 && now.clean < 100 && now.clean + now.coal > 100 ? "The two percentages add to more than 100% because other sources fell." : "",
    years.some((y) => y.clean > 100) ? "Above 100%, wind and solar grew by more than demand." : "",
    years.some((y) => y.clean === null) ? "No percentage is shown where demand did not grow." : "",
    area.trade || isWorld ? "" : `Ember lists no electricity trade for ${areaPhrase(area.name)}, so demand equals generation.`,
    area.region ? `${isWorld ? "World" : "Regional"} totals include Ember’s estimates for countries that have not reported.` : "",
  ].filter(Boolean).join(" "));
  const all = [...GROWTH_ORDER, "Net imports"];
  tables.growth = [
    ["From", "To", ...all.map((name) => `${name} change (TWh)`), "Electricity demand change (TWh)", "Electricity demand change (%)", "Wind and solar change relative to demand change (%)", "Coal change relative to demand change (%)"],
    ...years.map((y) => [data.months[y.row.from], data.months[y.row.to], ...all.map((name) => y.changes[name]), y.demand, y.growth, y.clean, y.coal]),
  ];
  applyEdits();
};

/* ---------- growth in demand by country ---------- */

// Totals over a period cannot show whether supply followed demand around the
// clock, so the wording compares growth with growth and never says "met".
const NOT_HOURLY = "Compares total electricity added over the period; it does not show that supply matched demand hour by hour.";

const DEMAND_ROWS = 20;
const SINCE_2019 = "since-2019";
const SUPPLY = { "Wind and solar": "Wind and solar", Clean: "All clean power" };
const listOf = (areas) => areas.map((a) => areaPhrase(a.name)).join(", ");

// The newest year with at least three months of world data, and earlier ones.
const demandYears = () => {
  const newest = yearOf(M.lastReported(data.byName.get("World")) - M.MIN_SHIFT_MONTHS + 1);
  return Array.from({ length: newest - yearOf(0) }, (_, n) => newest - n);
};
const demandPeriod = () => {
  const [newest] = demandYears();
  const hormuz = state.demandPeriod === SINCE_HORMUZ;
  const long = state.demandPeriod === SINCE_2019;
  const year = hormuz || long ? newest : state.demandPeriod;
  const from = data.position.get(hormuz ? HORMUZ : `${year}-01`);
  const worldLast = M.lastReported(data.byName.get("World"));
  return {
    from, gap: long ? (newest - yearOf(0)) * 12 : 12, whole: !hormuz && year < newest,
    when: hormuz ? (worldLast > from + 11 ? `in the 12 months from ${monthYear(from)}` : "since Hormuz") : long ? `since ${yearOf(0)}` : year === newest && worldLast < from + 11 ? `so far in ${year}` : `in ${year}`,
    span: year < newest && !hormuz ? String(year) : `${monthYear(from)} to each country’s latest month`,
    before: long ? `the same months of ${yearOf(0)}` : hormuz || year === newest ? "the same months a year earlier" : String(year - 1),
  };
};

const renderDemand = () => {
  const source = state.demandSource;
  const { from, gap, whole, when, span: covered, before } = demandPeriod();
  const { rows, excluded, world } = M.compareDemand(data, source, from, { gap, whole });
  const name = source === "Clean" ? "clean power" : "wind and solar";
  const count = (key) => rows.filter((r) => M.howFarMet(r) === key).length;
  const grew = rows.length - count(M.MET.none);
  setText("demand-title", `${cap(name)} growth equaled or exceeded demand growth in ${count(M.MET.all)} of ${grew} countries with rising demand ${when}`);
  const ratio = world && world.demand.change >= M.MIN_BASE ? (world.supply.change / world.demand.change) * 100 : null;
  const worldText = ratio === null ? "" : ` Worldwide, ${name} growth ${ratio >= 100 ? "exceeded demand growth" : `equaled ${number(Math.max(0, ratio), 0)}% of demand growth`}.`;
  setText("demand-subtitle", `Change in electricity demand and in ${name}, ${covered}, against ${before}. Bars are a percent of each country’s earlier demand; labels are in TWh.${worldText}`);

  const relative = (r, change) => (change / r.demand.previous) * 100;
  const shown = [...rows].sort((a, b) => b.demand.previous - a.demand.previous).slice(0, DEMAND_ROWS);
  const headings = { [M.MET.all]: "Equaled or exceeded demand growth", [M.MET.half]: "At least half of demand growth", [M.MET.less]: "Less than half of demand growth" };
  const countries = (n) => `${n} ${n === 1 ? "country" : "countries"}`;
  const groups = Object.values(M.MET).map((key) => ({
    heading: `${headings[key] ?? "Demand did not grow"}: ${countries(count(key))}`,
    rows: shown.filter((r) => M.howFarMet(r) === key).sort((a, b) => (key === M.MET.none ? a.demand.change - b.demand.change : b.demand.change - a.demand.change)),
  })).filter((g) => g.rows.length);
  $("demand-legend").innerHTML = [["Electricity demand", FUEL_COLORS.Demand], [SUPPLY[source], FUEL_COLORS[source]]].map(([label, color]) => `<span><i style="background:${color}"></i>${label}</span>`).join("");
  const byName = new Map(shown.map((r) => [r.area.name, r]));
  C.pairedBars($("demand-chart"), {
    groups: groups.map((g) => ({
      heading: g.heading,
      rows: g.rows.map((r) => ({
        id: r.area.name, name: r.area.name, detail: whole ? String(yearOf(r.to)) : `to ${shortMonth(r.to)}`,
        bars: [["demand", FUEL_COLORS.Demand], ["supply", FUEL_COLORS[source]]].map(([key, color]) => ({ value: relative(r, r[key].change), color, text: twh(r[key].change) })),
      })),
    })),
    format: (v) => `${v > 0 ? "+" : v < 0 ? MINUS : ""}${Math.abs(v)}%`, label: `Bar chart. ${$("demand-title").textContent}`,
    tooltipFor: (id) => {
      const r = byName.get(id);
      const met = r.demand.change >= M.MIN_BASE ? (r.supply.change / r.demand.change) * 100 : null;
      return `<strong>${escape(id)}, ${periodOf(r)}</strong><div>Change on ${gap === 12 ? "a year earlier" : `the same months of ${yearOf(0)}`}, TWh</div>` +
        tipRow("Electricity demand", `${twh(r.demand.change)} (${pctText(r.demand.pct)})`, FUEL_COLORS.Demand) + tipRow(SUPPLY[source], twh(r.supply.change), FUEL_COLORS[source]) +
        (met === null ? "" : tipRow("Relative to demand growth", met > 300 ? "over 300%" : `${signed(met, 0).replace("+", "")}%`));
    },
    onPick: (name) => {
      state.growthArea = name;
      $("growth-area").value = name;
      writeHash();
      renderGrowth();
      jumpTo("growth");
    },
  });
  setText("demand-note", [
    SOURCE,
    `Shows the ${shown.length} largest electricity users; the headline and group counts cover all ${rows.length} countries with data.`,
    source === "Clean" ? "Clean power follows Ember’s grouping: wind, solar, hydro, nuclear, bioenergy and other renewables, such as geothermal." : "",
    NOT_HOURLY,
  ].filter(Boolean).join(" "));
  const noTrade = rows.filter((r) => !r.area.trade).map((r) => r.area);
  $("demand-details").innerHTML = [
    "Demand is Ember’s figure: generation plus net imports. It includes power lost in the grid.",
    source === "Clean" ? "Clean does not mean zero emissions. Ember notes that the climate impact of bioenergy depends heavily on what is burned. Hydro and nuclear output can swing from year to year with rainfall and outages." : "Small-scale solar is often under-reported in monthly data, which can understate both demand and solar.",
    `Demand counts as growing when it rose by at least ${M.MIN_BASE} TWh.`,
    noTrade.length ? `Ember lists no electricity trade for ${listOf(noTrade)}, so demand there equals generation.` : "",
    excluded.length ? `Left out, because months are missing: ${listOf(excluded)}.` : "",
    world ? `World data covers ${periodOf(world)} and includes Ember’s estimates.` : "",
  ].filter(Boolean).map((text) => `<li>${escape(text)}</li>`).join("");
  const labels = { all: "Equaled or exceeded", half: "At least half", less: "Less than half", none: "Demand did not grow" };
  tables.demand = [
    ["Country", "From", "To", "Compared with", `${SUPPLY[source]} growth relative to demand growth`, "Demand (TWh)", "Demand in the earlier period (TWh)", "Demand change (TWh)", "Demand change (%)", `${SUPPLY[source]} change (TWh)`, `${SUPPLY[source]} change relative to demand change (%)`, "Trade data"],
    ...[...rows].sort((a, b) => b.demand.change - a.demand.change).concat(world ?? []).map((r) => [
      r.area.name, data.months[r.from], data.months[r.to], `${data.months[r.from - gap]} to ${data.months[r.to - gap]}`, labels[M.howFarMet(r)],
      r.demand.current, r.demand.previous, r.demand.change, r.demand.pct, r.supply.change, r.demand.change >= M.MIN_BASE ? (r.supply.change / r.demand.change) * 100 : null, r.area.name === "World" ? "Not applicable" : r.area.trade ? "Yes" : "None listed",
    ]),
  ];
  applyEdits();
};

const BIG_THREE = ["China", "United States", "India"];
const WHO_PANELS = [[M.TOTAL, "All electricity"], ["Wind and solar", "Wind and solar"], ["Coal", "Coal"]];

// Which countries the growth came from, for all electricity and by source, over
// the 12 months from a start month or as many as every area has reported.
const drawWho = (key, from, when = "") => {
  const names = [...BIG_THREE, "European Union"];
  const result = M.growthByArea(data, names, WHO_PANELS.map(([source]) => source), from);
  $(key).hidden = !result;
  if (!result) return;
  const { to, panels } = result;
  const [all, , coal] = panels;
  const three = (panel, key) => panel.rows.filter((r) => BIG_THREE.includes(r.name)).reduce((sum, r) => sum + r[key], 0);
  const share = (part, whole) => (part / whole) * 100;
  const drove = share(three(all, "change"), all.world.change);
  const top = coal.rows.slice(0, -1).sort((a, b) => b.change - a.change)[0];
  const topName = top.name === "United States" ? "the US" : areaPhrase(top.name);
  const topShare = share(top.change, coal.world.change);
  // Shares of a net change only mean something when they fall between 0 and 100.
  const clear = coal.world.change > 0 && topShare >= 50 && topShare <= 100;
  const coalClause = clear ? `, and ${topName} ${number(topShare, 0)}% of coal growth`
    : coal.world.change <= -M.MIN_BASE ? ", while world coal power fell"
    : top.change >= M.MIN_BASE ? `, and ${topName} had the largest rise in coal` : "";
  setText(`${key}-title`, all.world.change > 0 && drove > 0 && drove <= 100
    ? `China, the US and India drove ${number(drove, 0)}% of world power growth${when}${coalClause}`
    : `Where world electricity generation grew and fell${when}`);

  const period = periodOf({ from: from, to });
  const before = periodOf({ from: from - 12, to: to - 12 });
  setText(`${key}-subtitle`, `Change in generation from a year earlier, ${period}, in TWh`);
  C.panelBars($(`${key}-chart`), {
    names: all.rows.map((r) => r.name), format: twh, label: `Bar charts. ${$(`${key}-title`).textContent}`,
    panels: panels.map((panel, p) => ({ heading: WHO_PANELS[p][1], total: `World ${twh(panel.world.change)}`, color: FUEL_COLORS[panel.source], values: panel.rows.map((r) => r.change) })),
    tooltipFor: (p, i) => {
      const r = panels[p].rows[i];
      const show = (value) => `${number(value, digitsFor(value))} TWh`;
      return `<strong>${r.name}: ${WHO_PANELS[p][1].toLowerCase()}</strong>${tipRow(period, show(r.current))}${tipRow(before, show(r.previous))}${tipRow("Change", `${twh(r.change)} TWh${r.pct === null ? "" : ` (${pctText(r.pct)})`}`)}`;
    },
  });
  const slowest = to < Math.min(M.lastReported(data.byName.get("World")), from + 11)
    ? names.filter((name) => M.lastReported(data.byName.get(name)) === to).map(areaPhrase) : [];
  setText(`${key}-note`, [
    SOURCE,
    `China, the US and India produced ${number(share(three(all, "previous"), all.world.previous), 0)}% of world electricity in the same months a year earlier.`,
    clear ? `${cap(topName)}’s coal share is its rise divided by the world’s net rise, after falls elsewhere.` : "",
    slowest.length ? `Ends in ${monthYear(to)}, the latest month for ${slowest.join(" and ")}.` : "",
    `“${M.REST}” is the world less the rows above, and includes Ember’s estimates.`,
  ].filter(Boolean).join(" "));
  tables[key] = [
    ["Area", "From", "To", ...WHO_PANELS.flatMap(([, name]) => [`${name} (TWh)`, `${name} a year earlier (TWh)`, `${name} change (TWh)`, `${name} change (%)`])],
    ...[...all.rows.map((r) => r.name), "World"].map((name) => [name, data.months[from], data.months[to],
      ...panels.flatMap((panel) => {
        const r = name === "World" ? panel.world : panel.rows.find((row) => row.name === name);
        return [r.current, r.previous, r.change, r.pct];
      })]),
  ];
};

// Any calendar year against the year before, or the months since the Hormuz
// closure against the same months a year earlier.
const renderYearly = () => {
  const sinceHormuz = state.year === SINCE_HORMUZ;
  const from = data.position.get(sinceHormuz ? HORMUZ : `${state.year}-01`);
  const last = lastShared();
  const when = sinceHormuz
    ? (last > from + 11 ? ` in the 12 months from ${monthYear(from)}` : " since Hormuz")
    : last < from + 11 ? ` so far in ${state.year}` : ` in ${state.year}`;
  drawWho("yearly", from, when);
  applyEdits();
};

/* ---------- coal in China's provinces ---------- */

// Where each province sits on the tile map: [column, row].
const PROVINCE_TILES = {
  Heilongjiang: [6, 0],
  Beijing: [4, 1], Liaoning: [5, 1], Jilin: [6, 1],
  Xinjiang: [0, 2], Ningxia: [1, 2], "Inner Mongolia": [2, 2], Shanxi: [3, 2], Hebei: [4, 2], Tianjin: [5, 2],
  Qinghai: [0, 3], Gansu: [1, 3], Shaanxi: [2, 3], Henan: [3, 3], Shandong: [4, 3], Jiangsu: [5, 3], Shanghai: [6, 3],
  "Tibet (Xizang)": [0, 4], Sichuan: [1, 4], Chongqing: [2, 4], Hubei: [3, 4], Anhui: [4, 4], Zhejiang: [5, 4],
  Yunnan: [1, 5], Guizhou: [2, 5], Hunan: [3, 5], Jiangxi: [4, 5], Fujian: [5, 5],
  Guangxi: [2, 6], Guangdong: [3, 6],
  Hainan: [3, 7],
};
// Compass markers in the empty cells around the map.
const COMPASS = [{ column: 3, row: 1, text: "NORTH" }, { column: 0, row: 5, text: "WEST" }, { column: 6, row: 4, text: "EAST" }, { column: 2, row: 7, text: "SOUTH" }];
// The area of China Southern Power Grid, run separately from the rest.
const SOUTHERN_GRID = ["Guangdong", "Guangxi", "Guizhou", "Hainan", "Yunnan"];
const FELL = "#016B83";
const PROVINCE_VIEWS = { change: "Change in coal power", mix: "Generation mix" };
const MIX_BANDS = [["Coal", "Coal"], ["Wind and solar", "Wind and solar"], ["Hydro", "Hydro"], ["Everything else", "Other"]];
const SHORT_SOURCE = { Coal: "coal", "Wind and solar": "wind/solar", Hydro: "hydro", Nuclear: "nuclear", Gas: "gas", Other: "other" };
// Two reference sizes for a map's key, the larger no bigger than the largest square.
const keySizes = (largest) => [1000, 500, 200, 100, 50, 20, 10, 5, 2, 1].filter((size) => size <= largest).slice(0, 3).filter((_, n) => n !== 1).map((value) => ({ value, text: `${value} TWh` }));
const placed = (rows) => rows.every((r) => PROVINCE_TILES[r.area.name]);
const tileOf = (r) => ({ id: r.area.name, name: r.area.name.replace(" (Xizang)", ""), column: PROVINCE_TILES[r.area.name][0], row: PROVINCE_TILES[r.area.name][1] });
const PROVINCE_SOURCES = ["Coal", "Gas", "Wind and solar", "Hydro", "Nuclear", M.TOTAL];
const provinceTable = (heading, rows, china, show) => {
  $("provinces-table").innerHTML = `<table><thead><tr><th scope="col">${heading}</th>${PROVINCE_SOURCES.map((source) => `<th scope="col">${source === M.TOTAL ? "All electricity" : source}</th>`).join("")}</tr></thead><tbody>${[...rows, china].map((r) => `<tr class="${r === china ? "total" : ""}"><th scope="row">${r === china ? "China" : escape(r.area.name)}</th>${PROVINCE_SOURCES.map((source) => `<td>${show(source === M.TOTAL ? r.total : r.fuels[source])}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
};
const PROVINCE_BASICS = [
  "The 31 provinces include municipalities and autonomous regions. Hong Kong, Macao and Taiwan are not included.",
  "Ember splits each province’s thermal power between coal, gas, other fossil fuels and bioenergy, starting from plant capacity in GEM’s data. The split matters most where there is a lot of gas power, such as Guangdong, Jiangsu and Zhejiang.",
];
const MAP_CREDIT = "The map places provinces roughly where they are, not to scale. Its layout was inspired by a graphic by Ember.";
const listItems = (items) => items.filter(Boolean).map((text) => `<li>${escape(text)}</li>`).join("");

// Where each province's power came from: a box for total generation, split by
// source. It is generation, not demand, which Ember does not publish by province.
const drawProvinceMix = (from, when) => {
  const china = M.fuelShift(data.china, from);
  const rows = data.provinces.map((area) => M.fuelShift(area, from)).sort((a, b) => b.total.current - a.total.current);
  const period = periodOf(china);
  const share = (r, source) => (r.fuels[source].current / r.total.current) * 100;
  const largestSource = (r) => [...M.SHIFT_FUELS].sort((a, b) => r.fuels[b].current - r.fuels[a].current)[0];
  const led = (source) => rows.filter((r) => largestSource(r) === source).length;
  const also = [["Hydro", "hydro"], ["Wind and solar", "wind and solar"]].filter(([source]) => led(source)).map(([source, name]) => `${name} in ${led(source)}`);
  setText("provinces-title", `Coal was the largest source of power in ${led("Coal")} of China’s ${rows.length} provinces ${when}${also.length ? `, ${also.length === 2 ? also.join(" and ") : `and ${also[0]}`}` : ""}`);
  setText("provinces-subtitle", `Electricity generation by province and source, ${period}. ${$("provinces-chart").clientWidth >= 640 ? "Each box’s area" : "Each bar’s length"} shows total generation. Labels name the largest source and its share.`);
  $("provinces-legend").innerHTML = MIX_BANDS.map(([name, key]) => `<span><i style="background:${FUEL_COLORS[key]}"></i>${name}</span>`).join("");
  const main = ["Coal", "Wind and solar", "Hydro"];
  const parts = (r) => {
    const values = main.map((source) => Math.max(0, r.fuels[source].current));
    return [...values, Math.max(0, r.total.current - values.reduce((sum, value) => sum + value, 0))].map((value, n) => ({ value, color: FUEL_COLORS[MIX_BANDS[n][1]] }));
  };
  const show = (value) => `${number(value, digitsFor(value))} TWh`;
  const tip = (r) => `<strong>${escape(r.area.name)}, ${period}</strong>` +
    M.SHIFT_FUELS.filter((fuel) => r.fuels[fuel].current >= 0.005).sort((a, b) => r.fuels[b].current - r.fuels[a].current).map((fuel) => tipRow(fuel, `${number(share(r, fuel), 0)}% (${show(r.fuels[fuel].current)})`, FUEL_COLORS[fuel])).join("") + tipRow("All electricity", show(r.total.current));
  const chart = $("provinces-chart");
  const label = $("provinces-title").textContent;
  const text = (r) => `${number(share(r, largestSource(r)), 0)}% ${SHORT_SOURCE[largestSource(r)]}`;
  if (chart.clientWidth >= 640 && placed(rows)) {
    const byName = new Map(rows.map((r) => [r.area.name, r]));
    C.tileMap(chart, {
      tiles: rows.map((r) => ({ ...tileOf(r), value: r.total.current, text: text(r), parts: parts(r) })),
      key: keySizes(rows[0].total.current), keyTitle: "Area shows total generation", compass: COMPASS, room: 76, label: `Tile map. ${label}`, tooltipFor: (id) => tip(byName.get(id)),
    });
  } else {
    C.stackedRows(chart, { rows: rows.map((r) => ({ name: r.area.name, text: text(r), parts: parts(r) })), label: `Bar chart. ${label}`, tooltipFor: (i) => tip(rows[i]) });
  }
  setText("provinces-note", [
    "Source: Ember, China Electricity Data (CC BY 4.0).",
    "Shows where power was generated, not where it was used.",
    "Everything else is mainly nuclear, gas and bioenergy.",
    "Ember estimates how thermal power divides between coal and gas, and much of the solar.",
  ].join(" "));
  provinceTable("Generation, TWh", rows, china, (part) => number(part.current, digitsFor(part.current)));
  $("provinces-details").innerHTML = listItems([
    ...PROVINCE_BASICS,
    "Wind and solar are counted together when naming the largest source.",
    "Total generation is not a measure of demand. Yunnan and Sichuan generate far more than they use, while Guangdong and Zhejiang rely on power from other provinces.",
    MAP_CREDIT,
  ]);
  tables.provinces = [
    ["Province", "From", "To", "All electricity (TWh)", ...M.SHIFT_FUELS.map((fuel) => `${fuel} (TWh)`), ...M.SHIFT_FUELS.map((fuel) => `${fuel} share (%)`)],
    ...[...rows, china].map((r) => [r === china ? "China (national total)" : r.area.name, data.months[r.from], data.months[r.to], r.total.current, ...M.SHIFT_FUELS.map((fuel) => r.fuels[fuel].current), ...M.SHIFT_FUELS.map((fuel) => share(r, fuel))]),
  ];
};
const NOTABLE = 1; // TWh, the smallest change named in the notes
const provinceYears = () => {
  const newest = yearOf(M.lastReported(data.china) - M.MIN_SHIFT_MONTHS + 1);
  return Array.from({ length: newest - yearOf(0) }, (_, n) => newest - n);
};

const renderProvinces = () => {
  $("provinces").hidden = !data.china;
  if (!data.china) return;
  const sinceHormuz = state.provincePeriod === SINCE_HORMUZ;
  const from = data.position.get(sinceHormuz ? HORMUZ : `${state.provincePeriod}-01`);
  const china = M.fuelShift(data.china, from);
  const changeOf = (row, source) => (source === M.TOTAL ? row.total : row.fuels[source]).change;
  const rows = data.provinces.map((area) => M.fuelShift(area, from)).sort((a, b) => changeOf(b, "Coal") - changeOf(a, "Coal"));
  const last = M.lastReported(data.china);
  const when = sinceHormuz ? (last > from + 11 ? `in the 12 months from ${monthYear(from)}` : "since Hormuz")
    : last < from + 11 ? `so far in ${state.provincePeriod}` : `in ${state.provincePeriod}`;
  if (state.provinceView === "mix") {
    drawProvinceMix(from, when);
    applyEdits();
    return;
  }
  const rose = rows.filter((r) => changeOf(r, "Coal") >= M.MIN_BASE).length;
  const { pct } = china.fuels.Coal;
  const nation = Math.abs(pct) < 0.05 ? "was flat nationwide" : `${pct > 0 ? "rose" : "fell"} ${number(pct, 1)}% nationwide`;
  const inSouth = (r) => SOUTHERN_GRID.includes(r.area.name);
  const total = (list, source) => list.reduce((sum, r) => sum + changeOf(r, source), 0);
  const [south, rest] = [rows.filter(inSouth), rows.filter((r) => !inSouth(r))];
  const [southCoal, restCoal] = [total(south, "Coal"), total(rest, "Coal")];
  const whole = (value) => number(value, Math.abs(value) >= 10 ? 0 : 1);
  // The regional split leads only when it is clean: every southern province up
  // and the rest down overall.
  const southLeads = south.every((r) => changeOf(r, "Coal") >= M.MIN_BASE) && restCoal <= -NOTABLE;
  setText("provinces-title", southLeads
    ? `Coal power rose ${whole(southCoal)} TWh across China’s southern grid ${when} and fell ${whole(restCoal)} TWh elsewhere`
    : rose ? `Coal power rose in ${rose} of China’s ${rows.length} provinces ${when}, led by ${rows[0].area.name}, ${pct <= -0.05 ? "but" : "and"} ${nation}`
    : `Coal power did not rise in any of China’s provinces ${when}`);
  const period = periodOf(china);
  const moved = (value, name) => `${name} ${value >= 0 ? "rose" : "fell"} ${whole(value)} TWh`;
  setText("provinces-subtitle", `Change in coal generation by province from a year earlier, ${period}, in TWh${southLeads ? `. In the southern grid, ${moved(total(south, M.TOTAL), "total generation")} and ${moved(total(south, "Hydro"), "hydro")}.` : ""}`);

  const byArea = (r, title) => `<strong>${escape(title)}, ${period}</strong><div>Change on a year earlier, TWh</div>` +
    M.SHIFT_FUELS.filter((fuel) => r.fuels[fuel].current || r.fuels[fuel].previous).map((fuel) => tipRow(fuel, twh(r.fuels[fuel].change), FUEL_COLORS[fuel])).join("") + tipRow("All electricity", twh(r.total.change));
  const chart = $("provinces-chart");
  const label = `${$("provinces-title").textContent}`;
  const tipFor = new Map(rows.map((r) => [r.area.name, byArea(r, r.area.name)]));
  $("provinces-legend").innerHTML = `<span><i style="background:${FUEL_COLORS.Coal}"></i>Coal power rose</span><span><i style="background:${FELL}"></i>Coal power fell</span>`;
  if (chart.clientWidth >= 640 && placed(rows)) {
    const largest = Math.max(...rows.map((r) => Math.abs(changeOf(r, "Coal"))));
    C.tileMap(chart, {
      tiles: rows.map((r) => {
        const value = changeOf(r, "Coal");
        return { ...tileOf(r), value, text: twh(value), highlight: southLeads && inSouth(r), color: value > 0 ? FUEL_COLORS.Coal : value < 0 ? FELL : null };
      }),
      compass: COMPASS,
      // Shaded and explained only when the headline is about it.
      notes: southLeads ? [
        { column: 4, row: 6, lines: ["Southern grid (shaded)", `${twh(southCoal)} TWh`, "Trades little power with the rest of China"] },
        { column: 4, row: 7, lines: ["All other provinces", `${twh(restCoal)} TWh`] },
      ] : [],
      key: keySizes(largest), keyTitle: "Area shows the size of the change", label: `Tile map. ${label}`, tooltipFor: (id) => tipFor.get(id),
    });
  } else {
    // Too narrow for a map with readable names, so a phone gets a ranked list.
    C.divergingBars(chart, {
      rows: rows.map((r) => ({ name: r.area.name, value: changeOf(r, "Coal"), text: twh(changeOf(r, "Coal")), color: changeOf(r, "Coal") < 0 ? FELL : FUEL_COLORS.Coal })),
      label: `Bar chart. ${label}`, tooltipFor: (i) => tipFor.get(rows[i].area.name),
    });
  }

  setText("provinces-note", [
    "Source: Ember, China Electricity Data (CC BY 4.0).",
    southLeads ? "The southern grid is Guangdong, Guangxi, Guizhou, Hainan and Yunnan." : "",
    "Ember estimates how each province’s thermal power divides between coal and gas.",
    "Shows where power was generated, not where it was used.",
  ].filter(Boolean).join(" "));
  provinceTable("Change, TWh", rows, china, (part) => twh(part.change));
  const both = (test) => rows.filter(test).map((r) => r.area.name).join(", ");
  const dry = both((r) => changeOf(r, "Coal") >= NOTABLE && changeOf(r, "Hydro") <= -NOTABLE);
  const gas = both((r) => changeOf(r, "Coal") >= NOTABLE && changeOf(r, "Gas") <= -NOTABLE);
  $("provinces-details").innerHTML = listItems([
    ...PROVINCE_BASICS,
    dry ? `Coal rose and hydro fell by at least ${NOTABLE} TWh each in ${dry}.` : "",
    gas ? `Coal rose and gas fell by at least ${NOTABLE} TWh each in ${gas}.` : "",
    southLeads ? "The southern grid is run by China Southern Power Grid. State Grid runs most of the rest. Few lines connect the two, so a shortfall in the south is met mostly from within it." : "",
    `Coal is counted as rising where it rose by at least ${M.MIN_BASE} TWh.`,
    "Some provinces send power to others, so a change in generation is not a change in local demand.",
    "Provincial figures can differ slightly from the national total.",
    MAP_CREDIT,
  ]);
  tables.provinces = [
    ["Province", "Grid", "From", "To", "Coal (TWh)", "Coal a year earlier (TWh)", "Coal change (%)", ...M.SHIFT_FUELS.map((fuel) => `${fuel} change (TWh)`), "All electricity change (TWh)", "All electricity (TWh)"],
    ...[...rows, china].map((r) => [r === china ? "China (national total)" : r.area.name, r === china ? "" : inSouth(r) ? "Southern grid" : "Other", data.months[r.from], data.months[r.to], r.fuels.Coal.current, r.fuels.Coal.previous, r.fuels.Coal.pct,
      ...M.SHIFT_FUELS.map((fuel) => r.fuels[fuel].change), r.total.change, r.total.current]),
  ];
  applyEdits();
};

/* ---------- India's grid regions ---------- */

const REGION_STATES = {
  North: "Delhi, Haryana, Himachal Pradesh, Jammu and Kashmir, Ladakh, Punjab, Rajasthan, Uttar Pradesh, Uttarakhand and Chandigarh",
  West: "Chhattisgarh, Goa, Gujarat, Madhya Pradesh, Maharashtra, and Dadra and Nagar Haveli and Daman and Diu",
  South: "Andhra Pradesh, Karnataka, Kerala, Puducherry, Tamil Nadu and Telangana",
  East: "Bihar, Jharkhand, Odisha, Sikkim and West Bengal",
  Northeast: "Arunachal Pradesh, Assam, Manipur, Meghalaya, Mizoram, Nagaland and Tripura",
};
const indiaLast = () => data.india[0].demand.findLastIndex((value) => value !== null);
const indiaYears = () => {
  const newest = yearOf(indiaLast() - M.MIN_SHIFT_MONTHS + 1);
  return Array.from({ length: newest - yearOf(0) }, (_, n) => newest - n);
};

const renderIndia = () => {
  const sinceHormuz = state.indiaPeriod === SINCE_HORMUZ;
  const from = data.india && data.position.get(sinceHormuz ? HORMUZ : `${state.indiaPeriod}-01`);
  const result = data.india && M.compareRegions(data.india, from);
  $("india").hidden = !result;
  if (!result) return;
  const { to, india } = result;
  const rows = [...result.rows].sort((a, b) => b.demand.change - a.demand.change);
  const last = indiaLast();
  const when = sinceHormuz ? (last > from + 11 ? `in the 12 months from ${monthYear(from)}` : "since Hormuz")
    : last < from + 11 ? `so far in ${state.indiaPeriod}` : `in ${state.indiaPeriod}`;
  const ratio = (r) => (r.demand.change >= M.MIN_BASE ? (r.supply.change / r.demand.change) * 100 : null);
  const grew = rows.filter((r) => ratio(r) !== null);
  const kept = grew.filter((r) => M.howFarMet(r) === M.MET.all);
  const [widest] = [...grew].sort((a, b) => (b.demand.change - b.supply.change) - (a.demand.change - a.supply.change));
  setText("india-title", !grew.length ? `Electricity demand did not grow in any of India’s grid regions ${when}`
    : kept.length ? `Wind and solar growth equaled or exceeded demand growth in ${kept.length} of ${grew.length} Indian grid regions with rising demand ${when}`
    : `Wind and solar growth trailed demand growth in all ${grew.length} Indian grid regions ${grew.length === rows.length ? "" : "with rising demand "}${when}, most in the ${widest.name}`);
  const national = ratio(india);
  const period = periodOf({ from, to });
  setText("india-subtitle", `Change in electricity demand and in wind and solar generation from a year earlier, ${period}, in TWh.${national === null || national < 0 ? "" : ` Nationwide, wind and solar growth ${national >= 100 ? "exceeded demand growth" : `equaled ${number(national, 0)}% of demand growth`}.`}`);
  const colors = { demand: FUEL_COLORS.Demand, supply: FUEL_COLORS["Wind and solar"] };
  $("india-legend").innerHTML = `<span><i style="background:${colors.demand}"></i>Electricity demand</span><span><i style="background:${colors.supply}"></i>Wind and solar (% = size relative to demand growth)</span>`;
  const percent = (r) => (ratio(r) === null || ratio(r) < 0 ? "" : ratio(r) > 300 ? " (>300%)" : ` (${number(ratio(r), 0)}%)`);
  C.pairedBars($("india-chart"), {
    groups: [{ rows: rows.map((r) => ({
      id: r.name, name: r.name,
      bars: [{ value: r.demand.change, color: colors.demand, text: twh(r.demand.change) }, { value: r.supply.change, color: colors.supply, text: `${twh(r.supply.change)}${percent(r)}` }],
    })) }],
    format: (v) => `${v > 0 ? "+" : v < 0 ? MINUS : ""}${Math.abs(v)}`, label: `Bar chart. ${$("india-title").textContent}`,
    tooltipFor: (id) => {
      const r = rows.find((row) => row.name === id);
      return `<strong>${r.name}, ${period}</strong><div>Change on a year earlier, TWh</div>${tipRow("Electricity demand", `${twh(r.demand.change)} (${pctText(r.demand.pct)})`, colors.demand)}${tipRow("Solar", twh(r.solar.change), FUEL_COLORS.Solar)}${tipRow("Wind", twh(r.wind.change), FUEL_COLORS.Wind)}`;
    },
  });
  setText("india-note", [
    "Source: Grid-India daily reports, compiled by Robbie Andrew.",
    "Covers the national grid only, so totals are lower than in Ember’s data.",
    "Wind and solar are counted where they are generated, and regions trade power.",
    NOT_HOURLY,
  ].join(" "));
  $("india-details").innerHTML = [
    ...Object.entries(REGION_STATES).map(([name, states]) => `${name}: ${states}.`),
    "Demand is what Grid-India reports as energy met: electricity supplied through the grid, not counting shortages.",
    "Grid-India reports about a quarter less solar for India than Ember does, and about 8% less demand. The two give similar results for wind and solar growth relative to demand growth in 2026, but can differ more in other years.",
    "The East and Northeast report no wind generation, which is read as zero.",
    "Regional figures come from a different source than the other figures on this page, so do not add or compare them directly.",
  ].map((text) => `<li>${escape(text)}</li>`).join("");
  tables.india = [
    ["Region", "From", "To", "Demand (TWh)", "Demand a year earlier (TWh)", "Demand change (TWh)", "Demand change (%)", "Wind change (TWh)", "Solar change (TWh)", "Wind and solar change (TWh)", "Wind and solar change relative to demand change (%)"],
    ...[...rows, india].map((r) => [r.name, data.months[from], data.months[to], r.demand.current, r.demand.previous, r.demand.change, r.demand.pct, r.wind.change, r.solar.change, r.supply.change, ratio(r)]),
  ];
  applyEdits();
};

const renderReplaced = () => {
  const { rows, excluded, world } = M.compareShifts(data, state.from);
  const gas = (r) => r.fuels.Gas.change;
  const relative = (r, change) => (change / r.total.previous) * 100;
  const fell = rows.filter((r) => gas(r) <= -M.MIN_BASE).sort((a, b) => gas(a) - gas(b));
  // Percentages of very small systems swing widely and would set the scale.
  const eligible = fell.filter((r) => r.total.previous >= MIN_SYSTEM);
  const shown = eligible.slice(0, SHIFT_ROWS);
  const groups = Object.keys(GROUP_HEADINGS).map((key) => ({ key, members: shown.filter((r) => M.whatRoseMost(r) === key) })).filter((g) => g.members.length);

  // The headline counts every country where gas fell, so its conclusion does
  // too, not only the countries that fit on the chart.
  const tally = Object.keys(GROUP_HEADINGS)
    .map((key) => ({ key, count: fell.filter((r) => M.whatRoseMost(r) === key).length }))
    .filter((t) => t.count)
    .sort((a, b) => b.count - a.count);
  const [largest] = tally;
  const conclusion = fell.length < 3 ? "" : largest.count <= fell.length / 2 ? ", and no single source replaced it" : largest.key === M.LOWER ? ", mostly with lower total generation" : `, and ${largest.key.toLowerCase()} rose most in most of them`;
  setText("shift-title", `Gas generation fell in ${fell.length} of ${rows.length} countries${conclusion}`);
  const pct = world?.fuels.Gas.pct;
  setText("shift-subtitle", `${periodText(rows.map((r) => r.area))} from the same months a year earlier, as a percent of each country’s total generation, grouped by what rose most.${pct == null ? "" : ` World gas generation ${Math.abs(pct) < 0.05 ? "was unchanged" : `${pct > 0 ? "rose" : "fell"} ${number(pct, 1)}%`}.`}`);
  $("shift-legend").innerHTML = M.SHIFT_FUELS.map((fuel) => `<span><i style="background:${FUEL_COLORS[fuel]}"></i>${fuel}</span>`).join("") + NET_KEY;
  if (shown.length) {
    const byName = new Map(shown.map((r) => [r.area.name, r]));
    C.shiftBars($("shift-chart"), {
      groups: groups.map(({ key, members }) => ({
        heading: GROUP_HEADINGS[key],
        rows: members.map((r) => ({
          id: r.area.name, name: r.area.name, detail: `to ${shortMonth(r.to)}`, figure: twh(gas(r)), net: relative(r, r.total.change),
          // Outward from zero: gas first among the falls, the largest rise first.
          parts: [...M.SHIFT_FUELS].sort((a, b) => (b === "Gas") - (a === "Gas") || Math.abs(r.fuels[b].change) - Math.abs(r.fuels[a].change))
            .map((fuel) => ({ value: relative(r, r.fuels[fuel].change), color: FUEL_COLORS[fuel] })),
        })),
      })),
      figureTitle: "Gas, TWh",
      format: (v) => `${v > 0 ? "+" : v < 0 ? MINUS : ""}${Math.abs(v)}%`, label: `Bar chart. ${$("shift-title").textContent}`,
      tooltipFor: (id) => shiftTip(byName.get(id)), onPick: spotlight,
    });
  } else $("shift-chart").textContent = "Gas generation did not fall in any country with comparable data.";

  const outpaced = shown.filter((r) => r.total.change >= -OUTPACED * gas(r)).map((r) => areaPhrase(r.area.name));
  const list = outpaced.length > 1 ? `${outpaced.slice(0, -1).join(", ")} and ${outpaced.at(-1)}` : outpaced[0];
  const pakistan = excluded.find((a) => a.name === "Pakistan");
  const capped = isCapped(shown.map((r) => r.area));
  // The footer travels with the download, so it holds only what a reader needs
  // to avoid misreading the figure. Everything else goes in the notes.
  setText("shift-note", [
    SOURCE,
    fell.length > shown.length
      ? `Shows the ${shown.length} largest falls in gas among countries generating at least ${MIN_SYSTEM} TWh; the headline counts all ${fell.length}.`
      : "",
    capped ? `Comparisons end by ${monthYear(state.from + 11)}.` : "",
    outpaced.length ? `In ${list}, most of the rise came with growth in total generation, not in place of gas.` : "",
    pakistan ? `Pakistan’s data ends in ${monthYear(M.lastReported(pakistan))}.` : "",
  ].filter(Boolean).join(" "));
  $("shift-details").innerHTML = [
    `Across all ${fell.length} countries where gas fell: ${tally.map((t) => `${t.key === M.LOWER ? "mainly lower total generation" : `${t.key.toLowerCase()} rose most`} in ${t.count}`).join(", ")}.`,
    `Countries are grouped by the source with the largest rise in TWh. They are placed in the last group when total generation fell by at least half as much as gas.`,
    `The chart covers countries that generated at least ${MIN_SYSTEM} TWh in the same months a year earlier, ${endText(shown.map((r) => r.area))}. The CSV has every country.`,
    outpaced.length ? `Total generation grew by more than ${OUTPACED} times the fall in gas in ${list}.` : "",
    world ? `World data runs to ${monthYear(world.to)} and includes Ember’s estimates.` : "",
    leftOut(excluded).trim(),
  ].filter(Boolean).map((text) => `<li>${escape(text)}</li>`).join("");
  tables.shift = [
    ["Country", "From", "To", "What rose most", ...M.SHIFT_FUELS.map((fuel) => `${fuel} change (TWh)`), "Total generation change (TWh)", "Gas change (%)", "Total generation a year earlier (TWh)"],
    ...[...rows].sort((a, b) => gas(a) - gas(b)).map((r) => [
      r.area.name, data.months[r.from], data.months[r.to], gas(r) <= -M.MIN_BASE ? M.whatRoseMost(r) : "Gas did not fall",
      ...M.SHIFT_FUELS.map((fuel) => r.fuels[fuel].change), r.total.change, r.fuels.Gas.pct, r.total.previous,
    ]),
  ];
};

const renderSwap = () => {
  const { rows } = M.compareShifts(data, state.from);
  const users = rows.filter((r) => r.fuels.Gas.previousShare >= MIN_GAS_SHARE);
  const swapped = (r, fuel) => r.fuels.Gas.shareChange <= -SWAP_POINTS && r.fuels[fuel].shareChange >= SWAP_POINTS;
  const count = (fuel) => users.filter((r) => swapped(r, fuel)).length;
  const [coal, clean] = [count("Coal"), count("Wind and solar")];
  setText("swap-title", `Where gas lost share, wind and solar gained in ${clean} ${clean === 1 ? "country" : "countries"} and coal in ${coal}`);
  setText("swap-subtitle", `${periodText(users.map((r) => r.area)).replace("Change", "Change in share of generation")} from the same months a year earlier, in percentage points`);
  const gas = users.map((r) => r.fuels.Gas.shareChange);
  const gains = users.flatMap((r) => [r.fuels.Coal.shareChange, r.fuels["Wind and solar"].shareChange]);
  for (const [id, fuel] of [["swap-coal", "Coal"], ["swap-clean", "Wind and solar"]]) {
    C.scatter($(id), {
      points: users.map((r) => ({ name: r.area.name, x: r.fuels.Gas.shareChange, y: r.fuels[fuel].shareChange, strong: swapped(r, fuel) })),
      ticksX: C.niceTicks(Math.min(0, ...gas), Math.max(0, ...gas), 5), ticksY: C.niceTicks(Math.min(0, ...gains), Math.max(0, ...gains), 6),
      color: FUEL_COLORS[fuel], xTitle: "Change in gas’s share", format: (v) => `${v > 0 ? "+" : v < 0 ? MINUS : ""}${Math.abs(v)}`,
      label: `Scatterplot of the change in ${fuel.toLowerCase()}’s share against the change in gas’s share`,
      tooltipFor: (i) => {
        const r = users[i];
        return `<strong>${escape(r.area.name)}, ${shortMonthYear(r.from)} to ${shortMonthYear(r.to)}</strong>` +
          ["Gas", "Coal", "Wind and solar"].map((f) => tipRow(`${f} share`, `${number(r.fuels[f].previousShare, 1)}% to ${number(r.fuels[f].share, 1)}% (${points(r.fuels[f].shareChange)})`, FUEL_COLORS[f])).join("");
      },
      onPick: (i) => spotlight(users[i].area.name),
    });
    const names = users.filter((r) => swapped(r, fuel)).sort((a, b) => b.fuels[fuel].shareChange - a.fuels[fuel].shareChange).map((r) => areaPhrase(r.area.name).replace(/^the /, ""));
    $(`${id}-names`).innerHTML = `<strong>Gas lost share and ${fuel.toLowerCase()} gained:</strong> ${names.map(escape).join(", ") || "none"}`;
  }
  setText("swap-note", `${SOURCE} Colored points: gas lost at least ${SWAP_POINTS} point and the other source gained at least ${SWAP_POINTS}; a country can count in both. On the dashed line, the gain equals the loss of gas. Shows the ${users.length} countries where gas supplied at least ${MIN_GAS_SHARE}% of generation a year earlier, ${endText(users.map((r) => r.area))}.`);
  tables.swap = [
    ["Country", "From", "To", ...["Gas", "Coal", "Wind and solar"].flatMap((f) => [`${f} share a year earlier (%)`, `${f} share (%)`, `${f} share change (points)`])],
    ...[...users].sort((a, b) => a.fuels.Gas.shareChange - b.fuels.Gas.shareChange).map((r) => [
      r.area.name, data.months[r.from], data.months[r.to], ...["Gas", "Coal", "Wind and solar"].flatMap((f) => [r.fuels[f].previousShare, r.fuels[f].share, r.fuels[f].shareChange]),
    ]),
  ];
};

// "fell faster", "was already falling" and so on, from the monthly averages.
const gasStory = ({ before, since }) => {
  const start = monthYear(state.from);
  const flat = (value) => Math.abs(value) < 0.005;
  if (since === null || before === null) return null;
  if (flat(since)) return `has barely changed since ${start}`;
  if (since < 0) {
    if (flat(before)) return `has fallen since ${start}`;
    if (before > 0) return `has fallen since ${start}, after rising in the year before`;
    return since < before ? `has fallen faster since ${start} than in the year before` : `was already falling before ${start}`;
  }
  if (flat(before)) return `has risen since ${start}`;
  return before < 0 ? `has risen since ${start}, after falling in the year before` : `was already rising before ${start}`;
};

const renderSpot = () => {
  const area = data.byName.get(state.spot);
  const sources = ["Gas", "Coal", "Wind and solar"].filter((source) => M.reports(area, source));
  const panels = sources.map((source) => ({ source, ...M.beforeAndAfter(area, source, state.from) }));
  const months = panels[0].months.map((m) => m.index);
  const where = inArea(area.name);
  const story = gasStory(panels[0]);
  setText("spot-title", story ? `Gas generation ${where} ${story}` : `Coal, gas, wind and solar generation ${where}`);
  setText("spot-subtitle", `Change in monthly generation from the same month a year earlier, ${monthYear(months[0])}–${monthYear(months.at(-1))}, in TWh`);

  const values = panels.flatMap((p) => p.months.map((m) => m.change ?? 0));
  const ticks = C.niceTicks(Math.min(0, ...values), Math.max(0, ...values), 3);
  const cells = panels.map((p) => {
    const cell = document.createElement("div");
    const average = p.before === null || p.since === null ? "" : `: <span>average ${twh(p.before)} TWh a month in the 12 months before, ${twh(p.since)} since</span>`;
    cell.innerHTML = `<p class="panel-title">${p.source}${average}</p><div class="chart"></div>`;
    return cell;
  });
  $("spot-charts").replaceChildren(...cells);
  panels.forEach((p, n) => C.beforeAfterBars(cells[n].lastElementChild, {
    bars: p.months.map((m) => m.change), split: 12, averages: [p.before, p.since], ticks, color: FUEL_COLORS[p.source],
    labels: n === panels.length - 1 ? months.map((i) => shortMonth(i)) : null,
    marker: n === 0 ? (data.months[state.from] === HORMUZ ? "Hormuz closure" : `From ${shortMonthYear(state.from)}`) : null,
    format: (v) => `${v > 0 ? "+" : v < 0 ? MINUS : ""}${Math.abs(v).toLocaleString("en-US")}`,
    label: `Bar chart of the monthly change in ${p.source.toLowerCase()} generation ${where}`,
    tooltipFor: (i) => {
      const m = p.months[i];
      const show = (value) => (value === null ? "–" : `${number(value, digitsFor(value))} TWh`);
      return `<strong>${p.source}, ${monthYear(m.index)}</strong>${tipRow(yearOf(m.index), show(m.current))}${tipRow(yearOf(m.index) - 1, show(m.previous))}${tipRow("Change", m.change === null ? "–" : `${twh(m.change)} TWh${m.pct === null ? "" : ` (${pctText(m.pct)})`}`)}`;
    },
  }));
  setText("spot-note", `${SOURCE} Pale bars show the 12 months before ${monthYear(state.from)}, solid bars ${isCapped([area]) ? "the 12 months from then on" : "the months since"}. Dashed lines show the average for each period. All panels share one scale.${area.region ? " Figures include Ember’s estimates for countries that have not reported." : ""}`);
  tables.spot = [
    ["Month", ...sources.flatMap((s) => [`${s} (TWh)`, `${s} a year earlier (TWh)`, `${s} change (TWh)`])],
    ...months.map((i, n) => [data.months[i], ...panels.flatMap((p) => [p.months[n].current, p.months[n].previous, p.months[n].change])]),
  ];
};

const renderShift = () => {
  renderContext();
  renderReplaced();
  renderSwap();
  renderSpot();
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
  renderShift();
  renderYearly();
  renderGrowth();
  renderDemand();
  renderProvinces();
  renderIndia();
};

// Calendar years that can be compared with the year before, newest first. A new
// year appears once the slowest of the areas shown has reported January.
const lastShared = () => Math.min(...["World", ...BIG_THREE, "European Union"].map((name) => M.lastReported(data.byName.get(name))));
const yearsShown = () => Array.from({ length: yearOf(lastShared()) - yearOf(0) }, (_, n) => yearOf(lastShared()) - n);

// The comparison month goes in the link only when it differs from the default,
// so an ordinary link keeps up with new data and a chosen month stays fixed.
const writeHash = () => {
  const params = new URLSearchParams({ area: state.area, fuel: state.fuel, measure: state.measure });
  if (state.through !== M.defaultThrough(data)) params.set("through", data.months[state.through]);
  if (state.scope !== "countries") params.set("scope", state.scope);
  if (state.year !== yearsShown()[0]) params.set("year", state.year);
  if (state.growthArea !== "World") params.set("growth", state.growthArea);
  if (state.window !== "year") params.set("months", state.window);
  if (state.demandPeriod !== demandYears()[0]) params.set("demand", state.demandPeriod);
  if (state.provinceView !== "change") params.set("map", state.provinceView);
  if (data.china && state.provincePeriod !== provinceYears()[0]) params.set("provinces", state.provincePeriod);
  if (data.india && state.indiaPeriod !== indiaYears()[0]) params.set("india", state.indiaPeriod);
  if (state.demandSource !== "Wind and solar") params.set("supply", state.demandSource);
  if (state.spot !== "South Korea") params.set("country", state.spot);
  if (state.contextArea !== "World") params.set("context", state.contextArea);
  if (state.contextFuel !== "Coal") params.set("source", state.contextFuel);
  if (data.months[state.from] !== HORMUZ) params.set("from", data.months[state.from]);
  history.replaceState(null, "", `#${params}`);
};

const throughOptions = () => {
  const newest = data.months.length - 1;
  const months = Array.from({ length: 12 }, (_, n) => newest - n);
  if (!months.includes(state.through)) months.push(state.through); // from an older link
  return options(months.map((i) => [i, monthYear(i)]));
};

// Start months that leave at least three months of world data to compare.
const lastStart = () => M.lastReported(data.byName.get("World")) - M.MIN_SHIFT_MONTHS + 1;
const fromOptions = () => {
  const months = new Set([...Array.from({ length: 12 }, (_, n) => lastStart() - n), data.position.get(HORMUZ), state.from]);
  return options([...months].sort((a, b) => b - a).map((i) => [i, monthYear(i)]));
};

// Any gas user with data since the start month, so late reporters such as
// Pakistan can be looked at even when they are too short to rank.
const canSpotlight = (area) => M.reports(area, "Gas") && M.lastReported(area) >= state.from;
const areaOptions = (allowed) => {
  const names = (regions) => data.areas.filter((a) => a.region === regions && a.name !== "World" && allowed(a)).map((a) => [a.name]);
  return `${options([["World"]])}<optgroup label="Countries">${options(names(false))}</optgroup><optgroup label="Regions">${options(names(true))}</optgroup>`;
};

const choose = (changes) => {
  Object.assign(state, changes);
  if (!canSpotlight(data.byName.get(state.spot))) state.spot = "South Korea";
  if (!canContext(data.byName.get(state.contextArea))) state.contextArea = "World";
  // Total generation is always 100% of itself, so it is not offered as a share.
  $("fuel").querySelector(`option[value="${M.TOTAL}"]`).disabled = state.measure === "share";
  if (state.measure === "share" && state.fuel === M.TOTAL) state.fuel = "Coal";
  for (const key of ["area", "fuel", "measure"]) $(key).value = state[key];
  $("through").innerHTML = throughOptions();
  $("through").value = state.through;
  $("scope").value = state.scope;
  $("year").innerHTML = options([[SINCE_HORMUZ, `Since ${monthYear(data.position.get(HORMUZ))} (Hormuz crisis)`], ...yearsShown().map((year) => [year])]);
  $("year").value = state.year;
  $("growth-area").innerHTML = areaOptions(canShowGrowth);
  $("growth-area").value = state.growthArea;
  const [newest, ...earlier] = demandYears();
  $("demand-period").innerHTML = options([
    [SINCE_HORMUZ, `Since ${monthYear(data.position.get(HORMUZ))} (Hormuz crisis)`],
    [newest, M.lastReported(data.byName.get("World")) < data.position.get(`${newest}-01`) + 11 ? `${newest} so far` : newest],
    ...earlier.map((year) => [year]),
    [SINCE_2019, `${yearOf(0)} to ${newest} (same months)`],
  ]);
  $("demand-period").value = state.demandPeriod;
  if (data.china) {
    const [latest, ...before] = provinceYears();
    $("provinces-period").innerHTML = options([
      [SINCE_HORMUZ, `Since ${monthYear(data.position.get(HORMUZ))} (Hormuz crisis)`],
      [latest, M.lastReported(data.china) < data.position.get(`${latest}-01`) + 11 ? `${latest} so far` : latest],
      ...before.map((year) => [year]),
    ]);
    $("provinces-period").value = state.provincePeriod;
    $("provinces-view").innerHTML = options(Object.entries(PROVINCE_VIEWS));
    $("provinces-view").value = state.provinceView;
  }
  if (data.india) {
    const [latest, ...before] = indiaYears();
    $("india-period").innerHTML = options([
      [SINCE_HORMUZ, `Since ${monthYear(data.position.get(HORMUZ))} (Hormuz crisis)`],
      [latest, indiaLast() < data.position.get(`${latest}-01`) + 11 ? `${latest} so far` : latest],
      ...before.map((year) => [year]),
    ]);
    $("india-period").value = state.indiaPeriod;
  }
  $("demand-source").innerHTML = options(Object.entries(SUPPLY));
  $("demand-source").value = state.demandSource;
  $("from").innerHTML = fromOptions();
  $("from").value = state.from;
  $("spot").innerHTML = areaOptions(canSpotlight);
  $("spot").value = state.spot;
  $("context-area").innerHTML = areaOptions(canContext);
  $("context-area").value = state.contextArea;
  $("context-fuel").innerHTML = options(CONTEXT_FUELS.map((fuel) => [fuel]));
  $("context-fuel").value = state.contextFuel;
  writeHash();
  render();
};
const jumpTo = (id) => $(id).scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
const spotlight = (name) => {
  C.hideTooltip();
  state.spot = name;
  $("spot").value = name;
  writeHash();
  renderShift();
  jumpTo("spotlight");
};
const pickArea = (area) => {
  choose({ area });
  jumpTo("explore");
};

const readHash = () => {
  const params = new URLSearchParams(location.hash.slice(1));
  if (data.byName.has(params.get("area"))) state.area = params.get("area");
  if (FUEL_COLORS[params.get("fuel")] && params.get("fuel") !== "Other") state.fuel = params.get("fuel");
  if (Object.hasOwn(MEASURES, params.get("measure"))) state.measure = params.get("measure");
  const through = data.position.get(params.get("through"));
  state.through = through >= 12 ? through : M.defaultThrough(data); // needs a year earlier to compare with
  const from = data.position.get(params.get("from"));
  state.from = from >= 12 && from <= lastStart() ? from : data.position.get(HORMUZ);
  const spot = data.byName.get(params.get("country"));
  state.spot = spot && canSpotlight(spot) ? spot.name : "South Korea";
  const place = data.byName.get(params.get("context"));
  state.contextArea = place && canContext(place) ? place.name : "World";
  state.contextFuel = CONTEXT_FUELS.includes(params.get("source")) ? params.get("source") : "Coal";
  state.scope = params.get("scope") === "regions" ? "regions" : "countries";
  const year = Number(params.get("year"));
  state.year = params.get("year") === SINCE_HORMUZ ? SINCE_HORMUZ : yearsShown().includes(year) ? year : yearsShown()[0];
  const grower = data.byName.get(params.get("growth"));
  state.growthArea = grower && canShowGrowth(grower) ? grower.name : "World";
  state.window = params.get("months") === SINCE_HORMUZ ? SINCE_HORMUZ : "year";
  const demand = params.get("demand");
  state.demandPeriod = [SINCE_HORMUZ, SINCE_2019].includes(demand) ? demand : demandYears().includes(Number(demand)) ? Number(demand) : demandYears()[0];
  if (data.china) {
    const period = params.get("provinces");
    state.provinceView = params.get("map") === "mix" ? "mix" : "change";
    state.provincePeriod = period === SINCE_HORMUZ ? period : provinceYears().includes(Number(period)) ? Number(period) : provinceYears()[0];
  }
  if (data.india) {
    const period = params.get("india");
    state.indiaPeriod = period === SINCE_HORMUZ ? period : indiaYears().includes(Number(period)) ? Number(period) : indiaYears()[0];
  }
  state.demandSource = Object.hasOwn(SUPPLY, params.get("supply")) ? params.get("supply") : "Wind and solar";
};

const options = (items) => items.map(([value, label = value]) => `<option value="${escape(value)}">${escape(label)}</option>`).join("");

// A shared link that only changes the figures below the explorer opens there,
// since they come further down the page. A reload keeps the reader's place.
const linkTarget = () => {
  const params = new URLSearchParams(location.hash.slice(1));
  const explorer = state.area !== "World" || state.fuel !== "Coal" || state.measure !== "generation" || ["through", "scope"].some((key) => params.has(key));
  if (explorer || performance.getEntriesByType("navigation")[0]?.type !== "navigate") return null;
  if (params.has("india")) return "india";
  if (params.has("provinces") || params.has("map")) return "provinces";
  if (params.has("demand") || params.has("supply")) return "demand";
  if (params.has("growth") || params.has("months")) return "growth";
  if (params.has("year")) return "yearly";
  return params.has("context") || params.has("source") ? "context" : params.has("country") ? "spotlight" : params.has("from") ? "hormuz" : null;
};

const start = async () => {
  const response = await fetch("./data/ember-monthly.json", { cache: "no-cache" });
  if (!response.ok) throw new Error(`Data file: ${response.status}`);
  data = M.indexData(await response.json());
  readHash();
  const target = linkTarget();

  const regions = data.areas.filter((a) => a.region && a.name !== "World");
  const countries = data.areas.filter((a) => !a.region);
  $("area").innerHTML = `${options([["World"]])}<optgroup label="Regions">${options(regions.map((a) => [a.name]))}</optgroup><optgroup label="Countries">${options(countries.map((a) => [a.name]))}</optgroup>`;
  $("fuel").innerHTML = `${options([[M.TOTAL, "All fuels"]])}<optgroup label="Groups">${options(Object.keys(M.GROUPS).map((g) => [g]))}</optgroup><optgroup label="Fuels">${options(data.fuels.map((f) => [f]))}</optgroup>`;
  $("measure").innerHTML = options(Object.entries(MEASURES).map(([key, m]) => [key, m.label]));

  const newest = data.months.length - 1;
  const worldLast = M.lastReported(data.byName.get("World"));
  const updated = new Date(`${data.updated}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  setText("data-status", `World data through ${monthYear(worldLast)}; some countries through ${monthYear(newest)}. Checked daily for new data; last changed ${updated}.`);

  document.querySelectorAll("figcaption").forEach((caption) => caption.insertAdjacentHTML("beforeend", '<img src="./assets/gem-logo.svg" alt="Global Energy Monitor" height="40" />'));

  addDownloads();

  $("controls").addEventListener("submit", (event) => event.preventDefault());
  for (const key of ["area", "fuel", "measure"]) $(key).addEventListener("change", (event) => choose({ [key]: event.target.value }));
  $("through").addEventListener("change", (event) => { state.through = Number(event.target.value); writeHash(); renderAreas(); });
  $("scope").addEventListener("change", (event) => { state.scope = event.target.value; writeHash(); renderAreas(); });
  $("year").addEventListener("change", (event) => { state.year = event.target.value === SINCE_HORMUZ ? SINCE_HORMUZ : Number(event.target.value); writeHash(); renderYearly(); });
  $("window").addEventListener("change", (event) => { state.window = event.target.value; writeHash(); renderGrowth(); });
  $("growth-area").addEventListener("change", (event) => { state.growthArea = event.target.value; writeHash(); renderGrowth(); });
  $("demand-period").addEventListener("change", (event) => { const { value } = event.target; state.demandPeriod = Number(value) || value; writeHash(); renderDemand(); });
  $("provinces-view").addEventListener("change", (event) => { state.provinceView = event.target.value; writeHash(); renderProvinces(); });
  $("provinces-period").addEventListener("change", (event) => { const { value } = event.target; state.provincePeriod = Number(value) || value; writeHash(); renderProvinces(); });
  $("india-period").addEventListener("change", (event) => { const { value } = event.target; state.indiaPeriod = Number(value) || value; writeHash(); renderIndia(); });
  $("demand-source").addEventListener("change", (event) => { state.demandSource = event.target.value; writeHash(); renderDemand(); });
  $("from").addEventListener("change", (event) => { choose({ from: Number(event.target.value) }); });
  $("context-area").addEventListener("change", (event) => { state.contextArea = event.target.value; writeHash(); renderShift(); });
  $("context-fuel").addEventListener("change", (event) => { state.contextFuel = event.target.value; writeHash(); renderShift(); });
  $("spot").addEventListener("change", (event) => { state.spot = event.target.value; writeHash(); renderShift(); });
  document.querySelectorAll("[data-jump]").forEach((button) => button.addEventListener("click", () => jumpTo(button.dataset.jump)));
  window.addEventListener("hashchange", () => { readHash(); choose({}); });

  $("main").hidden = false;
  choose({});
  if (target) document.fonts.ready.then(() => $(target).scrollIntoView());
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
