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
export const annualBars = (container, { rows, format, valueFormat, label, tooltipFor, chartHeight = 340 }) => {
  const { root, width, height } = frame(container, chartHeight, label);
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
    const group = svg("g", onPick ? { style: "cursor:pointer" } : {});
    group.append(
      svg("rect", { x: 0, y: top, width, height: rowHeight, fill: "transparent" }),
      svg("text", { x: 0, y: top + 19 }, row.name),
      svg("rect", { x: Math.min(x(0), x(row.value)), y: top + 4, width: Math.max(1, Math.abs(x(row.value) - x(0))), height: rowHeight - 8, fill: row.color ?? color }),
      svg("text", { x: x(row.value) + (row.value < 0 ? -6 : 6), y: top + 19, "text-anchor": row.value < 0 ? "end" : "start" }, row.text)
    );
    group.addEventListener("pointermove", (event) => showTooltip(tooltipFor(i), event.clientX, event.clientY));
    group.addEventListener("pointerleave", hideTooltip);
    if (onPick) group.addEventListener("click", () => onPick(i));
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

// One row per country, in groups: stacked changes either side of zero, with a
// ring for the net change. Parts are drawn outward from zero in the order given.
// groups: [{ heading, rows: [{ name, detail, figure, parts: [{ value, color }], net, id }] }]
export const shiftBars = (container, { groups, figureTitle, format, label, tooltipFor, onPick }) => {
  const width = Math.max(280, container.clientWidth);
  const narrow = width < 560;
  const [rowHeight, headingHeight, head] = [narrow ? 58 : 34, 40, 30];
  const rows = groups.flatMap((group) => group.rows);
  const { root, height } = frame(container, head + rows.length * rowHeight + groups.length * headingHeight + 4, label);
  const totals = rows.flatMap((row) => [
    row.parts.reduce((sum, p) => sum + Math.min(0, p.value), 0),
    row.parts.reduce((sum, p) => sum + Math.max(0, p.value), 0),
  ]);
  const ticks = niceTicks(Math.min(0, ...totals), Math.max(0, ...totals), narrow ? 4 : 6);
  const [left, right] = [narrow ? 18 : 290, width - 18];
  const x = (v) => left + ((v - ticks[0]) / (ticks.at(-1) - ticks[0])) * (right - left);
  for (const tick of ticks) {
    root.append(
      svg("line", { class: "grid", x1: x(tick), x2: x(tick), y1: head - 6, y2: height }),
      svg("text", { x: x(tick), y: 16, "text-anchor": "middle" }, format(tick))
    );
  }
  root.append(svg("line", { class: "zero", x1: x(0), x2: x(0), y1: head - 6, y2: height }));
  if (!narrow) root.append(svg("text", { class: "strong", x: 0, y: 16 }, "Country"), svg("text", { class: "strong", x: 262, y: 16, "text-anchor": "end" }, figureTitle));
  let top = head;
  for (const { heading, rows: members } of groups) {
    root.append(
      svg("rect", { x: 0, y: top + 6, width, height: headingHeight - 10, fill: "#F2F2EB" }),
      svg("text", { class: "strong", x: 8, y: top + 26 }, heading)
    );
    top += headingHeight;
    for (const row of members) {
      const bar = narrow ? top + 26 : top + 6;
      const group = svg("g", { style: "cursor:pointer" });
      group.append(
        svg("rect", { x: 0, y: top, width, height: rowHeight, fill: "transparent" }),
        svg("text", { class: "halo", x: 0, y: narrow ? top + 18 : top + 23 }, `${row.name} (${row.detail})`),
        svg("text", { class: "strong halo", x: narrow ? width : 262, y: narrow ? top + 18 : top + 23, "text-anchor": "end" }, narrow ? `${row.figure} TWh` : row.figure)
      );
      let [down, up] = [0, 0];
      for (const part of row.parts) {
        const start = part.value < 0 ? down : up;
        const end = start + part.value;
        if (part.value < 0) down = end;
        else up = end;
        const size = Math.abs(x(end) - x(start));
        if (size > 0.2) group.append(svg("rect", { x: Math.min(x(start), x(end)), y: bar, width: size, height: 22, fill: part.color, stroke: "#FFFFFF", "stroke-width": 0.75 }));
      }
      group.append(
        svg("line", { class: "zero", x1: x(0), x2: x(0), y1: bar, y2: bar + 22 }),
        svg("circle", { cx: x(row.net), cy: bar + 11, r: 5, fill: "#FFFFFF", stroke: "#3A4A50", "stroke-width": 2 })
      );
      group.addEventListener("pointermove", (event) => showTooltip(tooltipFor(row.id), event.clientX, event.clientY));
      group.addEventListener("pointerleave", hideTooltip);
      group.addEventListener("click", () => onPick(row.id));
      root.append(group);
      top += rowHeight;
    }
  }
};

// points: [{ name, x, y, strong }]. Both axes share one scale, and the dashed
// line marks where y rises by exactly what x loses.
export const scatter = (container, { points, ticksX, ticksY, color, xTitle, format, label, tooltipFor, onPick }) => {
  const { root, width, height } = frame(container, 400, label);
  const [left, right, top, bottom] = [46, width - 16, 12, height - 54];
  const x = (v) => left + ((v - ticksX[0]) / (ticksX.at(-1) - ticksX[0])) * (right - left);
  const y = (v) => bottom - ((v - ticksY[0]) / (ticksY.at(-1) - ticksY[0])) * (bottom - top);
  for (const tick of ticksY) root.append(svg("line", { class: tick === 0 ? "zero" : "grid", x1: left, x2: right, y1: y(tick), y2: y(tick) }), svg("text", { x: left - 8, y: y(tick) + 5, "text-anchor": "end" }, format(tick)));
  for (const tick of ticksX) root.append(svg("line", { class: tick === 0 ? "zero" : "grid", x1: x(tick), x2: x(tick), y1: top, y2: bottom }), svg("text", { x: x(tick), y: bottom + 22, "text-anchor": "middle" }, format(tick)));
  root.append(svg("text", { class: "strong", x: (left + right) / 2, y: height - 8, "text-anchor": "middle" }, xTitle));
  const reach = Math.min(-ticksX[0], ticksY.at(-1));
  root.append(svg("line", { x1: x(-reach), y1: y(reach), x2: x(0), y2: y(0), stroke: "#6E8C91", "stroke-width": 1.5, "stroke-dasharray": "5 4" }));

  const order = points.map((point, i) => ({ ...point, i })).sort((a, b) => a.strong - b.strong);
  for (const p of order) {
    const group = svg("g", { style: "cursor:pointer" });
    group.append(
      svg("circle", { cx: x(p.x), cy: y(p.y), r: 11, fill: "transparent" }),
      svg("circle", { cx: x(p.x), cy: y(p.y), r: 5, fill: p.strong ? color : "#BECCCF", stroke: "#FFFFFF", "stroke-width": 1 })
    );
    group.addEventListener("pointermove", (event) => showTooltip(tooltipFor(p.i), event.clientX, event.clientY));
    group.addEventListener("pointerleave", hideTooltip);
    group.addEventListener("click", () => onPick(p.i));
    root.append(group);
  }

  // Name points from the outside in, wherever a label fits without touching
  // another label or point. The rest are named on hover and in the CSV.
  const taken = points.map((p) => ({ l: x(p.x) - 5, r: x(p.x) + 5, t: y(p.y) - 5, b: y(p.y) + 5 }));
  const hits = (box) => taken.some((o) => box.l < o.r && box.r > o.l && box.t < o.b && box.b > o.t);
  const distance = (p) => Math.hypot(p.x, p.y);
  for (const p of [...points].filter((q) => q.strong || (distance(q) > 5 && Math.abs(q.y) > 1)).sort((a, b) => b.strong - a.strong || distance(b) - distance(a))) {
    const [cx, cy, w] = [x(p.x), y(p.y), textWidth(p.name)];
    for (const [anchor, dx, dy] of [["start", 9, 5], ["end", -9, 5], ["middle", 0, -10], ["middle", 0, 21]]) {
      const l = anchor === "start" ? cx + dx : anchor === "end" ? cx + dx - w : cx - w / 2;
      const box = { l, r: l + w, t: cy + dy - 13, b: cy + dy + 3 };
      if (box.l < left || box.r > right + 6 || box.t < top || box.b > bottom || hits(box)) continue;
      taken.push(box);
      root.append(svg("text", { class: "halo", x: cx + dx, y: cy + dy, "text-anchor": anchor, "pointer-events": "none" }, p.name));
      break;
    }
  }
};

// One bar a month either side of a dividing line, pale before it and solid
// after, with each side's average. bars: [value or null]
export const beforeAfterBars = (container, { bars, split, averages, ticks, labels, marker, color, format, label, tooltipFor }) => {
  const { root, width, height } = frame(container, labels ? 178 : 150, label);
  const left = Math.max(...ticks.map((t) => textWidth(format(t)))) + 14;
  const [right, top, bottom] = [width, marker ? 26 : 10, labels ? height - 30 : height - 4];
  const slot = (right - left) / bars.length;
  const x = (i) => left + slot * (i + 0.5);
  const y = (v) => bottom - ((v - ticks[0]) / (ticks.at(-1) - ticks[0])) * (bottom - top);
  drawYAxis(root, ticks, y, left, right, format, true);
  const rects = bars.map((value, i) => {
    const v = value ?? 0;
    const rect = svg("rect", { x: x(i) - slot * 0.38, width: slot * 0.76, y: Math.min(y(v), y(0)), height: Math.abs(y(v) - y(0)), fill: color, "fill-opacity": i < split ? 0.4 : 1 });
    root.append(rect);
    return rect;
  });
  const middle = left + slot * split;
  root.append(svg("line", { x1: middle, x2: middle, y1: marker ? 4 : top, y2: bottom, stroke: "#3A4A50", "stroke-width": 1 }));
  if (marker) root.append(svg("text", { class: "strong halo", x: middle + 6, y: 15 }, marker));
  for (const [value, from, to] of [[averages[0], left, middle - 2], [averages[1], middle + 2, right]]) {
    if (value === null || to <= from) continue;
    // Dashed over a white band, so it reads against dark bars and apart from
    // the solid zero line.
    for (const [stroke, size] of [["#FFFFFF", 4], ["#002430", 2]]) {
      root.append(svg("line", { x1: from, x2: to, y1: y(value), y2: y(value), stroke, "stroke-width": size, "stroke-dasharray": size === 2 ? "7 5" : "none" }));
    }
  }
  if (labels) labels.forEach((text, i) => {
    if (width >= 560 || (i - split) % 3 === 0) root.append(svg("text", { x: x(i), y: height - 8, "text-anchor": "middle" }, text));
  });
  addColumns(root, {
    count: bars.length, xAt: x, left, top, plotWidth: right - left, plotHeight: bottom - top,
    onClear: () => rects.forEach((rect) => rect.removeAttribute("stroke")),
    onSelect: (i, px, py) => {
      rects.forEach((rect, j) => (i === j ? rect.setAttribute("stroke", "#3A4A50") : rect.removeAttribute("stroke")));
      showTooltip(tooltipFor(i), px, py);
    },
  });
};

// One column a year: changes stacked either side of zero in a fixed order, a
// ring for the net change. A part can carry a label, drawn inside it if it fits.
// columns: [{ label, parts: [{ value, color, text }], net }]
export const stackedColumns = (container, { columns, format, label, tooltipFor }) => {
  const { root, width, height } = frame(container, 390, label);
  const totals = columns.flatMap(({ parts }) => [
    parts.reduce((sum, p) => sum + Math.min(0, p.value), 0),
    parts.reduce((sum, p) => sum + Math.max(0, p.value), 0),
  ]);
  const ticks = niceTicks(Math.min(0, ...totals), Math.max(0, ...totals), 6);
  const left = Math.max(...ticks.map((t) => textWidth(format(t)))) + 14;
  const [right, top, bottom] = [width, 12, height - 36];
  const slot = (right - left) / columns.length;
  const x = (i) => left + slot * (i + 0.5);
  const y = (v) => bottom - ((v - ticks[0]) / (ticks.at(-1) - ticks[0])) * (bottom - top);
  drawYAxis(root, ticks, y, left, right, format, true);
  const barWidth = Math.min(slot * 0.68, 76);
  columns.forEach((column, i) => {
    let [down, up] = [0, 0];
    for (const part of column.parts) {
      const start = part.value < 0 ? down : up;
      const end = start + part.value;
      if (part.value < 0) down = end;
      else up = end;
      const size = Math.abs(y(end) - y(start));
      if (size > 0.2) root.append(svg("rect", { x: x(i) - barWidth / 2, width: barWidth, y: Math.min(y(start), y(end)), height: size, fill: part.color, stroke: "#FFFFFF", "stroke-width": 0.75 }));
      if (part.text && size > 22) {
        // Keep the label clear of the ring: above or below it inside the bar if
        // there is room, otherwise beside it.
        const [ring, high, low] = [y(column.net), Math.min(y(start), y(end)) + 11, Math.max(y(start), y(end)) - 11];
        const spots = [(high + low) / 2, high, low, ring - 17, ring + 17].filter((spot) => spot >= high && spot <= low && Math.abs(spot - ring) >= 16);
        const beside = spots.length ? 0 : Math.min(barWidth / 2 - textWidth(part.text) / 2 - 2, textWidth(part.text) / 2 + 8);
        root.append(svg("text", { class: "strong", x: x(i) - Math.max(0, beside), y: (spots[0] ?? (high + low) / 2) + 5, "text-anchor": "middle", style: "fill:#002430" }, part.text));
      }
    }
    root.append(
      svg("circle", { cx: x(i), cy: y(column.net), r: 5, fill: "#FFFFFF", stroke: "#3A4A50", "stroke-width": 2 }),
      svg("text", { x: x(i), y: bottom + 24, "text-anchor": "middle" }, slot < 40 ? `’${column.label.slice(2)}` : column.label)
    );
  });
  root.append(svg("line", { class: "zero", x1: left, x2: right, y1: y(0), y2: y(0) }));
  addColumns(root, { count: columns.length, xAt: x, left, top, plotWidth: right - left, plotHeight: bottom - top, onSelect: (i, px, py) => showTooltip(tooltipFor(i), px, py) });
};

// The same rows in several panels that share one scale: side by side where
// there is room, stacked on a phone.
// panels: [{ heading, total, color, values: [number] }]; names: [string]
export const panelBars = (container, { names, panels, format, label, tooltipFor }) => {
  const stacked = Math.max(280, container.clientWidth) < 640;
  const [rowHeight, headHeight, gap] = [32, 54, 24];
  const block = headHeight + names.length * rowHeight;
  const { root, width } = frame(container, stacked ? panels.length * block + (panels.length - 1) * gap : block + 4, label);
  const nameWidth = Math.max(...names.map(textWidth)) + 14;
  const all = panels.flatMap((panel) => panel.values);
  const [low, high] = [Math.min(0, ...all), Math.max(0, ...all)];
  const valueWidth = Math.max(...all.map((v) => textWidth(format(v)))) + 8;
  const panelWidth = stacked ? width - nameWidth : (width - nameWidth - gap * (panels.length - 1)) / panels.length;
  const x = (v) => (low < 0 ? valueWidth : 0) + ((v - low) / (high - low || 1)) * (panelWidth - valueWidth * (low < 0 ? 2 : 1));

  panels.forEach((panel, p) => {
    const left = stacked ? nameWidth : nameWidth + p * (panelWidth + gap);
    const top = stacked ? p * (block + gap) : 0;
    const zero = left + x(0);
    const start = stacked ? 0 : zero;
    root.append(
      svg("text", { class: "strong", x: start, y: top + 16 }, panel.heading),
      svg("text", { x: start, y: top + 37 }, panel.total)
    );
    names.forEach((name, i) => {
      const y = top + headHeight + i * rowHeight;
      const value = panel.values[i];
      if (stacked || p === 0) root.append(svg("text", { x: 0, y: y + 20 }, name));
      const group = svg("g");
      group.append(
        svg("rect", { x: left, y, width: panelWidth, height: rowHeight, fill: "transparent" }),
        svg("rect", { x: left + Math.min(x(0), x(value)), y: y + 5, width: Math.max(1, Math.abs(x(value) - x(0))), height: rowHeight - 10, fill: panel.color }),
        svg("text", { x: left + x(value) + (value < 0 ? -6 : 6), y: y + 20, "text-anchor": value < 0 ? "end" : "start" }, format(value))
      );
      group.addEventListener("pointermove", (event) => showTooltip(tooltipFor(p, i), event.clientX, event.clientY));
      group.addEventListener("pointerleave", hideTooltip);
      root.append(group);
    });
    root.append(svg("line", { class: "zero", x1: zero, x2: zero, y1: top + headHeight - 4, y2: top + block }));
  });
};

// Two or more bars per country, in groups, on one scale.
// groups: [{ heading, rows: [{ id, name, detail, bars: [{ value, color, text }] }] }]
// heading and detail are optional.
export const pairedBars = (container, { groups, format, label, tooltipFor, onPick }) => {
  const width = Math.max(280, container.clientWidth);
  const narrow = width < 560;
  const [barHeight, headingHeight, head] = [18, 40, 30];
  const nameOf = (row) => (row.detail ? `${row.name} (${row.detail})` : row.name);
  const rows = groups.flatMap((group) => group.rows);
  const barsHeight = rows[0].bars.length * (barHeight + 1);
  const rowHeight = barsHeight + (narrow ? 34 : 12);
  const { root, height } = frame(container, head + rows.length * rowHeight + groups.filter((group) => group.heading).length * headingHeight + 4, label);
  const bars = rows.flatMap((row) => row.bars);
  const ticks = niceTicks(Math.min(0, ...bars.map((b) => b.value)), Math.max(0, ...bars.map((b) => b.value)), narrow ? 3 : 6);
  // Room for the longest label beyond the end of any bar.
  const room = Math.max(...bars.map((b) => textWidth(b.text))) + 10;
  const names = narrow ? 0 : Math.max(...rows.map((row) => textWidth(nameOf(row)))) + 12;
  const [left, right] = [names + (ticks[0] < 0 ? room : 8), width - room];
  const x = (v) => left + ((v - ticks[0]) / (ticks.at(-1) - ticks[0])) * (right - left);
  for (const tick of ticks) {
    root.append(
      svg("line", { class: "grid", x1: x(tick), x2: x(tick), y1: head - 6, y2: height }),
      svg("text", { x: x(tick), y: 16, "text-anchor": "middle" }, format(tick))
    );
  }
  let top = head;
  for (const { heading, rows: members } of groups) {
    if (heading) {
      root.append(
        svg("rect", { x: 0, y: top + 6, width, height: headingHeight - 10, fill: "#F2F2EB" }),
        svg("text", { class: "strong", x: 8, y: top + 26 }, heading)
      );
      top += headingHeight;
    }
    for (const row of members) {
      const start = narrow ? top + 26 : top + 5;
      const group = svg("g", onPick ? { style: "cursor:pointer" } : {});
      group.append(
        svg("rect", { x: 0, y: top, width, height: rowHeight, fill: "transparent" }),
        svg("text", { class: "halo", x: 0, y: narrow ? top + 19 : start + barsHeight / 2 + 5 }, nameOf(row))
      );
      row.bars.forEach((bar, i) => {
        const y = start + i * (barHeight + 1);
        const negative = bar.value < 0;
        group.append(
          svg("rect", { x: Math.min(x(0), x(bar.value)), y, width: Math.max(1, Math.abs(x(bar.value) - x(0))), height: barHeight, fill: bar.color }),
          svg("text", { class: "halo", x: x(bar.value) + (negative ? -6 : 6), y: y + 14, "text-anchor": negative ? "end" : "start" }, bar.text)
        );
      });
      group.append(svg("line", { class: "zero", x1: x(0), x2: x(0), y1: start - 2, y2: start + barsHeight + 1 }));
      group.addEventListener("pointermove", (event) => showTooltip(tooltipFor(row.id), event.clientX, event.clientY));
      group.addEventListener("pointerleave", hideTooltip);
      if (onPick) group.addEventListener("click", () => onPick(row.id));
      root.append(group);
      top += rowHeight;
    }
  }
};

// Provinces on a grid that follows the map, each with a square whose area shows
// its value. A square can be split into bands, first part at the bottom.
// Highlighted tiles are shaded as one block.
// tiles: [{ id, name, column, row, value, text, highlight, color, parts: [{ value, color }] }]
// notes: [{ column, row, lines: [string] }]; compass: [{ column, row, text }]; key: [{ value, text }]
export const tileMap = (container, { tiles, notes = [], compass = [], key, keyTitle, room = 58, label, tooltipFor }) => {
  const columns = Math.max(...tiles.map((tile) => tile.column)) + 1;
  const rows = Math.max(...tiles.map((tile) => tile.row)) + 1;
  const tileHeight = room + 50;
  const { root, width } = frame(container, rows * tileHeight, label);
  const tileWidth = width / columns;
  const largest = Math.max(...tiles.map((tile) => Math.abs(tile.value)), ...key.map((item) => item.value)) || 1;
  const side = (value) => Math.sqrt(Math.abs(value) / largest) * room;
  const left = (tile) => tile.column * tileWidth;
  const top = (tile) => tile.row * tileHeight;

  // Tiles touch, with a thin white line between them, so together they read as
  // one country rather than as loose squares.
  for (const tile of tiles) {
    root.append(svg("rect", { x: left(tile) + 1, y: top(tile) + 1, width: tileWidth - 2, height: tileHeight - 2, fill: tile.highlight ? "#DEDBC9" : "#F2F2EB" }));
  }
  for (const mark of compass) {
    root.append(svg("text", { class: "strong", x: left(mark) + tileWidth / 2, y: top(mark) + tileHeight / 2 + 5, "text-anchor": "middle", "letter-spacing": 1.5, style: "fill:#6E8C91" }, mark.text));
  }
  for (const tile of tiles) {
    const center = left(tile) + tileWidth / 2;
    const size = Math.max(side(tile.value), 2);
    const group = svg("g");
    group.append(
      svg("rect", { x: left(tile), y: top(tile), width: tileWidth, height: tileHeight, fill: "transparent" }),
      svg("rect", { x: center - size / 2, y: top(tile) + room + 7 - size, width: size, height: size, fill: tile.color ?? "#BECCCF" }),
      svg("text", { x: center, y: top(tile) + room + 24, "text-anchor": "middle" }, tile.name),
      svg("text", { class: "strong", x: center, y: top(tile) + room + 41, "text-anchor": "middle" }, tile.text)
    );
    let bottom = top(tile) + room + 7;
    for (const part of tile.parts ?? []) {
      const height = (part.value / tile.value) * size;
      bottom -= height;
      if (height > 0.1) group.append(svg("rect", { x: center - size / 2, y: bottom, width: size, height, fill: part.color, stroke: "#FFFFFF", "stroke-width": height > 3 ? 0.75 : 0 }));
    }
    group.addEventListener("pointermove", (event) => showTooltip(tooltipFor(tile.id), event.clientX, event.clientY));
    group.addEventListener("pointerleave", hideTooltip);
    root.append(group);
  }
  for (const note of notes) {
    note.lines.forEach((line, i) => root.append(svg("text", { class: i === 0 ? "strong" : "", x: note.column * tileWidth + 8, y: note.row * tileHeight + 24 + i * 20 }, line)));
  }
  // The size key fills the empty north-west corner.
  root.append(svg("text", { class: "strong", x: 0, y: 18 }, keyTitle));
  let x = 0;
  for (const item of key) {
    const size = side(item.value);
    root.append(
      svg("rect", { x: x + 0.5, y: 36 + side(key[0].value) - size, width: size, height: size, fill: "none", stroke: "#3A4A50", "stroke-width": 1 }),
      svg("text", { x: x + size + 6, y: 34 + side(key[0].value) }, item.text)
    );
    x += size + textWidth(item.text) + 28;
  }
};

// One bar a row, its length showing the total and its bands the parts.
// rows: [{ name, text, parts: [{ value, color }] }]
export const stackedRows = (container, { rows, label, tooltipFor }) => {
  const rowHeight = 28;
  const { root, width } = frame(container, rows.length * rowHeight + 8, label);
  const start = Math.max(...rows.map((row) => textWidth(row.name))) + 12;
  const room = Math.max(...rows.map((row) => textWidth(row.text))) + 10;
  const totals = rows.map((row) => row.parts.reduce((sum, part) => sum + part.value, 0));
  const scale = (width - start - room) / Math.max(...totals);
  rows.forEach((row, i) => {
    const y = i * rowHeight + 4;
    const group = svg("g");
    group.append(svg("rect", { x: 0, y, width, height: rowHeight, fill: "transparent" }), svg("text", { x: 0, y: y + 19 }, row.name));
    let x = start;
    for (const part of row.parts) {
      group.append(svg("rect", { x, y: y + 4, width: part.value * scale, height: rowHeight - 8, fill: part.color }));
      x += part.value * scale;
    }
    group.append(svg("text", { x: x + 6, y: y + 19 }, row.text));
    group.addEventListener("pointermove", (event) => showTooltip(tooltipFor(i), event.clientX, event.clientY));
    group.addEventListener("pointerleave", hideTooltip);
    root.append(group);
  });
};
