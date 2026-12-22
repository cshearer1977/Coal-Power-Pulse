// SVG drawing helpers. Each function takes plain values and returns or fills an
// element; none of them do any calculation on the data.

const NS = "http://www.w3.org/2000/svg";
export const svg = (tag, attributes = {}, text) => {
  const node = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (text !== undefined) node.textContent = text;
  return node;
};

const tooltip = document.querySelector("#tooltip");
export const showTooltip = (html, x, y) => {
  tooltip.innerHTML = html;
  tooltip.hidden = false;
  const { width, height } = tooltip.getBoundingClientRect();
  tooltip.style.left = `${Math.max(8, x + 16 + width > innerWidth - 8 ? x - width - 16 : x + 16)}px`;
  tooltip.style.top = `${Math.max(8, Math.min(y - height / 2, innerHeight - height - 8))}px`;
};
export const hideTooltip = () => {
  tooltip.hidden = true;
};

export const niceTicks = (min, max, count = 5) => {
  const raw = (max - min || Math.abs(max) || 1) / count;
  const size = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].find((n) => n * size >= raw * 0.999) * size;
  const first = Math.floor(min / step + 1e-9);
  const last = Math.max(first + 1, Math.ceil(max / step - 1e-9));
  return Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toPrecision(12)));
};

const frame = (container, height, label, minWidth = 280) => {
  const width = Math.max(minWidth, container.clientWidth);
  const root = svg("svg", { viewBox: `0 0 ${width} ${height}`, height, role: "img", "aria-label": label });
  container.replaceChildren(root);
  return { root, width, height };
};

const textWidth = (text) => text.length * 7.4;

const drawYAxis = (root, ticks, y, left, right, format, zero) => {
  for (const tick of ticks) {
    root.append(
      svg("line", { class: tick === 0 && zero ? "zero" : "grid", x1: left, x2: right, y1: y(tick), y2: y(tick) }),
      svg("text", { x: left - 10, y: y(tick) + 5, "text-anchor": "end" }, format(tick))
    );
  }
};

// Pointer, touch and arrow-key access to the columns of a chart.
const addColumns = (root, { count, xAt, left, top, plotWidth, plotHeight, onSelect, onClear }) => {
  const layer = svg("rect", { x: left, y: top, width: plotWidth, height: plotHeight, fill: "transparent", tabindex: 0, "aria-label": "Use the left and right arrow keys to read values" });
  let active = count - 1;
  const select = (index, event) => {
    active = Math.max(0, Math.min(count - 1, index));
    const box = root.getBoundingClientRect();
    onSelect(active, event?.clientX ?? box.left + xAt(active), event?.clientY ?? box.top + top + plotHeight / 2);
  };
  const nearest = (event) => {
    const x = event.clientX - root.getBoundingClientRect().left;
    let best = 0;
    for (let i = 1; i < count; i += 1) if (Math.abs(xAt(i) - x) < Math.abs(xAt(best) - x)) best = i;
    return best;
  };
  const clear = () => {
    hideTooltip();
    onClear?.();
  };
  layer.addEventListener("pointermove", (event) => select(nearest(event), event));
  layer.addEventListener("pointerdown", (event) => select(nearest(event), event));
  layer.addEventListener("pointerleave", clear);
  layer.addEventListener("focus", () => layer.matches(":focus-visible") && select(active));
  layer.addEventListener("blur", clear);
  layer.addEventListener("keydown", (event) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    select(active + step);
  });
  root.append(layer);
};

