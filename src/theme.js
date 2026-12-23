// Colors from the GEM style guide and GEM Color Guide
// (https://observablehq.com/d/76aaf1373f5dfdab).

// "Global Integrated Power Tracker" fuel palette. The guide has no entry for
// Ember's two "other" categories: other fossil takes the guide's medium grey
// and other renewables takes geothermal's midnight green.
export const FUEL_COLORS = {
  Coal: "#7F142A",
  Gas: "#CA4A50",
  "Other fossil": "#6E8C91",
  Nuclear: "#4A57A8",
  Hydro: "#099ED8",
  Wind: "#65BD8B",
  Solar: "#FFE366",
  Bioenergy: "#A0AAE5",
  "Other renewables": "#004F61",
  "Wind and solar": "#65BD8B",
  Fossil: "#7F142A",
  Clean: "#099ED8",
  "Total generation": "#016B83",
  Other: "#6E8C91",
  "Net imports": "#BECCCF",
  Demand: "#016B83",
};

// The same hue mixed with 60% white, for earlier years beside a solid bar.
export const pale = (hex) => `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.4 + 255 * 0.6).toString(16).padStart(2, "0")).join("")}`;

// "Pop and background": the current year in orange, the year before in teal,
// earlier years in grey until the reader highlights one.
export const CURRENT_YEAR = "#FE4F2D";
export const PREVIOUS_YEAR = "#016B83";
export const EARLIER_YEAR = "#BECCCF";
const HIGHLIGHTS = ["#4A57A8", "#7F142A", "#65BD8B", "#099ED8", "#061F5F"];
export const highlightColor = (year) => HIGHLIGHTS[year % HIGHLIGHTS.length];
