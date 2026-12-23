# Power Pulse

A dashboard for viewing Ember's monthly electricity data and comparing each month with the same month in previous years, for 88 countries and economies and 11 regions.

Live site: https://cshearer1977.github.io/Coal-Power-Pulse/

## What it shows

**First, an explorer** for any country, region and fuel:

1. **The selected country and fuel.** Latest month, year to date and last 12 months, each against the same period a year earlier, with every year since 2020 on one chart.
2. **Year-on-year change** for every month.
3. **Annual totals**, split so that part-years are compared only with the same months of other years.
4. **The fuel mix.** What rose and fell this year, for all nine Ember fuels.
5. **Each fuel by month**, every year since 2020 side by side.
6. **All countries.** The largest rises and falls over a common set of months, and a sortable table.

**Then, coal and gas since the Hormuz closure**, from March 2026 or another start month: where gas fell and what rose most, coal or any other fuel beside every other source, for the world or one country, where gas lost share to coal or to wind and solar, and one country before and after.

**Last, growth in electricity demand**, with a menu for the period on each figure:

1. **World growth by country**: all electricity, wind and solar, and coal.
2. **Growth in demand** in the world or one country, beside the change in each source and net imports.
3. **Growth in wind and solar compared with growth in demand**, or all clean power, by country.
4. **China's provinces** as a tile map: the change in coal power, or the generation mix.
5. **Demand growth in India's five grid regions**, beside growth in wind and solar, from Grid-India data.

The explorer shows generation (TWh), share of generation (%) or lifecycle emissions (MtCO₂e). The address bar records the selection, so a view can be shared as a link.

Every figure can be downloaded as a PNG (2,544 pixels wide) or an SVG with editable text, and its data as a CSV.

**Edit text** under a figure makes its title, subtitle and footer editable. The new wording appears in the PNG and SVG. It stays with the current selection, is not saved to the site, and is lost when the page is reloaded.

## Run it

Requires Node 20 or later. There is nothing to install.

```bash
npm start          # serve at http://localhost:8000
npm run refresh    # download the latest Ember release
npm test           # test the calculations
```

No API key is needed.

## Files

| Path | Purpose |
| --- | --- |
| `index.html`, `styles.css` | Page structure and styling |
| `src/metrics.js` | Every calculation on the page |
| `src/app.js` | Wording, controls and tables |
| `src/charts.js` | Chart drawing |
| `src/export.js` | PNG, SVG and CSV downloads |
| `src/theme.js` | GEM colors |
| `scripts/ember.mjs` | Reads and checks Ember's release |
| `scripts/india.mjs` | Reads and checks Grid-India's daily data |
| `scripts/refresh-data.mjs` | Downloads the release and updates the data file |
| `data/ember-monthly.json` | The data the page loads |
| `docs/methodology.md` | How figures are calculated, and their limits |

## Updates

A GitHub Action checks Ember daily at 13:00 UTC. If the numbers changed and pass every check, it commits the new file and redeploys the site. If a check fails, the site keeps its last good data and the action reports the reason.

## Style

Follows the [GEM data visualization style guide](https://globalenergymonitor.org/data-visualization-style-guide) and the [GEM Color Guide](https://observablehq.com/d/76aaf1373f5dfdab).
