// Sahel food prices dashboard: five linked D3 views.
// Shared state (food, year, region) lives in one d3.dispatch model, like the
// SelectionModel in the "D3 Transitions and Selections" tutorial. Every view
// listens with its own name ("change.map", "change.timeline", ...) and redraws.

const FOOD_LABELS = {
  millet: "Millet", sorghum: "Sorghum", maize: "Maize", cowpeas: "Cowpeas",
  rice_local: "Local rice", rice_imported: "Imported rice"
};
const INK = "#1c1c1a", INK2 = "#5e5d58", GRID = "#e3e2dc", ACCENT = "#1f3a5f", NODATA = "#d9d8d2";
const CONFLICT = "#c8553d", WORLD = "#8a8984";

// diverging red/blue for price change, centred on 0 %
const changeColor = d3.scaleDiverging([-40, 0, 100], (t) => d3.interpolateRdBu(1 - t)).clamp(true);
const isDarkFill = (c) => d3.hsl(c).l < 0.5;
const fmtChange = (v) => (v == null ? "no data" : `${v > 0 ? "+" : ""}${Math.round(v)}%`);
const fmtPeople = (v) => (v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : `${Math.round(v / 1e3)}k`);
const fmtInt = d3.format(",");

// ---------------------------------------------------------------- state
function DashboardState(initial) {
  const dispatch = d3.dispatch("change");
  const state = { food: "millet", year: 2022, region: null, ...initial };
  const api = {
    get: () => ({ ...state }),
    on(type, listener) { dispatch.on(type, listener); return api; },
    set(patch) {
      const changed = Object.keys(patch).filter((k) => state[k] !== patch[k]);
      if (!changed.length) return api;
      Object.assign(state, patch);
      dispatch.call("change", api, { ...state }, changed);
      return api;
    },
    // clicking the selected region again clears the selection
    toggleRegion(code) { return api.set({ region: state.region === code ? null : code }); }
  };
  return api;
}

// ---------------------------------------------------------------- helpers
function makeTooltip(root) {
  const tip = d3.select(root).append("div")
    .style("position", "absolute").style("pointer-events", "none").style("display", "none")
    .style("background", "white").style("border", `1px solid ${GRID}`).style("border-radius", "6px")
    .style("padding", "8px 10px").style("font-size", "12px").style("line-height", "1.45")
    .style("box-shadow", "0 2px 8px rgba(0,0,0,0.08)").style("z-index", 10).style("max-width", "240px");
  return {
    show(event, html) {
      const [x, y] = d3.pointer(event, root);
      const w = root.clientWidth;
      tip.html(html).style("display", "block")
        .style("left", `${Math.min(x + 14, w - 250)}px`).style("top", `${y + 14}px`);
    },
    hide() { tip.style("display", "none"); }
  };
}

function regionName(data, code) {
  if (!code) return "all five countries";
  const r = data.meta.regions[code];
  return `${r.name}, ${r.country}`;
}

// text width in the browser's own font, for laying out legends before they are on the page
const measureCtx = document.createElement("canvas").getContext("2d");
const textWidth = (str, size = 10.5) => { measureCtx.font = `${size}px sans-serif`; return measureCtx.measureText(str).width + 2; };
// legend items side by side, each line centred in `width`. Items that don't fit wrap onto
// extra lines ABOVE `y` (15 px each). Returns the number of lines.
function centreRow(row, parts, width, y, gap = 22) {
  const lines = [[]];
  let lineW = 0;
  for (const part of parts) {
    const need = (lines.at(-1).length ? gap : 0) + part[1];
    if (lines.at(-1).length && lineW + need > width) { lines.push([]); lineW = 0; }
    lineW += (lines.at(-1).length ? gap : 0) + part[1];
    lines.at(-1).push(part);
  }
  lines.forEach((line, k) => {
    const total = d3.sum(line, (p) => p[1]) + gap * (line.length - 1);
    let x = Math.max(0, (width - total) / 2);
    const dy = -(lines.length - 1 - k) * 15;
    for (const [g, w] of line) { g.attr("transform", `translate(${x},${dy})`); x += w + gap; }
  });
  row.attr("transform", `translate(0,${y})`);
  return lines.length;
}
const rowLines = (widths, width, gap = 22) => {
  let lines = 1, lineW = 0;
  widths.forEach((w, i) => { const need = (lineW ? gap : 0) + w; if (lineW && lineW + need > width) { lines++; lineW = w; } else lineW += need; });
  return lines;
};

// subtitles are written as normal page text above each chart (they wrap on narrow screens).
// captionWriter(caption)(i).text("...") sets line i; the lines are joined into one paragraph.
function captionWriter(caption) {
  const lines = [];
  const render = () => { if (caption) caption.text(lines.filter(Boolean).join(" ")); };
  return (i) => ({ text(str) { lines[i] = str; render(); return this; } });
}

// colour legend used by plots 1, 3 and 4: a bold title, the colour bar, numbers under it and
// words under the numbers. ticks and words are [position 0–1, label]. Returns the title text.
const PRICE_LEGEND_H = 56;
function colourLegend(svg, { cx, y, lw, color, ticks, words, mark = null, aria }) {
  const g = svg.append("g").attr("transform", `translate(${cx - lw / 2},${y})`).attr("font-size", 10.5)
    .attr("role", "img").attr("aria-label", aria);
  const gid = `lg-grad-${Math.random().toString(36).slice(2, 8)}`;
  g.append("defs").append("linearGradient").attr("id", gid).selectAll("stop").data(d3.range(0, 1.0001, 0.1)).join("stop")
    .attr("offset", (t) => `${t * 100}%`).attr("stop-color", color);
  const title = g.append("text").attr("x", lw / 2).attr("y", 10).attr("text-anchor", "middle").attr("fill", INK).attr("font-weight", "bold");
  g.append("rect").attr("y", 15).attr("width", lw).attr("height", 9).attr("fill", `url(#${gid})`);
  if (mark != null) g.append("line").attr("x1", mark * lw).attr("x2", mark * lw).attr("y1", 13).attr("y2", 27).attr("stroke", INK).attr("stroke-width", 1.2);
  ticks.forEach(([t, label]) => g.append("text").attr("x", t * lw).attr("y", 37).attr("text-anchor", t === 0 ? "start" : t === 1 ? "end" : "middle").attr("fill", INK2).text(label));
  words.forEach(([t, label]) => g.append("text").attr("x", t * lw).attr("y", 51).attr("text-anchor", "middle").attr("fill", INK).text(label));
  return title;
}

// price change vs last year (plots 1 and 4). The scale runs from −40% to +100% because prices
// rose far more often (and by more) than they fell.
function priceChangeLegend(svg, cx, y, lw = 230) {
  const at = (v) => (v + 40) / 140;
  return colourLegend(svg, {
    cx, y, lw, color: (t) => changeColor(-40 + t * 140), mark: at(0),
    ticks: [[0, "−40%"], [at(0), "0"], [at(50), "+50%"], [1, "+100%"]],
    words: [[at(-20), "price fell"], [at(50), "price rose"]],
    aria: "Colour legend: price change vs the year before, from minus 40 to plus 100 percent"
  });
}
const priceLegendTitle = (s) => `change in ${FOOD_LABELS[s.food].toLowerCase()} price, ${s.year - 1} → ${s.year}`;

// the same "no price data" key everywhere: an 11×11 grey square and the same words
function noDataKey(g, x, y, fontSize = 10.5) {
  g.append("rect").attr("x", x).attr("y", y - 10).attr("width", 11).attr("height", 11).attr("fill", NODATA);
  g.append("text").attr("x", x + 16).attr("y", y).attr("font-size", fontSize).attr("fill", INK2).text("no price data");
}

function hatchPattern(svg, id) {
  svg.append("defs").append("pattern")
    .attr("id", id).attr("width", 6).attr("height", 6)
    .attr("patternUnits", "userSpaceOnUse").attr("patternTransform", "rotate(45)")
    .append("line").attr("y2", 6).attr("stroke", INK).attr("stroke-opacity", 0.5).attr("stroke-width", 1);
}

