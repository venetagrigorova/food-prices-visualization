"""Builds dashboard/dashboard_data.json and dashboard_data.js from the clean/ tables (run clean_data.py first).

One compact JSON for the D3 dashboard:
  regions    region shapes (GeoJSON, simplified, old regions for Mali and Burkina Faso)
  countries  country outlines (union of the regions)
  markets    market locations and the foods they report
  months     2015-01 .. 2024-12
  index      monthly median price index (2019 = 100) per region and food, plus "ALL"
  conflict   conflict events per region and month, plus "ALL"
  deaths     conflict deaths per region and year
  fao        FAO cereals index per month, rebased so the 2019 average = 100
  seasonal   price in each calendar month vs that year's average, per region and food, plus "ALL"
  change     % change of the yearly median price index vs the year before, per region, food and year
  crisis     people projected in crisis (Cadre Harmonise phase 3-5, Jun-Aug) per region and year
  rain       rainy season (Jun-Sep) rainfall, % of normal, per region and season year
  rain_mm    the same season in mm: [rain, long-term normal]
"""
import json, os, re, unicodedata, zipfile
import numpy as np
import pandas as pd
from shapely.geometry import shape, mapping
from shapely.geometry.polygon import orient
from shapely.ops import unary_union

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
CLEAN, RAW = os.path.join(ROOT, "clean"), os.path.join(ROOT, "raw")
FOODS = ["millet", "sorghum", "maize", "cowpeas", "rice_local", "rice_imported"]
YEARS = list(range(2015, 2025))

data = pd.read_csv(os.path.join(CLEAN, "market_month_full.csv"))
region_month = pd.read_csv(os.path.join(CLEAN, "region_month.csv"))
ch = pd.read_csv(os.path.join(CLEAN, "ch_region_season.csv"))
regions = pd.read_csv(os.path.join(CLEAN, "regions.csv"))
months = [f"{y}-{m:02d}" for y in YEARS for m in range(1, 13)]
r1 = lambda v: None if pd.isna(v) else round(float(v), 1)

# ---- region shapes: old boundaries for Mali and Burkina Faso, HDX ones for the others
norm = lambda s: re.sub(r"[^a-z]", "", unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower())
by_name = {(r.iso3, norm(r.region_name)): r.region_code for r in regions.itertuples()}
by_name[("MLI", "koulikouro")] = "ML02"  # spelling in geoBoundaries
shapes = []
for iso in ["MLI", "BFA"]:
    with open(os.path.join(RAW, f"boundaries_old/geoBoundaries-{iso}-ADM1_simplified.geojson")) as f:
        for feat in json.load(f)["features"]:
            shapes.append((by_name[(iso, norm(feat["properties"]["shapeName"]))], shape(feat["geometry"])))
for iso in ["ner", "sen", "tcd"]:
    with zipfile.ZipFile(os.path.join(RAW, f"boundaries/{iso}_admin_boundaries.geojson.zip")) as z:
        for feat in json.load(z.open(f"{iso}_admin1.geojson"))["features"]:
            shapes.append((feat["properties"]["adm1_pcode"], shape(feat["geometry"])))

def clean_geom(g):
    g = g.simplify(0.03, preserve_topology=True)
    polys = [p for p in (g.geoms if g.geom_type == "MultiPolygon" else [g]) if p.area > 0.005]
    # d3-geo wants exterior rings clockwise, the opposite of the GeoJSON standard
    polys = [orient(p, sign=-1.0) for p in polys]
    geo = mapping(unary_union(polys) if len(polys) > 1 else polys[0])
    def rnd(c):
        return [round(c[0], 3), round(c[1], 3)] if isinstance(c[0], float) else [rnd(x) for x in c]
    geo["coordinates"] = rnd(geo["coordinates"])
    # unary_union can re-orient rings; rebuild orientation on the rounded result
    g2 = shape(geo)
    polys = [orient(p, sign=-1.0) for p in (g2.geoms if g2.geom_type == "MultiPolygon" else [g2])]
    geo = mapping(polys[0] if len(polys) == 1 else unary_union(polys))
    geo["coordinates"] = rnd(json.loads(json.dumps(geo["coordinates"])))
    return geo

info = regions.set_index("region_code")
features = [{"type": "Feature", "properties": {"code": code, "name": info.region_name[code], "country": info.country[code]},
             "geometry": clean_geom(g)} for code, g in shapes]

# ---- country outlines (the union of each country's regions), for borders and labels
countries = []
for country in sorted(info.country.unique()):
    parts = [g for code, g in shapes if info.country[code] == country]
    union = unary_union([p.buffer(0.01) for p in parts]).buffer(-0.01)
    countries.append({"type": "Feature", "properties": {"name": country}, "geometry": clean_geom(union)})

# ---- markets
mk = data.groupby(["market_id", "market", "region_code", "latitude", "longitude"]).food.unique().reset_index()
markets = [{"id": int(r.market_id), "name": r.market, "region": r.region_code, "lat": r.latitude, "lon": r.longitude,
            "foods": sorted(r.food)} for r in mk.itertuples()]