// Breaks the line wherever a value is missing.
const linePath = (values, x, y) => {
  let pen = "M";
  return values
    .map((value, i) => {
      if (value === null) {
        pen = "M";
        return "";
      }
      const point = `${pen}${x(i).toFixed(1)},${y(value).toFixed(1)}`;
      pen = "L";
      return point;
    })
    .join("");
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// series: [{ year, values[12], color, emphasis }], drawn in the order given
export const yearLines = (container, { series, format, label, tooltipFor }) => {
  const { root, width, height } = frame(container, 400, label);
  const all = series.flatMap((s) => s.values).filter((v) => v !== null);
  const low = Math.min(...all);
  const high = Math.max(...all);
  const truncated = low > high * 0.4;
  const ticks = niceTicks(truncated ? low : 0, high || 1);
  const left = Math.max(...ticks.map((t) => textWidth(format(t)))) + 14;
  const [right, top, bottom] = [width - 44, 12, height - 36];
  const x = (i) => left + 8 + (i * (right - left - 16)) / 11;
  const y = (v) => bottom - ((v - ticks[0]) / (ticks.at(-1) - ticks[0])) * (bottom - top);

  drawYAxis(root, ticks, y, left, right, format, true);
  MONTHS.forEach((month, i) => {
    root.append(svg("text", { x: x(i), y: height - 10, "text-anchor": "middle" }, width < 480 ? month[0] : month));
  });

  const labels = [];
  for (const s of series) {
    root.append(svg("path", { d: linePath(s.values, x, y), fill: "none", stroke: s.color, "stroke-width": s.emphasis ? 2.5 : 1.25, "stroke-linejoin": "round", "stroke-linecap": "round" }));
    const last = s.values.findLastIndex((v) => v !== null);
    if (s.emphasis && last !== -1) {
      root.append(svg("circle", { cx: x(last), cy: y(s.values[last]), r: 4, fill: s.color, stroke: "#fff", "stroke-width": 1.5 }));
      labels.push({ x: x(last) + 8, y: y(s.values[last]) + 5, last, text: String(s.year) });
    }
  }
  // Keep end labels apart when lines finish close together.
  labels.sort((a, b) => b.y - a.y);
  labels.forEach((item, i) => {
    for (const other of labels.slice(0, i)) {
      if (Math.abs(other.x - item.x) < 40 && other.y - item.y < 17) item.y = other.y - 17;
    }
    root.append(svg("text", { class: "strong halo", x: item.x, y: item.y }, item.text));
  });

  const marker = svg("g");
  root.append(marker);
  addColumns(root, {
    count: 12, xAt: x, left, top, plotWidth: right - left, plotHeight: bottom - top,
    onClear: () => marker.replaceChildren(),
    onSelect: (i, px, py) => {
      marker.replaceChildren(svg("line", { x1: x(i), x2: x(i), y1: top, y2: bottom, stroke: "#3A4A50", "stroke-width": 0.75 }));
      for (const s of series) if (s.emphasis && s.values[i] !== null) marker.append(svg("circle", { cx: x(i), cy: y(s.values[i]), r: 4.5, fill: s.color, stroke: "#fff", "stroke-width": 1.5 }));
      showTooltip(tooltipFor(i), px, py);
    },
  });
  return { truncated: truncated && ticks[0] > 0 };
};

// bars: [{ value, color }]; years: [{ label, start }]
export const changeBars = (container, { bars, years, format, label, tooltipFor }) => {
  const { root, width, height } = frame(container, 300, label);
  const values = bars.map((bar) => bar.value ?? 0);
  const ticks = niceTicks(Math.min(0, ...values), Math.max(0, ...values));
  const left = Math.max(...ticks.map((t) => textWidth(format(t)))) + 14;
  const [right, top, bottom] = [width, 12, height - 36];
  const slot = (right - left) / bars.length;
  const x = (i) => left + slot * (i + 0.5);
  const y = (v) => bottom - ((v - ticks[0]) / (ticks.at(-1) - ticks[0])) * (bottom - top);
  drawYAxis(root, ticks, y, left, right, format, true);
  const rects = bars.map((bar, i) => {
    const value = bar.value ?? 0;
    const rect = svg("rect", { x: x(i) - slot * 0.38, width: slot * 0.76, y: Math.min(y(value), y(0)), height: Math.abs(y(value) - y(0)), fill: bar.color });
    root.append(rect);
    return rect;
  });
  for (const year of years) {
    const next = Math.min(bars.length, year.start + 12);
    if (slot * (next - year.start) > 34) root.append(svg("text", { x: left + (slot * (year.start + next)) / 2, y: height - 10, "text-anchor": "middle" }, year.label));
    if (year.start) root.append(svg("line", { class: "zero", x1: left + slot * year.start, x2: left + slot * year.start, y1: bottom, y2: bottom + 6 }));
  }
  const clear = () => rects.forEach((rect) => rect.removeAttribute("opacity"));
  addColumns(root, {
    count: bars.length, xAt: x, left, top, plotWidth: right - left, plotHeight: bottom - top, onClear: clear,
    onSelect: (i, px, py) => {
      rects.forEach((rect, j) => rect.setAttribute("opacity", i === j ? 1 : 0.45));
      showTooltip(tooltipFor(i), px, py);
    },
  });
};

// rows: [{ year, toDate, rest, color, restColor }]
export const annualBars = (container, { rows, format, valueFormat, label, tooltipFor }) => {
  const { root, width, height } = frame(container, 340, label);
  const ticks = niceTicks(0, Math.max(...rows.map((r) => r.toDate + (r.rest ?? 0))) || 1);
  const left = Math.max(...ticks.map((t) => textWidth(format(t)))) + 14;
  const [right, top, bottom] = [width, 12, height - 36];
  const slot = (right - left) / rows.length;
  const x = (i) => left + slot * (i + 0.5);
  const y = (v) => bottom - (v / ticks.at(-1)) * (bottom - top);
  drawYAxis(root, ticks, y, left, right, format, true);
  rows.forEach((row, i) => {
    const w = Math.min(slot * 0.7, 88);
    root.append(svg("rect", { x: x(i) - w / 2, width: w, y: y(row.toDate), height: bottom - y(row.toDate), fill: row.color }));
    if (row.rest) root.append(svg("rect", { x: x(i) - w / 2, width: w, y: y(row.toDate + row.rest), height: Math.max(0, y(row.toDate) - y(row.toDate + row.rest) - 1), fill: row.restColor }));
    if (slot > 56 && bottom - y(row.toDate) > 28) root.append(svg("text", { x: x(i), y: y(row.toDate) + 20, "text-anchor": "middle", style: `fill:${row.ink}` }, valueFormat(row.toDate)));
    root.append(svg("text", { x: x(i), y: height - 10, "text-anchor": "middle" }, slot < 40 ? `’${String(row.year).slice(2)}` : row.year));
  });
  addColumns(root, { count: rows.length, xAt: x, left, top, plotWidth: right - left, plotHeight: bottom - top, onSelect: (i, px, py) => showTooltip(tooltipFor(i), px, py) });
};

// rows: [{ name, value, text }], one shared scale, zero line in the middle ground
export const divergingBars = (container, { rows, color, label, tooltipFor, onPick }) => {
  const rowHeight = 28;
  const { root, width, height } = frame(container, rows.length * rowHeight + 8, label);
  const nameWidth = Math.min(180, Math.max(...rows.map((r) => textWidth(r.name))) + 12);
  const valueWidth = Math.max(...rows.map((r) => textWidth(r.text))) + 12;
  const low = Math.min(0, ...rows.map((r) => r.value));
  const high = Math.max(0, ...rows.map((r) => r.value));
  const start = nameWidth + (low < 0 ? valueWidth : 0);
  const end = width - (high > 0 ? valueWidth : 8);
  const x = (v) => start + ((v - low) / (high - low || 1)) * (end - start);
  rows.forEach((row, i) => {
    const top = i * rowHeight + 4;
    const group = svg("g", { style: "cursor:pointer" });
    group.append(
      svg("rect", { x: 0, y: top, width, height: rowHeight, fill: "transparent" }),
      svg("text", { x: 0, y: top + 19 }, row.name),
      svg("rect", { x: Math.min(x(0), x(row.value)), y: top + 4, width: Math.max(1, Math.abs(x(row.value) - x(0))), height: rowHeight - 8, fill: color }),
      svg("text", { x: x(row.value) + (row.value < 0 ? -6 : 6), y: top + 19, "text-anchor": row.value < 0 ? "end" : "start" }, row.text)
    );
    group.addEventListener("pointermove", (event) => showTooltip(tooltipFor(i), event.clientX, event.clientY));
    group.addEventListener("pointerleave", hideTooltip);
    group.addEventListener("click", () => onPick(i));
    root.append(group);
  });
  root.append(svg("line", { class: "zero", x1: x(0), x2: x(0), y1: 0, y2: height }));
};

export const inlineBar = (value, low, high, color) => {
  const root = svg("svg", { viewBox: "0 0 100 22", preserveAspectRatio: "none", "aria-hidden": "true" });
  const x = (v) => ((v - low) / (high - low || 1)) * 100;
  root.append(
    svg("rect", { x: Math.min(x(0), x(value)), y: 3, width: Math.abs(x(value) - x(0)), height: 16, fill: color }),
    svg("line", { class: "zero", x1: x(0), x2: x(0), y1: 0, y2: 22, "vector-effect": "non-scaling-stroke" })
  );
  return root;
};

export const smallLines = (container, { series, format, label }) => {
  const { root, width, height } = frame(container, 130, label, 100);
  const all = series.flatMap((s) => s.values).filter((v) => v !== null);
  const top = niceTicks(0, Math.max(...all) || 1, 4).at(-1);
  const x = (i) => 3 + (i * (width - 6)) / 11;
  const y = (v) => 106 - (v / top) * 88;
  root.append(
    svg("line", { class: "grid", x1: 0, x2: width, y1: y(top), y2: y(top) }),
    svg("line", { class: "zero", x1: 0, x2: width, y1: y(0), y2: y(0) }),
    svg("text", { x: 0, y: y(top) - 4 }, format(top)),
    svg("text", { x: 0, y: height - 6 }, "Jan"),
    svg("text", { x: width, y: height - 6, "text-anchor": "end" }, "Dec")
  );
  for (const s of series) root.append(svg("path", { d: linePath(s.values, x, y), fill: "none", stroke: s.color, "stroke-width": s.emphasis ? 2 : 1, "stroke-linejoin": "round" }));
};