function baseSvg(width, height, label) {
  return d3.create("svg")
    .attr("width", width).attr("height", height).attr("viewBox", [0, 0, width, height])
    .attr("role", "img").attr("aria-label", label)
    .attr("style", "max-width: 100%; height: auto; font: 11px sans-serif; user-select: none; display: block;");
}

// ---------------------------------------------------------------- 1. map
function makeMap(data, state, tip, { width = 640, caption = null } = {}) {
  const top = 4;
  const mapBottom = top + Math.round(width * 0.44);
  const height = mapBottom + 8 + PRICE_LEGEND_H + 6;
  const svg = baseSvg(width, height, "Map of regions coloured by price change");
  const cap = captionWriter(caption);
  const subtitle = cap(0), subtitle2 = cap(1);
  const projection = d3.geoMercator().fitExtent([[4, top + 4], [width - 4, mapBottom]], data.regions);
  const path = d3.geoPath(projection);
  const markets = data.markets.map((m) => ({ ...m, xy: projection([m.lon, m.lat]) }));

  const regions = svg.append("g").selectAll("path")
    .data(data.regions.features, (d) => d.properties.code)
    .join("path")
    .attr("d", path)
    .attr("stroke", "white").attr("stroke-width", 0.7)
    .style("cursor", "pointer")
    .on("click", (event, d) => state.toggleRegion(d.properties.code))
    .on("mousemove", (event, d) => {
      const s = state.get(), code = d.properties.code;
      const ch = data.change[code]?.[s.food]?.[s.year];
      const crisis = data.crisis[code]?.[s.year];
      const n = data.markets.filter((m) => m.region === code && m.foods.includes(s.food)).length;
      tip.show(event, `<b>${d.properties.name}, ${d.properties.country}</b><br>
        ${FOOD_LABELS[s.food]} ${s.year - 1}→${s.year}: <b>${fmtChange(ch)}</b><br>
        ${n} market${n === 1 ? "" : "s"} report ${FOOD_LABELS[s.food].toLowerCase()}<br>
        ${crisis ? `${fmtPeople(crisis.people)} people in crisis (Jun–Aug)<br>` : ""}
        ${fmtInt(data.deaths[code]?.[s.year] ?? 0)} conflict deaths in ${s.year}`);
    })
    .on("mouseout", () => tip.hide());

  // country borders and names on top of the regions
  svg.append("g").attr("pointer-events", "none").selectAll("path").data(data.countries.features).join("path")
    .attr("d", path).attr("fill", "none").attr("stroke", INK).attr("stroke-width", 1.2).attr("stroke-linejoin", "round");
  const dots = svg.append("g").attr("pointer-events", "none");
  const selected = svg.append("path").attr("fill", "none").attr("stroke", INK).attr("stroke-width", 2.2).attr("pointer-events", "none");
  const names = svg.append("g").attr("pointer-events", "none").selectAll("text").data(data.countries.features).join("text")
    .attr("text-anchor", (d) => (d.properties.name === "Senegal" ? "start" : "middle"))
    .attr("x", (d) => (d.properties.name === "Senegal" ? path.bounds(d)[0][0] : path.centroid(d)[0]))
    .attr("y", (d) => (d.properties.name === "Senegal" ? path.bounds(d)[0][1] - 5 : path.centroid(d)[1]))
    .attr("font-size", 11).attr("font-weight", "bold").attr("letter-spacing", 1).attr("fill", INK)
    .attr("stroke", "white").attr("stroke-width", 3).attr("stroke-opacity", 0.8).attr("paint-order", "stroke")
    .text((d) => d.properties.name.toUpperCase());

  // colour legend, then the key
  const mapLegendW = Math.min(230, width - 190);
  const mapLegendTitle = priceChangeLegend(svg, mapLegendW / 2, 0, mapLegendW);
  const mapLegend = d3.select(mapLegendTitle.node().parentNode);
  const key = svg.append("g").attr("font-size", 10.5).attr("fill", INK2);
  const kDots = key.append("g");
  kDots.append("circle").attr("cx", 4).attr("cy", -4).attr("r", 2.5).attr("fill", INK).attr("fill-opacity", 0.5);
  const keyDots = kDots.append("text").attr("x", 11);
  const kGrey = key.append("g");
  noDataKey(kGrey, 0, 0);
  const kSel = key.append("g");
  kSel.append("rect").attr("y", -10).attr("width", 11).attr("height", 11).attr("fill", "white").attr("stroke", INK).attr("stroke-width", 2);
  kSel.append("text").attr("x", 16).text("selected region");

  function update(s) {
    const food = FOOD_LABELS[s.food].toLowerCase();
    subtitle.text(`Compared with last year: change in the ${food} price in each region, ${s.year - 1} → ${s.year}.`);
    subtitle2.text("Red = more expensive, blue = cheaper (legend below). Thick lines = country borders.");
    mapLegendTitle.text(priceLegendTitle(s));
    keyDots.text(`market that reports ${food}`);
    // colour bar on the left, keys stacked on the right, the pair centred (same layout as plot 4)
    const keysW = Math.max(11 + textWidth(keyDots.text()), 16 + textWidth("no price data"), 16 + textWidth("selected region"));
    const x0 = Math.max(0, (width - (mapLegendW + 18 + keysW)) / 2);
    mapLegend.attr("transform", `translate(${x0},${mapBottom + 8})`);
    key.attr("transform", `translate(${x0 + mapLegendW + 18},${mapBottom + 8 + 4})`);
    kDots.attr("transform", "translate(0,9)");
    kGrey.attr("transform", "translate(0,27)");
    kSel.attr("transform", "translate(0,45)");
    regions.transition("color").duration(500)
      .attr("fill", (d) => {
        const v = data.change[d.properties.code]?.[s.food]?.[s.year];
        return v == null ? NODATA : changeColor(v);
      });
    dots.selectAll("circle")
      .data(markets.filter((m) => m.foods.includes(s.food)), (m) => m.id)
      .join("circle")
      .attr("cx", (m) => m.xy[0]).attr("cy", (m) => m.xy[1]).attr("r", 1.8)
      .attr("fill", INK).attr("fill-opacity", 0.45);
    const feat = data.regions.features.find((f) => f.properties.code === s.region);
    selected.attr("d", feat ? path(feat) : null);
  }
  state.on("change.map", update);
  update(state.get());
  return svg.node();
}