# ---- monthly price index per region and food (median of the region's markets), and for all markets
def monthly(frame):
    s = frame.groupby("month").price_index.median()
    return [r1(s.get(m)) for m in months]
index = {}
for (code, food), g in data.groupby(["region_code", "food"]):
    index.setdefault(code, {})[food] = monthly(g)
index["ALL"] = {food: monthly(g) for food, g in data.groupby("food")}

# ---- conflict
cm = region_month.set_index(["region_code", "month"]).conflict_events
conflict = {code: [int(cm.get((code, m), 0)) for m in months] for code in regions.region_code}
conflict["ALL"] = [int(sum(conflict[c][i] for c in regions.region_code)) for i in range(len(months))]
region_month["year"] = region_month.month.str[:4].astype(int)
dy = region_month.groupby(["region_code", "year"]).conflict_deaths.sum()
deaths = {code: {str(y): int(dy.get((code, y), 0)) for y in YEARS} for code in regions.region_code}

# ---- FAO cereals, 2019 = 100
fao = data.drop_duplicates("month").set_index("month").fao_cereals_index.sort_index()
fao = fao / fao[fao.index.str[:4] == "2019"].mean() * 100
fao = [r1(fao.get(m)) for m in months]

# ---- seasonal pattern: price vs the average of that market, food and year
data["rel"] = data.price_lcu / data.groupby(["market_id", "food", "year"]).price_lcu.transform("mean") * 100
def seasonal_of(frame):
    s = frame.groupby(["food", "month_of_year"]).rel.median()
    return {f: [r1(s.get((f, m))) for m in range(1, 13)] for f in FOODS if f in frame.food.values}
seasonal = {code: seasonal_of(g) for code, g in data.groupby("region_code")}
seasonal["ALL"] = seasonal_of(data)

# ---- yearly change of the median price index
yearly = data.groupby(["region_code", "food", "year"]).price_index.median()
yearly_all = data.groupby(["food", "year"]).price_index.median()
def changes(get):
    out = {}
    for y in YEARS[1:]:
        a, b = get(y - 1), get(y)
        if a is not None and b is not None and not pd.isna(a) and not pd.isna(b) and a > 0:
            out[str(y)] = round((b / a - 1) * 100, 1)
    return out
change = {}
for (code, food) in yearly.index.droplevel(2).unique():
    change.setdefault(code, {})[food] = changes(lambda y: yearly.get((code, food, y)))
change["ALL"] = {food: changes(lambda y: yearly_all.get((food, y))) for food in FOODS}

# ---- Cadre Harmonise, projected lean season (Jun-Aug)
proj = ch[(ch.chtype == "projected") & (ch.reference_label == "Jun-Aug") & ch.reference_year.isin(YEARS)]
crisis = {}
for r in proj.itertuples():
    if pd.notna(r.phase35):
        crisis.setdefault(r.region_code, {})[str(r.reference_year)] = {"people": int(r.phase35), "share": r1(r.share_phase35)}

# ---- rain: the Jun-Sep season of year Y is carried by January of Y + 1 (and by Oct-Dec of Y)
rs = region_month[region_month.month.str[5:] == "12"].set_index(["region_code", "year"]).prev_rainy_season_pct_normal
rain = {code: {str(y): r1(rs.get((code, y))) for y in YEARS if pd.notna(rs.get((code, y)))} for code in regions.region_code}
# season totals in mm (Jun-Sep) and the long-term normal, for the tooltip
season = region_month[region_month.month.str[5:].isin(["06", "07", "08", "09"])].copy()
season["normal_mm"] = season.rain_mm - season.rain_anomaly_mm
tot = season.groupby(["region_code", "year"])[["rain_mm", "normal_mm"]].sum()
rain_mm = {code: {str(y): [round(tot.rain_mm[(code, y)]), round(tot.normal_mm[(code, y)])]
                  for y in YEARS if (code, y) in tot.index and tot.normal_mm[(code, y)] > 0} for code in regions.region_code}

out = {"meta": {"foods": FOODS, "years": YEARS, "months": months,
                "regions": {r.region_code: {"name": r.region_name, "country": r.country, "iso3": r.iso3} for r in regions.itertuples()}},
       "regions": {"type": "FeatureCollection", "features": features},
       "countries": {"type": "FeatureCollection", "features": countries}, "markets": markets,
       "index": index, "conflict": conflict, "deaths": deaths, "fao": fao, "seasonal": seasonal,
       "change": change, "crisis": crisis, "rain": rain, "rain_mm": rain_mm}
text = json.dumps(out, separators=(",", ":"), default=lambda o: o.item() if hasattr(o, "item") else str(o))
# the same data twice: .json for Observable (FileAttachment) and d3.json,
# .js for index.html, so the page opens with a double-click (browsers block fetching files from disk)
for name, content in [("dashboard_data.json", text), ("dashboard_data.js", f"const DASHBOARD_DATA = {text};\n")]:
    path = os.path.join(HERE, name)
    with open(path, "w") as f:
        f.write(content)
    print(f"-> {path}: {os.path.getsize(path) / 1e6:.2f} MB")
print(f"   {len(features)} regions, {len(markets)} markets")
