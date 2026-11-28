# Sahel food prices dashboard (D3)

Five linked views built with D3 v7:

1. **Where did prices change? (map)**: regions coloured by the price change of the chosen food vs the year before; market dots. Click a region to select it.
2. **When did prices change? (timeline)**: monthly price index (2019 = 100) of the selected region (or all markets) vs world cereal prices (FAO), lean seasons shaded, conflict events per month below. Click a month to jump to its year.
3. **Is this the usual seasonal pattern? (heatmap)**: for each food and month, how much more or less it costs than that year's average (e.g. +7% = 7% more expensive), typical over 2015–2024. The lean season (Jun–Sep) is marked. Click a food to select it.
4. **Are people hungriest where prices rose most? (treemap)**: people projected in crisis in the Jun–Aug lean season (Cadre Harmonisé phase 3–5), grouped by country, coloured by price change, hatched where there were 100+ conflict deaths. Click a box to select a region.
5. **Did price rises follow dry seasons? (bars)**: rainfall in each June–September rainy season as % of the region's usual amount (dry = under 90%, normal = 90–110%, wet = over 110%). With a region selected, one bar per season; with none, each bar counts how many of the 67 regions were dry, normal or wet. Under the bars: price change of the chosen food in the following year, and one sentence for the selected season. Click a bar to jump to the year after.

Controls: food, region, year slider with Play, Reset. Every view has a hover tooltip.

## How to run it

1. Open the `dashboard` folder and double-click `index.html`. It opens in your browser (an internet connection is needed to load D3).
2. To change the dashboard, edit `dashboard.js`, save, and reload the page in the browser (Cmd + R on a Mac, Ctrl + R on Windows).
3. If the data cleaning changes, rebuild the data from the project folder, then reload the page:
   ```bash
   python3 clean_data.py
   python3 dashboard/prepare_dashboard_data.py
   ```

## Files

| File | What it is |
|---|---|
| `index.html` | The page. Loads D3, `dashboard_data.js` and `dashboard.js`. |
| `dashboard.js` | All the D3 code (the only copy). |
| `dashboard_data.js` | The data the page uses (0.4 MB), including region and country outlines. |
| `dashboard_data.json` | The same data as JSON, for Observable (`FileAttachment`) or `d3.json`. |
| `prepare_dashboard_data.py` | Rebuilds both data files from `clean/` (run `clean_data.py` first). |
| `observable_cells.js` | How to set the dashboard up in an Observable notebook (paste `dashboard.js` into cell 4). |

## How the views are linked

`DashboardState()` holds `{food, year, region}` in one `d3.dispatch` model, the same idea as `SelectionModel` in the "D3 Transitions and Selections" tutorial. Clicks call `state.set({...})` or `state.toggleRegion(code)`. Each view listens with its own name (`change.map`, `change.timeline`, `change.heatmap`, `change.treemap`, `change.rain`) and redraws.

## Data notes

- Price index and price change use the median over the region's markets. "All regions" uses the median over all markets.
- Price change = yearly median index vs the year before, so the year slider starts at 2016.
- The rainy-seasons view pairs the Jun–Sep season of year Y with the price change from Y to Y + 1, so the selected year Y + 1 highlights season Y.
- Rainfall is a % of the region's usual (long-term average) June–September rainfall.
- Prices are not adjusted for inflation. Cadre Harmonisé June–August numbers are projections.