// ---------------------------------------------------------------- 2. timeline
function makeTimeline(data, state, tip, { width = 560, height: targetHeight = null, caption = null } = {}) {
  const height = Math.max(338, targetHeight ?? 338);
  const margin = { top: 24, right: 86, bottom: 24, left: 54 };
  const strip = { top: height - 92, bottom: height - 52 };
  const months = data.meta.months.map((m) => new Date(`${m}-15`));
  const svg = baseSvg(width, height, "Price over time with conflict events");
  const x = d3.scaleTime([new Date("2015-01-01"), new Date("2024-12-31")], [margin.left, width - margin.right]);
  const y = d3.scaleLinear().range([strip.top - 30, margin.top]);
  const yc = d3.scaleLinear().range([strip.bottom, strip.top]);
  const cap = captionWriter(caption);
  const subtitle = cap(0);
  cap(1).text("100 = the 2019 average price · 200 = twice as expensive.");
  svg.append("text").attr("transform", `translate(12,${(margin.top + strip.top - 30) / 2}) rotate(-90)`)
    .attr("text-anchor", "middle").attr("fill", INK).attr("font-size", 11).text("Price (2019 average = 100)");

  // lean season (Jun–Sep) every year
  svg.append("g").selectAll("rect").data(data.meta.years).join("rect")
    .attr("x", (yr) => x(new Date(`${yr}-06-01`))).attr("width", (yr) => x(new Date(`${yr}-10-01`)) - x(new Date(`${yr}-06-01`)))
    .attr("y", margin.top).attr("height", strip.top - 30 - margin.top).attr("fill", "#f1efe8");
  const yearBand = svg.append("rect").attr("y", margin.top - 4).attr("height", strip.bottom - margin.top + 4)
    .attr("fill", ACCENT).attr("fill-opacity", 0.08).attr("stroke", ACCENT);
  const yAxis = svg.append("g").attr("transform", `translate(${margin.left},0)`);
  const base = svg.append("line").attr("x1", margin.left).attr("x2", width - margin.right).attr("stroke", "#b9b8b2");
  const worldLine = svg.append("path").attr("fill", "none").attr("stroke", WORLD).attr("stroke-width", 1.4).attr("stroke-dasharray", "4 3");
  const priceLine = svg.append("path").attr("fill", "none").attr("stroke", ACCENT).attr("stroke-width", 2);
  const labelPrice = svg.append("text").attr("font-size", 11).attr("font-weight", "bold").attr("fill", ACCENT);
  const labelWorld = svg.append("text").attr("font-size", 11).attr("fill", WORLD).text("World cereals");
  const stripTitle = svg.append("text").attr("x", margin.left).attr("y", strip.top - 8).attr("fill", INK2);
  const bars = svg.append("g");
  svg.append("line").attr("x1", margin.left).attr("x2", width - margin.right).attr("y1", strip.bottom).attr("y2", strip.bottom).attr("stroke", "#b9b8b2");
  svg.append("g").attr("transform", `translate(0,${strip.bottom})`)
    .call(d3.axisBottom(x).ticks(d3.timeYear.every(1)).tickFormat(d3.timeFormat("%Y")).tickSizeOuter(0))
    .call((a) => a.select(".domain").remove())
    .call((a) => a.selectAll("text").attr("fill", INK2).attr("text-anchor", "start").attr("dx", 2));
  // legend row
  const legendRow = svg.append("g").attr("font-size", 10.5).attr("fill", INK2);
  const lgPrice = legendRow.append("g");
  lgPrice.append("line").attr("x1", 0).attr("x2", 18).attr("y1", -4).attr("y2", -4).attr("stroke", ACCENT).attr("stroke-width", 2);
  const lgPriceText = lgPrice.append("text").attr("x", 22);
  const lgWorld = legendRow.append("g");
  lgWorld.append("line").attr("x1", 0).attr("x2", 18).attr("y1", -4).attr("y2", -4).attr("stroke", WORLD).attr("stroke-width", 1.4).attr("stroke-dasharray", "4 3");
  lgWorld.append("text").attr("x", 22).text("world cereal prices");
  const lgLean = legendRow.append("g");
  lgLean.append("rect").attr("y", -10).attr("width", 12).attr("height", 11).attr("fill", "#f1efe8").attr("stroke", "#d3d1c7");
  lgLean.append("text").attr("x", 16).text("lean season (Jun–Sep)");
  const lgConf = legendRow.append("g");
  lgConf.append("rect").attr("x", 2).attr("y", -10).attr("width", 3).attr("height", 11).attr("fill", CONFLICT);
  lgConf.append("rect").attr("x", 7).attr("y", -6).attr("width", 3).attr("height", 7).attr("fill", CONFLICT);
  lgConf.append("text").attr("x", 14).text("conflict events");
  const hoverLine = svg.append("line").attr("y1", margin.top).attr("y2", strip.bottom).attr("stroke", INK).attr("stroke-width", 0.8).style("display", "none");
  const hoverDot = svg.append("circle").attr("r", 3.5).attr("fill", ACCENT).attr("stroke", "white").attr("stroke-width", 1.5).style("display", "none");

  const line = d3.line().defined((d) => d[1] != null).x((d) => x(d[0])).y((d) => y(d[1]));
  let series = [], conflict = [];

  // invisible overlay catches hover and click: click a month to choose its year
  svg.append("rect").attr("x", margin.left).attr("y", margin.top).attr("width", width - margin.left - margin.right)
    .attr("height", strip.bottom - margin.top).attr("fill", "transparent").style("cursor", "pointer")
    .on("mousemove", (event) => {
      const i = Math.max(0, Math.min(months.length - 1, d3.bisectCenter(months, x.invert(d3.pointer(event)[0]))));
      const s = state.get(), v = series[i], w = data.fao[i];
      hoverLine.style("display", null).attr("x1", x(months[i])).attr("x2", x(months[i]));
      hoverDot.style("display", v == null ? "none" : null).attr("cx", x(months[i])).attr("cy", v == null ? 0 : y(v));
      tip.show(event, `<b>${d3.timeFormat("%B %Y")(months[i])}</b><br>
        ${FOOD_LABELS[s.food]}: <b>${v == null ? "no price" : `${Math.round(v)}`}</b>${v == null ? "" : ` (${(v / 100).toFixed(1)}× the 2019 price)`}<br>
        World cereals: ${Math.round(w)} (${(w / 100).toFixed(1)}×)<br>
        Conflict events this month: ${conflict[i]}<br><span style="color:${INK2}">Click to show ${months[i].getFullYear()}</span>`);
    })
    .on("mouseout", () => { hoverLine.style("display", "none"); hoverDot.style("display", "none"); tip.hide(); })
    .on("click", (event) => {
      const yr = x.invert(d3.pointer(event)[0]).getFullYear();
      if (yr >= 2016 && yr <= 2024) state.set({ year: yr });
    });

  function update(s) {
    const key = s.region ?? "ALL";
    series = data.index[key]?.[s.food] ?? months.map(() => null);
    conflict = data.conflict[key];
    const pts = months.map((m, i) => [m, series[i]]);
    const values = series.filter((v) => v != null).concat(data.fao);
    y.domain([Math.min(50, d3.min(values) ?? 50), Math.max(200, d3.max(values) ?? 200)]).nice();
    yc.domain([0, Math.max(1, d3.max(conflict))]);
    const t = svg.transition().duration(500);
    yAxis.call(d3.axisLeft(y).ticks(5).tickSize(-(width - margin.left - margin.right)))
      .call((a) => a.select(".domain").remove())
      .call((a) => a.selectAll(".tick line").attr("stroke", GRID))
      .call((a) => a.selectAll("text").attr("fill", INK2));
    base.transition(t).attr("y1", y(100)).attr("y2", y(100));
    priceLine.transition(t).attr("d", line(pts));
    worldLine.transition(t).attr("d", line(months.map((m, i) => [m, data.fao[i]])));
    const last = [...pts].reverse().find((p) => p[1] != null);
    labelPrice.text(FOOD_LABELS[s.food]).transition(t).attr("x", width - margin.right + 4).attr("y", last ? y(last[1]) + 4 : -99);
    labelWorld.transition(t).attr("x", width - margin.right + 4).attr("y", y(data.fao[data.fao.length - 1]) + 4);
    yearBand.transition(t).attr("x", x(new Date(`${s.year}-01-01`))).attr("width", x(new Date(`${s.year + 1}-01-01`)) - x(new Date(`${s.year}-01-01`)));
    stripTitle.text(`Conflict events per month in ${s.region ? data.meta.regions[s.region].name : "all regions"} (tallest bar = ${d3.max(conflict)})`);
    const place = s.region ? data.meta.regions[s.region].name : "all regions";
    subtitle.text(`Compared with 2019: ${FOOD_LABELS[s.food].toLowerCase()} price in ${place}, month by month, and world cereal prices.`);
    lgPriceText.text(`${FOOD_LABELS[s.food].toLowerCase()} in ${place}`);
    centreRow(legendRow, [lgPrice, lgWorld, lgLean, lgConf]
      .map((g) => [g, 22 + textWidth(g.select("text").text())]), width, height - 4, 24);
    const bw = Math.max(1, (x(months[1]) - x(months[0])) * 0.8);
    bars.selectAll("rect").data(conflict).join("rect")
      .attr("x", (d, i) => x(months[i]) - bw / 2).attr("width", bw).attr("fill", CONFLICT)
      .transition(t).attr("y", (d) => yc(d)).attr("height", (d) => strip.bottom - yc(d));
  }
  state.on("change.timeline", update);
  update(state.get());
  return svg.node();
}

