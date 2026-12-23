// Downloads. A figure is measured on the page at the style guide's 800px width
// and redrawn as one standalone SVG with real text; the PNG is made from it.

import { svg } from "./charts.js";

const PADDING = 24;
const PNG_SCALE = 3;
const LOGO_URL = "./assets/gem-logo.svg";

const save = (blob, name) => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
};

/* ---------- CSV ---------- */

// Plain hyphen-minus numbers, no thousands separators, blanks for missing.
// Three decimals is the precision of Ember's file.
const csvCell = (value) => {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return String(Number(value.toFixed(3)));
  return /[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
};
export const toCsv = (rows) => rows.map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";

// The byte-order mark makes Excel read names such as Türkiye correctly.
export const downloadCsv = (rows, name) => save(new Blob(["\uFEFF", toCsv(rows)], { type: "text/csv;charset=utf-8" }), `${name}.csv`);

/* ---------- figure to SVG ---------- */

const ruler = document.createElement("canvas").getContext("2d");
const SVG_STYLES = ["fill", "fill-opacity", "stroke-dasharray", "stroke", "stroke-width", "stroke-linejoin", "stroke-linecap", "paint-order", "opacity"];
const TEXT_STYLES = ["font-family", "font-size", "font-weight", "text-anchor"];

const setTextStyle = (node, style) => {
  node.setAttribute("font-family", style.fontFamily.replaceAll('"', "'"));
  node.setAttribute("font-size", style.fontSize);
  node.setAttribute("font-weight", style.fontWeight);
  node.setAttribute("fill", style.color);
};

// One <text> per rendered line, so wrapping matches the page.
const drawText = (textNode, add) => {
  const style = getComputedStyle(textNode.parentElement);
  ruler.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const { fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent } = ruler.measureText("x");
  const range = document.createRange();
  const lines = [];
  for (const match of textNode.data.matchAll(/\S+/g)) {
    range.setStart(textNode, match.index);
    range.setEnd(textNode, match.index + match[0].length);
    // A word containing a dash can itself break across lines.
    const pieces = range.getClientRects().length > 1 ? [...match[0]].map((c, i) => [match.index + i, c]) : [[match.index, match[0]]];
    for (const [start, piece] of pieces) {
      range.setStart(textNode, start);
      range.setEnd(textNode, start + piece.length);
      const box = range.getBoundingClientRect();
      if (!box.width) continue;
      const line = lines.at(-1);
      if (line && Math.abs(line.box.top - box.top) < 2) line.text += (start > line.end ? " " : "") + piece;
      else lines.push({ box, text: piece });
      lines.at(-1).end = start + piece.length;
      lines.at(-1).right = box.right;
    }
  }
  for (const { box, text, right } of lines) {
    const baseline = box.top + (box.height - ascent - descent) / 2 + ascent;
    const node = svg("text", {}, text);
    setTextStyle(node, style);
    // Anchor right-aligned text on the right, so columns of figures line up
    // even where a program substitutes another font.
    if (style.textAlign === "right") node.setAttribute("text-anchor", "end");
    add(node, style.textAlign === "right" ? right : box.left, baseline);
  }
};

// Copies a chart with its styling written onto each element, because a
// standalone file has no stylesheet.
const copyChart = (source) => {
  const group = svg("g");
  const box = source.getBoundingClientRect();
  const view = source.viewBox.baseVal;
  const stretch = box.width / view.width; // 1 except for the bars inside tables
  const copyInto = (parent, from) => {
    for (const child of from.children) {
      if (child.getAttribute("fill") === "transparent") continue;
      const copy = child.cloneNode(false);
      const style = getComputedStyle(child);
      for (const name of ["class", "style", "tabindex", "aria-label", "vector-effect"]) copy.removeAttribute(name);
      if (child.tagName !== "g") {
        for (const name of child.tagName === "text" ? [...SVG_STYLES, ...TEXT_STYLES] : SVG_STYLES) {
          const value = style.getPropertyValue(name);
          if (value && value !== "normal") copy.setAttribute(name, value.replaceAll('"', "'"));
        }
      }
      if (child.tagName === "text") copy.textContent = child.textContent;
      if (Math.abs(stretch - 1) > 0.001) {
        for (const name of ["x", "x1", "x2", "width"]) if (copy.hasAttribute(name)) copy.setAttribute(name, copy.getAttribute(name) * stretch);
      }
      parent.append(copy);
      copyInto(copy, child);
    }
  };
  copyInto(group, source);
  return group;
};

const isVisible = (color) => color !== "transparent" && !/, 0\)$/.test(color);

