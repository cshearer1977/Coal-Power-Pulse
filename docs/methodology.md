# Methodology

## Source

[Ember, Monthly Electricity Data](https://ember-energy.org/data/monthly-electricity-data/) (CC BY 4.0), read from Ember's [global monthly CSV](https://files.ember-energy.org/public-downloads/generation/outputs/release_generation_monthly_global.csv). Ember revises past months, so each refresh replaces the full history.

The CSV replaced the Ember API as the source in December 2026. The two held the same values, but the API rounds to 0.01 TWh and the CSV to 0.001 TWh. That matters for small series: rounding moved more than 4,600 monthly year-on-year changes by over 5 percentage points.

## Definitions

- **Latest month**: the last month for which Ember has total generation for that area. It differs by country.
- **Year to date**: January through the latest month, against the same months of the previous year.
- **Last 12 months**: the 12 months ending in the latest month, against the 12 before.
- **Share**: the fuel's generation divided by total generation over the period. Changes are in percentage points.
- **Groups**: *Wind and solar*; *Fossil* (coal, gas, other fossil); *Clean* (nuclear, hydro, wind, solar, bioenergy, other renewables). These follow Ember's groupings.
- **Emissions**: lifecycle emissions in CO₂ equivalent over 100 years, including upstream methane, supply chains and manufacturing. They are not stack CO₂.

## Rules

1. **Same months only.** If either period has a missing month, no change is shown.
2. **Zero and missing are different.** Ember's nine fuels sum to its published total in every month, so a fuel omitted from a reported month is read as zero. This is how phase-outs appear, such as Ireland's last coal in June 2025. Two exceptions:
   - A month is treated as missing when the omitted fuels supplied more than a quarter of the last complete month. In the December 2026 release this applies only to Kyrgyzstan, April to June 2026, which lists solar alone.
   - A fuel Ember never shows for a country, such as solar in Ukraine, is described as not shown rather than as zero.
3. **Countries are compared over one common period.** The default is January through the most recent month for which reporting countries made up at least 80% of world generation. Countries without every month are named below the table and left out of the ranking.
4. **World is Ember's own figure**, not a sum of the countries shown. The 88 countries account for about 95% of world coal generation.
5. **Rankings use absolute change.** Percentages are not averaged across countries, and are blank when the base is below 0.05 TWh (or Mt).
6. **2019 is a baseline.** It is used for 2020 changes and is displayed only in the coal in context figure.

## Growth in electricity demand

- **Which countries the growth came from**: shown by calendar year, or since March 2026. The current year runs to the latest month every area shown has reported. Every row covers the same months, ending with the slowest of the areas shown. "Everyone else" is Ember's world figure less the areas named, so rises and falls within it cancel out. One country's rise can equal most of the world's net rise while other countries also rose and fell.
- **Demand** is Ember's figure: total generation plus net imports. It includes grid losses. The refresh checks that identity in every area and month.
- **Trade data**: Ember lists no trade for some countries, including Japan, Australia, Brazil and Mexico, so their demand equals generation. The figure's notes name them. Four countries (Armenia, Kyrgyzstan, Singapore and Tajikistan) have trade data in only some months. Their demand is treated as missing in the other months, because comparing the two would show a change that never happened.
- **Growth against growth**: the TWh a source added is compared with the TWh demand added over the same months. "Equaled or exceeded" describes those totals only. It does not show which plants served which demand, or that supply matched demand hour by hour or around the clock.
- **By source**: the change in each source and in net imports adds up to the change in demand. A source's share can pass 100% when others fall, and is not shown when demand rose by less than 0.05 TWh. Shares above 300% are labeled ">300%", because demand hardly grew.
- **By country**: countries are grouped by whether wind and solar, or all clean power, grew by at least as much as demand, at least half as much, or less. The chart shows the 20 largest electricity users. The headline and group counts cover every country with data.
- **Clean power** follows Ember's grouping: wind, solar, hydro, nuclear, bioenergy and other renewables. Its published clean total equals the sum of these in every area and month. Clean does not mean zero emissions.
- **Periods**: past years are full calendar years. The current year, the period since March 2026 and the comparison with 2019 run to each country's latest month, with at least three months required. The 2019 comparison sets this year's months against the same months of 2019, which smooths out single-year swings.

## China's provinces

- **Source**: [Ember, China Electricity Data](https://ember-energy.org/data/china-electricity-data/) (CC BY 4.0), a separate file from the global release. It covers 31 provincial-level regions.
- **Estimates**: Ember scales the provinces to the national total for each fuel. It divides provincial thermal power between coal, gas, other fossil fuels and bioenergy, starting from plant capacity in GEM's data, and allocates much of the solar. See [Ember's method](https://storage.googleapis.com/emb-prod-bkt-publicdata/public-downloads/ember_china_generation_methodology.pdf).
- **Southern grid**: Guangdong, Guangxi, Guizhou, Hainan and Yunnan, the area of China Southern Power Grid. The headline compares it with the other 26 provinces only when coal rose in all five and fell overall in the rest. Otherwise it counts the provinces where coal rose, and the map has no shading. The southern grid is singled out because it is largely separate: [few lines connect it to State Grid](https://ieeexplore.ieee.org/document/10689650/), which runs most of the rest of China, so little power is traded between them. Both totals add up provinces, so their sum can differ slightly from the national figure.
- **Map**: each square's area is proportional to the change in coal generation or, in the generation mix view, to total generation. Positions are approximate.
- **Generation, not demand**: Ember publishes no provincial demand, and some provinces send much of their power to others. Total generation is therefore never used as a stand-in for demand: in 2025 Yunnan generated well over its own use, and Guangdong well under.
- **Checks**: the refresh requires 31 provinces, fuels that sum to each total within 0.02 TWh, and provinces that sum to the national coal and total figures within 0.5%. If this file fails, its last good data stays and the rest of the site still updates.

## Demand growth in India's grid regions

- **Source**: Grid-India's daily power supply reports, compiled by Robbie Andrew in [Indian Energy and Emissions Data](https://robbieandrew.github.io/india/). Ember publishes no state or regional demand for India, and its state generation data ended in November 2025 when this was built. Grid-India reports demand by state but wind and solar only by region, so regions are the smallest areas that can be compared.
- **Terms**: neither source states an explicit reuse license on the pages checked in December 2026. The site stores monthly totals only and credits both.
- **Monthly totals**: daily figures added up by month. A month is used only when no more than two days are missing, which are filled with the month's daily average. If demand, wind or solar is missing in any region, the month is left out for all of them. The exception is wind in the East and Northeast, which report none.
- **Scope**: the national grid. In 2026 Grid-India reports about 8% less demand and about a quarter less solar than Ember. For March to September 2026, wind and solar growth equaled 50% of demand growth in Grid-India's data and 49% in Ember's. The gap is wider in some years, such as 2025 (more than 200% against 155%), when demand hardly grew.
- **Trade**: wind and solar are counted where they are generated, and regions trade power.
- **Checks**: the refresh requires valid daily values, no duplicate days, regions that sum to India within 1%, no gaps before the latest month, and no loss of months already published. If this file fails, its last good data stays and the rest of the site still updates.

## Coal and gas since the Hormuz closure

- **Period**: from March 2026, or the chosen month, to each country's latest month, against the same months a year earlier. A period never runs past 12 months. Countries with fewer than three comparable months are left out and named.
- **Different end months**: late-reporting countries are kept rather than cut to a common period, because they include major LNG importers. Compare countries with that in mind.
- **Where gas fell**: the 20 largest falls in gas in TWh, among countries that generated at least 10 TWh in the same months a year earlier. Bars are percentages of total generation a year earlier. The fuels add up to the change in total generation.
- **Coal in context**: opens on world coal, using Ember's own world figures, and can show any country and any of five sources. The change is in TWh against the same months a year earlier. The share is shown for the same months of every year since 2019, on bars that start at zero. "Added more than eight times as much power" compares TWh added, not growth rates.
- **Headline of the gas figure**: both the count and the conclusion cover every country where gas fell by at least 0.05 TWh, not only those on the chart.
- **What rose most**: each country is grouped by the source with the largest rise in TWh. Where total generation fell by at least half as much as gas, it is grouped under lower total generation instead. The source that rose most did not necessarily replace gas: where demand is growing quickly, most of the rise is new generation.
- **Shares**: countries where gas supplied at least 5% of generation a year earlier. A shift counts when gas lost at least 1 percentage point and the other source gained at least 1.
- **Before and after**: each month against the same month a year earlier, for the 12 months before the start month and every month since. Averages use only months with a year-earlier figure.
- **Not causal**: the figures show changes that happened together. Hydro, nuclear outages, demand and existing trends also move gas use.

## Limits

- World and regional totals include Ember's estimates for countries that have not reported. Recent months are the least certain.
- Monthly data can be narrower in scope than annual data. Captive industrial power is often missing, distributed solar and bioenergy are often under-reported, and India's monthly coal data covers grid power only.
- For EU countries, monthly generation is net of plants' own use. Annual figures are gross.
- Months are not adjusted for length. February 2020 and 2024 had 29 days, which adds about 3.6%.

## Checks on every refresh

The refresh stops, and the site keeps its last good data, if:

- a column is missing or a value is not a number;
- there are duplicate rows, negative generation or future dates;
- fewer than 80 areas are present, or World is missing;
- the nine fuels do not sum to total generation within 0.02 TWh in any area and month;
- demand is not generation plus net imports, within 0.02 TWh, in any area and month;
- more than 0.1% of year-on-year changes differ from Ember's own published changes by over 0.5 points.