// ---------------------------------------------------------------- 3. seasonal heatmap
// When in the year is each food cheap or expensive? Each cell compares the price in
// that month with the average price of the same year (median of 2015–2024).
function makeHeatmap(data, state, tip, { width = 420, height: targetHeight = null, caption = null } = {}) {
  const margin = { top: 40, right: 6, bottom: 74, left: 86 };
  const foods = data.meta.foods;
  const cell = Math.floor((width - margin.left - margin.right) / 12);
  const rowH = targetHeight ? Math.max(24, Math.min(56, Math.floor((targetHeight - margin.top - margin.bottom) / foods.length))) : 26;
  const gridBottom = margin.top + foods.length * rowH;
  const height = gridBottom + margin.bottom;
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const svg = baseSvg(width, height, "When in the year each food is cheaper or more expensive than average");
  // its own purple–orange colours: a different measure and a much smaller scale than the red–blue map
  const color = d3.scaleDiverging([88, 100, 112], d3.interpolatePuOr).clamp(true);
  const pct = (v) => (v == null ? "" : Math.round(v - 100) === 0 ? "0" : `${v > 100 ? "+" : "−"}${Math.abs(Math.round(v - 100))}%`);

  const cap = captionWriter(caption);
  const subtitle = cap(0), subtitle2 = cap(1);

  // lean season bracket above the months
  const lx0 = margin.left + 5 * cell - 1, lx1 = margin.left + 9 * cell - 1;
  svg.append("path").attr("d", `M${lx0},${margin.top - 14}V${margin.top - 18}H${lx1}V${margin.top - 14}`).attr("fill", "none").attr("stroke", INK);
  svg.append("text").attr("x", (lx0 + lx1) / 2).attr("y", margin.top - 22).attr("text-anchor", "middle").attr("font-size", 10).attr("fill", INK)
    .text("lean season, before the harvest");
  svg.append("rect").attr("x", lx0).attr("y", margin.top - 2).attr("width", lx1 - lx0)
    .attr("height", foods.length * rowH + 2).attr("fill", "none").attr("stroke", INK).attr("stroke-dasharray", "3 2");
  svg.append("g").selectAll("text").data(monthNames).join("text")
    .attr("x", (d, i) => margin.left + i * cell + cell / 2 - 1).attr("y", margin.top - 5)
    .attr("text-anchor", "middle").attr("font-size", cell < 26 ? 9 : 10).attr("fill", INK2).text((d) => (cell < 22 ? d[0] : d));

  const rows = svg.append("g").selectAll("g").data(foods).join("g")
    .attr("transform", (f, i) => `translate(0,${margin.top + i * rowH})`)
    .style("cursor", "pointer")
    .on("click", (event, f) => state.set({ food: f }));
  const labels = rows.append("text").attr("x", margin.left - 6).attr("y", rowH / 2 + 3).attr("text-anchor", "end").text((f) => FOOD_LABELS[f]);
  const rowOutline = rows.append("rect").attr("x", margin.left - 1).attr("y", -1).attr("width", 12 * cell).attr("height", rowH)
    .attr("fill", "none").attr("stroke-width", 1.5);

  // legend: same style as plots 1 and 4, with "no price data" to its right, centred under the grid
  const lw = Math.min(180, 12 * cell - 120);
  const pairW = lw + 18 + 16 + textWidth("no price data");
  const lx = margin.left + Math.max(0, (12 * cell - pairW) / 2), ly = gridBottom + 14;
  colourLegend(svg, {
    cx: lx + lw / 2, y: ly, lw, color: (t) => color(88 + t * 24), mark: 0.5,
    ticks: [[0, "−12%"], [0.5, "0"], [1, "+12%"]],
    words: [[0.22, "cheaper"], [0.78, "more expensive"]],
    aria: "Colour legend: price compared with the year's average, from 12 percent cheaper to 12 percent more expensive"
  }).text("price vs the year's average");
  noDataKey(svg, lx + lw + 18, ly + 24);

  function update(s) {
    const key = s.region ?? "ALL";
    const pattern = data.seasonal[key] ?? {};
    subtitle.text("Compared with the year's average: how prices rise and fall in a typical year");
    subtitle2.text(`(${s.region ? data.meta.regions[s.region].name : "all regions"}, 2015–2024). Compare it with the rise in plot 2.`);
    rows.selectAll("g.cell")
      .data((f) => d3.range(12).map((m) => ({ food: f, month: m, value: pattern[f]?.[m] ?? null })))
      .join((enter) => {
        const g = enter.append("g").attr("class", "cell");
        g.append("rect").attr("width", cell - 2).attr("height", rowH - 2).attr("rx", 2);
        g.append("text").attr("x", cell / 2 - 1).attr("y", rowH / 2 + 3).attr("text-anchor", "middle").attr("font-size", cell < 28 ? 9 : 10);
        return g;
      })
      .attr("transform", (d) => `translate(${margin.left + d.month * cell},0)`)
      .on("mousemove", (event, d) => tip.show(event, `<b>${FOOD_LABELS[d.food]} in ${d3.timeFormat("%B")(new Date(2020, d.month, 1))}</b><br>
          ${d.value == null ? "no prices" : Math.abs(d.value - 100) < 0.5 ? "about the same as the year's average"
            : `${Math.abs(Math.round(d.value - 100))}% ${d.value > 100 ? "more expensive" : "cheaper"} than the year's average`}<br>
          ${regionName(data, s.region)}, typical year 2015–2024`))
      .on("mouseout", () => tip.hide())
      .call((g) => g.select("rect").transition().duration(400).attr("fill", (d) => (d.value == null ? NODATA : color(d.value))))
      .call((g) => g.select("text").text((d) => pct(d.value))
        .attr("fill", (d) => (d.value != null && isDarkFill(color(d.value)) ? "white" : INK)));
    labels.attr("font-weight", (f) => (f === s.food ? "bold" : null)).attr("fill", (f) => (f === s.food ? INK : INK2));
    rowOutline.attr("stroke", (f) => (f === s.food ? INK : "none"));
  }
  state.on("change.heatmap", update);
  update(state.get());
  return svg.node();
}

// ---------------------------------------------------------------- 4. treemap
// Treemap sizes, shared with makeDashboard so the bottom row lines up. The legend area is
// tall enough for the 100,000-people key square in the year with the fewest people in crisis
// (the treemap always fills the same space, so that year has the biggest square).
const TM_KEY_GAP = 18;          // between the colour bar and the keys column
const tmLegendWidth = (width) => Math.min(190, width - 20);
// keys column: stripes, no price data, then the size-key square (sq px) with its label
const tmKeysWidth = (sq) => Math.max(16 + textWidth("100+ conflict deaths in 2022"), 16 + textWidth("no price data"), sq + 6 + textWidth("= 100,000 people in crisis"));
const tmKeysHeight = (sq) => 36 + Math.max(sq, 12);
// height of the legend area under the treemap. wide = colour bar and keys side by side
const tmLegendBlock = (wide, sq) => 12 + (wide ? Math.max(PRICE_LEGEND_H, tmKeysHeight(sq)) : PRICE_LEGEND_H + 12 + tmKeysHeight(sq)) + 6;

function treemapLayout(data, width) {
  const top = 6, mapH = Math.round(width * 0.6);
  const totals = data.meta.years.slice(1).map((yr) => d3.sum(Object.values(data.crisis), (c) => c[yr]?.people ?? 0)).filter((t) => t > 0);
  const biggestSide = Math.sqrt(100000 * (width * mapH * 0.95) / d3.min(totals));
  const wide = tmLegendWidth(width) + TM_KEY_GAP + tmKeysWidth(biggestSide) <= width - 8;
  const legendH = tmLegendBlock(wide, biggestSide);
  return { top, mapH, legendH, wide, height: top + mapH + legendH };
}

function makeTreemap(data, state, tip, { width = 460, caption = null } = {}) {
  const { top, mapH, legendH, wide, height } = treemapLayout(data, width);
  const svg = baseSvg(width, height, "Treemap: people in crisis by region, coloured by price change");
  hatchPattern(svg, "tm-hatch");
  const cap = captionWriter(caption);
  const subtitle = cap(0), subtitle2 = cap(1), subtitle3 = cap(2);
  const chart = svg.append("g").attr("transform", `translate(0,${top})`);
  const countriesG = chart.append("g"), leavesG = chart.append("g");
  const empty = chart.append("text").attr("x", width / 2).attr("y", mapH / 2).attr("text-anchor", "middle").attr("fill", INK2);

  // legend: stripes, grey, size key (the colour legend is shared, in the controls bar)
  // legends: the colour bar, and next to it (or under it, in a narrow panel) a column of keys
  const legendW = tmLegendWidth(width);
  const tmLegendTitle = priceChangeLegend(svg, legendW / 2, 0, legendW);
  const tmLegend = d3.select(tmLegendTitle.node().parentNode);
  const keys = svg.append("g");
  keys.append("rect").attr("y", -1).attr("width", 11).attr("height", 11).attr("fill", "#eee");
  keys.append("rect").attr("y", -1).attr("width", 11).attr("height", 11).attr("fill", "url(#tm-hatch)");
  const hatchText = keys.append("text").attr("x", 16).attr("y", 9).attr("font-size", 10.5).attr("fill", INK2);
  noDataKey(keys, 0, 27);
  const sizeKey = keys.append("rect").attr("fill", "none").attr("stroke", INK).attr("stroke-width", 1);
  const sizeText = keys.append("text").attr("font-size", 10.5).attr("fill", INK2);

  function update(s, changed = ["year", "food", "region"]) {
    const rows = Object.entries(data.crisis)
      .filter(([code, byYear]) => byYear[s.year])
      .map(([code, byYear]) => ({
        code, region: data.meta.regions[code].name, country: data.meta.regions[code].country,
        people: byYear[s.year].people, share: byYear[s.year].share,
        change: data.change[code]?.[s.food]?.[s.year] ?? null, deaths: data.deaths[code]?.[s.year] ?? 0
      }))
      .filter((d) => d.people > 0);
    empty.text(rows.length ? "" : `No Cadre Harmonisé projection for ${s.year}`);
    const root = d3.hierarchy(d3.group(rows, (d) => d.country)).sum((d) => d.people).sort((a, b) => b.value - a.value);
    // the legends sit at the bottom; the treemap gets all the height above them. The size key's
    // square depends on the treemap's area, so work the height out twice to settle it.
    const total = d3.sum(rows, (d) => d.people) || 1;
    let mapHNow = mapH;
    for (let k = 0; k < 2; k++) mapHNow = height - top - tmLegendBlock(wide, Math.sqrt(100000 * (width * mapHNow * 0.95) / total));
    d3.treemap().size([width, mapHNow]).paddingOuter(2).paddingTop((d) => (d.depth === 1 ? 16 : 2)).paddingInner(1).round(true)(root); // room for country names, not above the whole treemap
    const ly = top + mapHNow + 12;
    const food = FOOD_LABELS[s.food].toLowerCase();
    subtitle.text(`Each box is a region: bigger box = more people in crisis (June–August ${s.year}).`);
    subtitle2.text("In crisis = not enough food (Cadre Harmonisé phase 3–5).");
    subtitle3.text(`Colour = ${food} price compared with last year (legend below).`);
    tmLegendTitle.text(priceLegendTitle(s));
    hatchText.text(`100+ conflict deaths in ${s.year}`);
    // size key: a square with the area of 100,000 people
    const leavesNow = root.leaves();
    const areaPerPerson = leavesNow.length ? d3.sum(leavesNow, (d) => (d.x1 - d.x0) * (d.y1 - d.y0)) / d3.sum(leavesNow, (d) => d.data.people) : 0;
    // always 100,000 people, so years can be compared: more people in crisis = smaller square
    const keyPeople = 100000;
    const side = Math.sqrt(keyPeople * areaPerPerson);
    sizeKey.style("display", leavesNow.length ? null : "none").attr("x", 0).attr("y", 36).attr("width", side).attr("height", side);
    sizeText.style("display", leavesNow.length ? null : "none").attr("x", side + 6).attr("y", 36 + Math.max(side, 12) / 2 + 4)
      .text(`= ${fmtInt(keyPeople)} people in crisis`);
    const keysW = tmKeysWidth(side);
    const legendMove = svg.transition("legend").duration(changed.includes("year") ? 700 : 0);
    if (wide) {
      const x0 = Math.max(0, (width - (legendW + TM_KEY_GAP + keysW)) / 2);
      tmLegend.transition(legendMove).attr("transform", `translate(${x0},${ly})`);
      keys.transition(legendMove).attr("transform", `translate(${x0 + legendW + TM_KEY_GAP},${ly + 4})`);
    } else {
      tmLegend.transition(legendMove).attr("transform", `translate(${(width - legendW) / 2},${ly})`);
      keys.transition(legendMove).attr("transform", `translate(${Math.max(0, (width - keysW) / 2)},${ly + PRICE_LEGEND_H + 12})`);
    }
    const t = svg.transition().duration(changed.includes("year") ? 700 : 0);

    const countries = countriesG.selectAll("g").data(root.children ?? [], (d) => d.data[0])
      .join((enter) => {
        const g = enter.append("g");
        g.append("rect").attr("fill", "none").attr("stroke", INK).attr("stroke-width", 1.2);
        g.append("text").attr("font-weight", "bold").attr("font-size", 11);
        return g;
      });
    countries.select("rect").transition(t).attr("x", (d) => d.x0).attr("y", (d) => d.y0).attr("width", (d) => d.x1 - d.x0).attr("height", (d) => d.y1 - d.y0);
    countries.select("text").text((d) => {
      const w = d.x1 - d.x0, full = `${d.data[0]} ${fmtPeople(d.value)}`;
      const short = d.data[0].split(" ")[0]; // "Burkina Faso" -> "Burkina"
      return full.length * 7 < w ? full : d.data[0].length * 7 < w ? d.data[0] : short.length * 7 < w ? short : "";
    }).transition(t).attr("x", (d) => d.x0 + 4).attr("y", (d) => d.y0 + 12);

    const leaves = leavesG.selectAll("g.leaf").data(root.leaves(), (d) => d.data.code)
      .join((enter) => {
        const g = enter.append("g").attr("class", "leaf").style("cursor", "pointer")
          .attr("transform", (d) => `translate(${d.x0},${d.y0})`);
        g.append("rect").attr("class", "fill");
        g.append("rect").attr("class", "hatch").attr("fill", "url(#tm-hatch)").attr("pointer-events", "none");
        g.append("clipPath").attr("id", (d) => `tm-clip-${d.data.code}`).append("rect");
        const label = g.append("g").attr("clip-path", (d) => `url(#tm-clip-${d.data.code})`).attr("pointer-events", "none");
        label.append("text").attr("class", "name").attr("x", 3).attr("y", 12).attr("font-weight", "bold").attr("font-size", 10);
        label.append("text").attr("class", "value").attr("x", 3).attr("y", 23).attr("font-size", 10);
        label.append("text").attr("class", "value2").attr("x", 3).attr("y", 34).attr("font-size", 10);
        return g;
      })
      .on("click", (event, d) => state.toggleRegion(d.data.code))
      .on("mousemove", (event, d) => tip.show(event, `<b>${d.data.region}, ${d.data.country}</b><br>
        ${fmtInt(d.data.people)} people in crisis (${d.data.share}%), Jun–Aug ${s.year}<br>
        ${FOOD_LABELS[s.food]} ${s.year - 1}→${s.year}: <b>${fmtChange(d.data.change)}</b><br>
        ${fmtInt(d.data.deaths)} conflict deaths in ${s.year}`))
      .on("mouseout", () => tip.hide());
    const w = (d) => Math.max(0, d.x1 - d.x0), h = (d) => Math.max(0, d.y1 - d.y0);
    const fill = (d) => (d.data.change == null ? NODATA : changeColor(d.data.change));
    leaves.transition(t).attr("transform", (d) => `translate(${d.x0},${d.y0})`);
    leaves.select("rect.fill").transition(t).attr("width", w).attr("height", h).attr("fill", fill);
    leaves.select("rect.hatch").attr("display", (d) => (d.data.deaths >= 100 ? null : "none")).transition(t).attr("width", w).attr("height", h);
    leaves.select("clipPath rect").attr("width", (d) => w(d) - 2).attr("height", h);
    const show = (d) => w(d) > 58 && h(d) > 28;
    const ink = (d) => (d.data.change != null && isDarkFill(fill(d)) ? "white" : INK);
    // thin outline behind the labels: dark behind white text, white behind dark text.
    // Set per box from its current data (the text elements keep the data they were created with).
    leaves.each(function (d) {
      d3.select(this).selectAll("text")
        .attr("stroke", ink(d) === "white" ? "rgba(0,0,0,0.4)" : "rgba(255,255,255,0.7)")
        .attr("stroke-width", 2.5).attr("paint-order", "stroke").attr("stroke-linejoin", "round");
    });
    leaves.select("text.name").text((d) => (show(d) ? d.data.region : "")).attr("fill", ink);
    const tall = (d) => h(d) > 40;
    leaves.select("text.value").text((d) => (!show(d) ? "" : tall(d) ? `${fmtPeople(d.data.people)} in crisis` : `${fmtPeople(d.data.people)} · ${fmtChange(d.data.change)}`)).attr("fill", ink);
    leaves.select("text.value2").text((d) => (show(d) && tall(d) ? (d.data.change == null ? "no price" : `price ${fmtChange(d.data.change)}`) : "")).attr("fill", ink);
    leaves.select("rect.fill").attr("stroke", (d) => (d.data.code === s.region ? INK : "white")).attr("stroke-width", (d) => (d.data.code === s.region ? 3 : 1));
    leaves.style("opacity", (d) => (!s.region || d.data.code === s.region ? 1 : 0.5));
    leaves.filter((d) => d.data.code === s.region).raise();
  }
  state.on("change.treemap", (s, changed) => update(s, changed));
  update(state.get());
  return svg.node();
}

// ---------------------------------------------------------------- 5. rainy seasons
// Region selected: one bar per rainy season (Jun–Sep), rain as % of normal.
// No region selected: for each season, how many regions were dry, normal or wet
// (a median of all regions would hide the dry ones).
// Under the bars: price change of the chosen food in the year after.
function makeRain(data, state, tip, { width = 420, height: targetHeight = null, caption = null } = {}) {
  const height = Math.max(340, targetHeight ?? 340);
  const margin = { top: 16, right: 8, bottom: 130, left: 82 };
  const seasons = data.meta.years;
  const nRegions = Object.keys(data.rain).length;
  // brown and teal: orange and blue already mean "more expensive" and "cheaper" in the other views
  const DRY = "#A87A4B", WET = "#4DAA9F", NORMAL = "#C9C7BF";
  const kind = (pct) => (pct < 90 ? "dry" : pct > 110 ? "wet" : "normal");
  const svg = baseSvg(width, height, "Rainy seasons, with the price change the year after");
  const x = d3.scaleBand(seasons, [margin.left, width - margin.right]).padding(0.28);
  const y = d3.scaleLinear().range([height - margin.bottom, margin.top]);
  const yCount = d3.scaleLinear([0, nRegions], [height - margin.bottom, margin.top]);
  const rowY = (i) => height - margin.bottom + 16 + i * 17;

  const cap = captionWriter(caption);
  const subtitle = cap(0), subtitle2 = cap(1);
  const band = svg.append("rect").attr("x", margin.left).attr("width", width - margin.left - margin.right).attr("fill", "#888780").attr("fill-opacity", 0.07);
  const yAxis = svg.append("g").attr("transform", `translate(${margin.left},0)`);
  const baseline = svg.append("line").attr("x1", margin.left).attr("x2", width - margin.right).attr("stroke", "#888780");
  const selectedBox = svg.append("rect").attr("rx", 5).attr("fill", "none").attr("stroke", ACCENT).attr("stroke-width", 1.5).attr("stroke-dasharray", "4 3");
  const bars = svg.append("g"), stacks = svg.append("g");
  const values = svg.append("g").attr("text-anchor", "middle").attr("font-size", 10);
  const rowsG = [0, 1, 2].map(() => svg.append("g").attr("text-anchor", "middle"));
  const legend = svg.append("g").attr("transform", `translate(0,${height - 8})`);
  // one sentence in words for the selected season
  const example1 = svg.append("text").attr("x", width / 2).attr("text-anchor", "middle").attr("font-size", 11).attr("fill", INK);
  const yTitle = svg.append("text").attr("transform", `translate(${margin.left - 44},${(margin.top + height - margin.bottom) / 2}) rotate(-90)`)
    .attr("text-anchor", "middle").attr("fill", INK).attr("font-size", 11);
  const rowLabels = svg.append("g").attr("text-anchor", "end").attr("font-size", 10.5).attr("fill", INK);

  function update(s) {
    const code = s.region;
    // space under the bars = the rows shown + one sentence + the legend, so nothing is left empty
    const lastRow = code ? 1.75 : 2.75;
    const legendLabels = ["dry (under 90%)", "normal (90–110%)", "wet (over 110%)"];
    const legendLines = rowLines(legendLabels.map((l) => 14 + textWidth(l)), width);
    margin.bottom = Math.round(16 + 17 * lastRow + 24 + 22 + 8 + (legendLines - 1) * 15);
    y.range([height - margin.bottom, margin.top]);
    yCount.range([height - margin.bottom, margin.top]);
    yTitle.attr("transform", `translate(${margin.left - (code ? 44 : 34)},${(margin.top + height - margin.bottom) / 2}) rotate(-90)`);
    const nextChange = (yr) => data.change[code ?? "ALL"]?.[s.food]?.[yr + 1] ?? null;
    const rows = seasons.map((yr) => {
      const all = Object.values(data.rain).map((r) => r[yr]).filter((v) => v != null);
      return {
        season: yr, selected: yr === s.year - 1, next: nextChange(yr),
        pct: code ? data.rain[code]?.[yr] ?? null : null,
        mm: code ? data.rain_mm[code]?.[yr] ?? null : null,
        counts: { dry: all.filter((v) => kind(v) === "dry").length, normal: all.filter((v) => kind(v) === "normal").length, wet: all.filter((v) => kind(v) === "wet").length }
      };
    });
    const t = svg.transition().duration(500);
    const sel = rows.find((r) => r.selected);
    selectedBox.style("display", sel ? null : "none");
    if (sel) selectedBox.attr("x", x(sel.season) - 6).attr("width", x.bandwidth() + 12).attr("y", margin.top - 4).attr("height", rowY(code ? 1 : 2) + 12 - margin.top);

    const click = (event, r) => { if (r.season + 1 >= 2016 && r.season + 1 <= 2024) state.set({ year: r.season + 1 }); };
    const priceText = (r) => `${FOOD_LABELS[s.food]} price, ${r.season} → ${r.season + 1}: <b>${fmtChange(r.next)}</b>`;

    if (code) {
      // ---- one region: rain as % of normal
      const vals = rows.map((r) => r.pct).filter((v) => v != null);
      y.domain([Math.min(75, d3.min(vals) - 5), Math.max(125, d3.max(vals) + 5)]).nice();
      subtitle.text(`Rainfall in ${data.meta.regions[code].name} each June–September, as % of its usual amount.`);
      subtitle2.text("Dry = under 90% of usual rainfall · normal = 90–110% · wet = over 110%.");
      yTitle.text("Rainfall, % of usual amount");
      band.style("display", null).attr("y", y(110)).attr("height", y(90) - y(110));
      baseline.style("display", null).attr("y1", y(100)).attr("y2", y(100));
      yAxis.call(d3.axisLeft(y).ticks(5).tickFormat((v) => `${v}%`).tickSize(3));
      stacks.style("display", "none");
      bars.style("display", null).selectAll("rect").data(rows, (r) => r.season).join("rect")
        .attr("x", (r) => x(r.season)).attr("width", x.bandwidth()).attr("rx", 2).style("cursor", "pointer")
        .on("click", click)
        .on("mousemove", (event, r) => tip.show(event, `<b>Rainy season ${r.season}</b>, ${regionName(data, code)}<br>
          ${r.pct == null ? "no rainfall data" : `Rainfall: ${Math.round(r.pct)}% of the usual amount (${kind(r.pct)})`}${r.mm ? `<br>${r.mm[0]} mm, usually ${r.mm[1]} mm` : ""}<br>${priceText(r)}`))
        .on("mouseout", () => tip.hide())
        .transition(t)
        .attr("y", (r) => (r.pct == null ? y(100) : y(Math.max(100, r.pct))))
        .attr("height", (r) => (r.pct == null ? 0 : Math.abs(y(r.pct) - y(100))))
        .attr("fill", (r) => (r.pct == null ? NODATA : { dry: DRY, normal: NORMAL, wet: WET }[kind(r.pct)]))
        .attr("stroke", (r) => (r.selected ? INK : "none"));
      values.style("display", null).selectAll("text").data(rows, (r) => r.season).join("text")
        .attr("x", (r) => x(r.season) + x.bandwidth() / 2)
        .attr("font-weight", (r) => (r.selected ? "bold" : null)).attr("fill", (r) => (r.selected ? INK : INK2))
        .text((r) => (r.pct == null ? "" : `${Math.round(r.pct)}%`))
        .transition(t).attr("y", (r) => (r.pct == null ? y(100) : r.pct >= 100 ? y(r.pct) - 4 : y(r.pct) + 11));
    } else {
      // ---- all regions: count of dry / normal / wet regions per season
      subtitle.text(`How many of the ${nRegions} regions got less, about the same or more rainfall`);
      subtitle2.text("than usual each June–September. Dry = under 90% of usual rainfall.");
      yTitle.text("Number of regions");
      band.style("display", "none");
      baseline.style("display", null).attr("y1", yCount(0)).attr("y2", yCount(0));
      yAxis.call(d3.axisLeft(yCount).tickValues([0, 20, 40, nRegions]).tickFormat((v) => (v === nRegions ? `all ${v}` : v)).tickSize(3));
      bars.style("display", "none");
      values.style("display", "none");
      const parts = rows.flatMap((r) => {
        let below = 0;
        return ["dry", "normal", "wet"].map((k) => {
          const seg = { ...r, kind: k, from: below, to: below + r.counts[k] };
          below += r.counts[k];
          return seg;
        });
      });
      stacks.style("display", null).selectAll("rect").data(parts, (p) => `${p.season}-${p.kind}`).join("rect")
        .attr("x", (p) => x(p.season)).attr("width", x.bandwidth()).style("cursor", "pointer")
        .attr("fill", (p) => ({ dry: DRY, normal: NORMAL, wet: WET })[p.kind])
        .attr("stroke", (p) => (p.selected ? INK : "white")).attr("stroke-width", (p) => (p.selected ? 1 : 0.5))
        .on("click", click)
        .on("mousemove", (event, p) => tip.show(event, `<b>Rainy season ${p.season}</b>, all regions<br>
          ${p.counts.dry} dry, ${p.counts.normal} normal, ${p.counts.wet} wet<br>${priceText(p)}<br>
          <span style="color:${INK2}">Median of all markets</span>`))
        .on("mouseout", () => tip.hide())
        .transition(t)
        .attr("y", (p) => yCount(p.to)).attr("height", (p) => yCount(p.from) - yCount(p.to));
    }
    yAxis.call((a) => a.select(".domain").remove()).call((a) => a.selectAll("text").attr("fill", INK2));

    // rows under the bars: season, dry regions (all-regions view only), price change the year after
    const bold = (r) => (r.selected ? "bold" : null), ink = (r) => (r.selected ? INK : INK2);
    const rowText = [
      (r) => (x.bandwidth() < 28 ? `'${String(r.season).slice(2)}` : r.season),
      (r) => (code ? "" : r.counts.dry),
      (r) => (r.next == null ? "–" : fmtChange(r.next))
    ];
    rowsG.forEach((g, i) => g.selectAll("text").data(rows, (r) => r.season).join("text")
      .attr("x", (r) => x(r.season) + x.bandwidth() / 2).attr("y", rowY(code && i === 2 ? 1 : i))
      .attr("font-weight", bold).attr("fill", (r) => (i === 1 ? (r.counts.dry ? "#7A5530" : INK2) : ink(r)))
      .attr("font-size", i === 0 ? null : x.bandwidth() < 30 ? 9.5 : 10.5)
      .text(rowText[i]));

    const labels = code
      ? [["Rainy season", 0], ["Price change", 1], ["following year", 1.75]]
      : [["Rainy season", 0], ["Dry regions", 1], ["Price change", 2], ["following year", 2.75]];
    rowLabels.selectAll("text").data(labels).join("text")
      .attr("x", margin.left - 8).attr("y", (d) => rowY(d[1]))
      .attr("fill", (d) => (d[0] === "following year" ? INK2 : INK)).attr("font-size", (d) => (d[0] === "following year" ? 9.5 : 10.5))
      .text((d) => d[0]);

    // the selected season in words: "2021 rains: 97% of normal (about normal)" / "→ millet price in 2022: +77%"
    const exY = rowY(code ? 1.75 : 2.75) + 24;
    const food = FOOD_LABELS[s.food].toLowerCase();
    example1.attr("y", exY);
    const prices = sel ? (sel.next == null ? `no ${food} prices for ${sel.season + 1}` : `${food} prices ${fmtChange(sel.next)} in ${sel.season + 1}`) : "";
    if (!sel) {
      example1.text("");
    } else if (code) {
      example1.text(sel.pct == null ? `No rainfall data for ${sel.season} → ${prices}`
        : `${Math.round(sel.pct)}% of usual rainfall in ${sel.season} (${kind(sel.pct)}) → ${prices}`);
    } else {
      example1.text(`${sel.counts.dry} of ${nRegions} regions dry in ${sel.season} → ${prices}`);
    }

    const items = code
      ? [[DRY, "dry (under 90%)"], [NORMAL, "normal (90–110%)"], [WET, "wet (over 110%)"]]
      : [[DRY, "dry (under 90%)"], [NORMAL, "normal (90–110%)"], [WET, "wet (over 110%)"]];
    legend.selectAll("g").data(items).join((enter) => {
      const g = enter.append("g");
      g.append("rect").attr("y", -9).attr("width", 10).attr("height", 10).attr("rx", 2);
      g.append("text").attr("x", 14).attr("fill", INK2);
      return g;
    })
      .call((g) => g.select("rect").attr("fill", (d) => d[0]))
      .call((g) => g.select("text").text((d) => d[1]));
    centreRow(legend, legend.selectAll("g").nodes().map((n, i) => [d3.select(n), 14 + textWidth(items[i][1])]), width, height - 8, 22);
  }
  state.on("change.rain", update);
  update(state.get());
  return svg.node();
}

// ---------------------------------------------------------------- controls
function makeControls(data, state) {
  const root = d3.create("div").attr("style", "display: flex; flex-wrap: wrap; gap: 14px; align-items: flex-end; font: 13px sans-serif;");
  const field = (label) => root.append("label").attr("style", `display: flex; flex-direction: column; gap: 3px; font-size: 11px; color: ${INK2};`).text(label);
  const style = `font: 13px sans-serif; height: 30px; padding: 0 8px; border: 1px solid #cfcec7; border-radius: 6px; background: white; color: ${INK};`;

  const food = field("Food").append("select").attr("style", style).on("change", (e) => state.set({ food: e.target.value }));
  food.selectAll("option").data(data.meta.foods).join("option").attr("value", (f) => f).text((f) => FOOD_LABELS[f]);

  const region = field("Region").append("select").attr("style", style).on("change", (e) => state.set({ region: e.target.value || null }));
  region.append("option").attr("value", "").text("All regions");
  const byCountry = d3.groups(Object.entries(data.meta.regions), ([, r]) => r.country).sort((a, b) => d3.ascending(a[0], b[0]));
  for (const [country, list] of byCountry) {
    region.append("optgroup").attr("label", country).selectAll("option")
      .data(list.sort((a, b) => d3.ascending(a[1].name, b[1].name))).join("option").attr("value", ([code]) => code).text(([, r]) => r.name);
  }

  const yearField = field("Year");
  const yearRow = yearField.append("div").attr("style", "display: flex; gap: 8px; align-items: center;");
  const play = yearRow.append("button").attr("type", "button").attr("style", `${style} cursor: pointer; width: 64px;`).text("▶ Play");
  const year = yearRow.append("input").attr("type", "range").attr("min", 2016).attr("max", 2024).attr("step", 1).attr("style", "width: 180px;")
    .on("input", (e) => state.set({ year: +e.target.value }));
  const yearOut = yearRow.append("b").attr("style", `font-size: 14px; color: ${INK}; min-width: 36px;`);
  let timer = null;
  const stop = () => { if (timer) timer.stop(); timer = null; play.text("▶ Play"); };
  play.on("click", () => {
    if (timer) return stop();
    play.text("❚❚ Pause");
    if (state.get().year >= 2024) state.set({ year: 2016 });
    timer = d3.interval(() => {
      const yr = state.get().year;
      if (yr >= 2024) stop(); else state.set({ year: yr + 1 });
    }, 1200);
  });

  root.append("button").attr("type", "button").attr("style", `${style} cursor: pointer; margin-left: auto;`).text("Reset")
    .on("click", () => { stop(); state.set({ food: "millet", year: 2022, region: null }); });

  function update(s) {
    food.property("value", s.food);
    region.property("value", s.region ?? "");
    year.property("value", s.year);
    yearOut.text(s.year);
  }
  state.on("change.controls", update);
  update(state.get());
  return root.node();
}

// ---------------------------------------------------------------- whole dashboard
function makeDashboard(data, { width = 1200, state = DashboardState() } = {}) {
  const root = d3.create("div").attr("style", `position: relative; font: 13px sans-serif; color: ${INK}; display: flex; flex-direction: column; gap: 12px;`);
  const tip = makeTooltip(root.node());
  const panelStyle = `background: white; border: 1px solid ${GRID}; border-radius: 10px; padding: 12px 14px; box-sizing: border-box; min-width: 0;`;
  const panel = (parent, flex, title, hint, align = "center") => {
    const p = parent.append("div").attr("style", `${panelStyle} flex: ${flex}; display: flex; flex-direction: column;`);
    p.append("div").attr("style", "font-size: 14px; font-weight: bold;").text(title);
    // every interaction hint sits in the same place: one line under the title
    p.append("div").attr("style", `font-size: 11.5px; color: ${ACCENT}; margin: 2px 0 6px;`).text(`${hint} · hover for details`);
    const caption = p.append("div").attr("style", `font-size: 11.5px; line-height: 1.45; color: ${INK2}; margin-bottom: 6px;`);
    // the chart is centred in whatever space the panel has
    const content = p.append("div").attr("style", `flex: 1; display: flex; flex-direction: column; justify-content: ${align}; align-items: center;`);
    content.caption = caption;
    return content;
  };
  const inner = (w) => Math.max(260, Math.floor(w) - 30);

  const header = root.append("div").attr("style", "display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; flex-wrap: wrap;");
  const headText = header.append("div");
  headText.append("div").attr("style", "font-size: 22px; font-weight: bold;").text("Sahel food prices and hunger");
  headText.append("div").attr("style", `color: ${INK2};`).text("Burkina Faso, Chad, Mali, Niger and Senegal · 252 markets · 2015–2024");
  headText.append("div").attr("style", `color: ${ACCENT}; margin-top: 4px;`)
    .text("Start with the map. Click a region on the map or treemap to follow it through every view, change the food or year, or press Play.");
  const selected = header.append("div").attr("style", "background: #e8ecf2; padding: 6px 12px; border-radius: 6px;");

  root.append("div").attr("style", panelStyle).append(() => makeControls(data, state));

  const single = width < 820;
  const row1 = root.append("div").attr("style", "display: flex; flex-wrap: wrap; gap: 12px;");
  const w1 = single ? width : width * 0.53, w2 = single ? width : width - w1 - 12;
  const p1 = panel(row1, `1 1 ${Math.floor(w1) - 1}px`, "1 · Where did prices change?", "Click a region to select it");
  p1.append(() => makeMap(data, state, tip, { width: inner(w1), caption: p1.caption }));
  const p2 = panel(row1, `1 1 ${Math.floor(w2) - 1}px`, "2 · When did prices change?", "Click a month to show its year");
  const mapHeight = 4 + Math.round(inner(w1) * 0.44) + 8 + PRICE_LEGEND_H + 6; // makeMap's height
  p2.append(() => makeTimeline(data, state, tip, { width: inner(w2), height: single ? null : mapHeight, caption: p2.caption }));

  const row2 = root.append("div").attr("style", "display: flex; flex-wrap: wrap; gap: 12px;");
  const w3 = single ? width : (width - 24) / 3;
  const row2Height = treemapLayout(data, inner(w3)).height; // the treemap's height
  const p3 = panel(row2, `1 1 ${Math.floor(w3) - 1}px`, "3 · Is this the usual seasonal pattern?", "Click a food to select it");
  p3.append(() => makeHeatmap(data, state, tip, { width: inner(w3), height: row2Height, caption: p3.caption }));
  const p4 = panel(row2, `1 1 ${Math.floor(w3) - 1}px`, "4 · Are people hungriest where prices rose most?", "Click a box to select its region", "flex-start");
  p4.append(() => makeTreemap(data, state, tip, { width: inner(w3), caption: p4.caption }));
  const p5 = panel(row2, `1 1 ${Math.floor(w3) - 1}px`, "5 · Did price rises follow dry seasons?", "Click a bar to show the year after it");
  p5.append(() => makeRain(data, state, tip, { width: inner(w3), height: row2Height, caption: p5.caption }));

  root.append("div").attr("style", `font-size: 11px; color: ${INK2};`)
    .text("Sources: WFP food prices, UCDP conflict events, Cadre Harmonisé (Jun–Aug projection), CHIRPS rainfall (all via HDX), FAO Food Price Index. Price index: 2019 average = 100, not adjusted for inflation.");

  function update(s) {
    selected.html(`Showing: <b>${regionName(data, s.region)}</b> · ${FOOD_LABELS[s.food].toLowerCase()} · ${s.year}`);
  }
  state.on("change.header", update);
  update(state.get());
  return root.node();
}

// ---------------------------------------------------------------- one view on its own
// Puts a single view in its own box with its own tooltip, so each view can live
// in a separate Observable cell and still share the same state:
//   standaloneView(makeMap, data, state, {width})
function standaloneView(makeView, data, state, options = {}) {
  const box = d3.create("div").attr("style", "position: relative; font: 13px sans-serif;");
  const tip = makeTooltip(box.node());
  const caption = box.append("div").attr("style", `font-size: 11.5px; line-height: 1.45; color: ${INK2}; margin-bottom: 6px;`);
  box.append(() => makeView(data, state, tip, { caption, ...options }));
  return box.node();
}