// Runs without yielding, while the page is laid out for export.
const drawFigure = (figure) => {
  const frame = figure.getBoundingClientRect();
  const width = Math.round(frame.width + PADDING * 2);
  const height = Math.ceil(frame.height + PADDING * 2);
  const root = svg("svg", { xmlns: "http://www.w3.org/2000/svg", width, height, viewBox: `0 0 ${width} ${height}` });
  root.append(svg("title", {}, figure.querySelector("h2").textContent), svg("rect", { width, height, fill: "#FFFFFF" }));
  const [left, top] = [frame.left - PADDING, frame.top - PADDING];
  const round = (n) => Number(n.toFixed(2));
  const addText = (node, x, y) => {
    node.setAttribute("x", round(x - left));
    node.setAttribute("y", round(y - top));
    root.append(node);
  };

  const walk = (element) => {
    for (const child of element.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        drawText(child, addText);
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const box = child.getBoundingClientRect();
      if (!box.width && !box.height) continue;
      if (child.tagName === "svg") {
        const chart = copyChart(child);
        chart.setAttribute("transform", `translate(${round(box.left - left)} ${round(box.top - top)})`);
        root.append(chart);
        continue;
      }
      if (child.tagName === "IMG") {
        // Only the place is recorded here; addLogo fills it in.
        root.append(svg("g", { transform: `translate(${round(box.left - left)} ${round(box.top - top)})`, "data-logo-height": box.height }));
        continue;
      }
      const style = getComputedStyle(child);
      if (child.tagName === "I" && isVisible(style.backgroundColor)) {
        root.append(svg("rect", { x: round(box.left - left), y: round(box.top - top), width: round(box.width), height: round(box.height), fill: style.backgroundColor }));
      }
      for (const [side, y] of [["top", box.top], ["bottom", box.bottom]]) {
        const size = parseFloat(style.getPropertyValue(`border-${side}-width`));
        if (!size || style.getPropertyValue(`border-${side}-style`) !== "solid") continue;
        root.append(svg("line", { x1: round(box.left - left), x2: round(box.right - left), y1: round(y - top), y2: round(y - top), stroke: style.getPropertyValue(`border-${side}-color`), "stroke-width": size }));
      }
      walk(child);
    }
  };
  walk(figure);
  return root;
};

const loadLogo = async () => {
  const response = await fetch(LOGO_URL);
  if (!response.ok) throw new Error(`Logo: ${response.status}`);
  const text = await response.text();
  const logo = new DOMParser().parseFromString(text, "image/svg+xml");
  return {
    height: Number(logo.documentElement.getAttribute("viewBox").split(" ")[3]),
    fill: text.match(/fill:\s*(#[0-9a-f]+)/i)[1],
    paths: [...logo.querySelectorAll("path")].map((path) => path.getAttribute("d")),
  };
};

const addLogo = async (root) => {
  const logo = await loadLogo();
  for (const mark of root.querySelectorAll("[data-logo-height]")) {
    const scale = mark.getAttribute("data-logo-height") / logo.height;
    mark.setAttribute("transform", `${mark.getAttribute("transform")} scale(${scale})`);
    mark.removeAttribute("data-logo-height");
    for (const d of logo.paths) mark.append(svg("path", { d, fill: logo.fill }));
  }
};

const toDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });

// Embeds only the characters the figure uses. If Google Fonts cannot be
// reached the file still names the fonts and falls back to a system face.
const embedFonts = async (root) => {
  const characters = [...new Set(root.textContent)].join("");
  const query = `family=Barlow+Semi+Condensed:wght@400;600;700&family=Plus+Jakarta+Sans:wght@400;600;700&text=${encodeURIComponent(characters)}`;
  try {
    const response = await fetch(`https://fonts.googleapis.com/css2?${query}`);
    if (!response.ok) throw new Error(`Fonts: ${response.status}`);
    let css = await response.text();
    const urls = [...new Set([...css.matchAll(/url\((https:[^)]+)\)/g)].map((match) => match[1]))];
    const files = await Promise.all(urls.map(async (url) => {
      const file = await fetch(url);
      if (!file.ok) throw new Error(`Font file: ${file.status}`);
      return toDataUrl(await file.blob());
    }));
    urls.forEach((url, i) => { css = css.replaceAll(url, files[i]); });
    root.prepend(svg("style", {}, css));
  } catch (error) {
    console.warn("Fonts were not embedded in the download.", error);
  }
};

const rasterize = async (markup, width, height) => {
  const url = URL.createObjectURL(new Blob([markup], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    // Safari can report the image ready before its embedded fonts are.
    await new Promise((resolve) => setTimeout(resolve, 150));
    const canvas = document.createElement("canvas");
    canvas.width = width * PNG_SCALE;
    canvas.height = height * PNG_SCALE;
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("PNG could not be created"))), "image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
};

// `redraw` renders the page. It runs once at export width and once to restore,
// with no pause between, so the reader never sees the change. The capture must
// stay ahead of the first `await`: the file then always holds the selection
// that was showing, and named, when the button was pressed.
export const downloadFigure = async (figure, format, name, redraw) => {
  let root;
  document.body.classList.add("exporting");
  try {
    redraw();
    root = drawFigure(figure);
  } finally {
    document.body.classList.remove("exporting");
    redraw();
  }
  await addLogo(root);
  await embedFonts(root);
  const markup = `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(root)}`;
  const blob = format === "svg"
    ? new Blob([markup], { type: "image/svg+xml;charset=utf-8" })
    : await rasterize(markup, Number(root.getAttribute("width")), Number(root.getAttribute("height")));
  save(blob, `${name}.${format}`);
};
