// =====================================================================
// Sahel food prices dashboard in Observable
// 1. In your notebook: Files (paperclip) > add "dashboard_data.json" (from this folder).
// 2. Paste each block below into its OWN cell.
// =====================================================================


// ----- Cell 1: data ----------------------------------------------------
data = FileAttachment("dashboard_data.json").json()


// ----- Cell 2: the shared state (food, year, region) ---------------------
// Like SelectionModel in the "D3 Transitions and Selections" tutorial:
// every view listens with its own name, e.g. state.on("change.map", ...).
state = dash.DashboardState()


// ----- Cell 3: the whole dashboard ---------------------------------------
dash.makeDashboard(data, {width, state})


// ----- Optional: one view per cell (all still linked through `state`) ----
// dash.makeControls(data, state)
// dash.standaloneView(dash.makeMap, data, state, {width})
// dash.standaloneView(dash.makeTimeline, data, state, {width})
// dash.standaloneView(dash.makeHeatmap, data, state, {width: 460})
// dash.standaloneView(dash.makeTreemap, data, state, {width})
// dash.standaloneView(dash.makeRain, data, state, {width: 520})


// ----- Cell 4: the code --------------------------------------------------
// Paste the WHOLE of dashboard.js where it says PASTE HERE. Paste it again
// after you change dashboard.js, so the notebook and index.html stay the same.
dash = {
  // PASTE HERE: everything in dashboard.js

  return { DashboardState, makeDashboard, makeControls, makeMap, makeTimeline, makeHeatmap, makeTreemap, makeRain, makeTooltip, standaloneView };
}
