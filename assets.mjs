// This list doubles as the HTTP allowlist. Nothing else is served.
export const layouts = ['atlas', 'tree', 'ledger', 'week', 'digest', 'matrix', 'timeline', 'daily'];
export const views = [
  ...layouts.map(id => id + '.html'),
  'icons.js', 'data.js', 'dense.js', 'remarks.js', 'preview-remarks.js', 'preview-theme.js', 'preview-stage.js',
  'atlas-desk.js', 'atlas-desk.css', 'atlas-menu.css',
  'tree-base.js', 'tree-base.css', 'tree-view.js', 'tree-view.css',
  'tree-arrange.js', 'tree-arrange.css', 'tree-focus.js', 'tree-planner.js',
  'ledger-view.js', 'ledger-view.css', 'week-app.js', 'week-style.css',
  'matrix-timeline-ops.js', 'matrix-timeline-ops.css',
  'daily.js', 'daily.css', 'daily-drag.js', 'daily-drag.css', 'daily-embedded.css'
];
export const controls = [
  'drag-pointer.js', 'status-menu.js', 'status-menu.css', 'workbench-theme.js', 'workbench-theme.css'
];
export const shell = ['latest.html', 'navigation.js', 'navigation.css'];
export const assets = [
  ...shell, ...views, ...controls, 'matrix.js', 'timeline.js', 'layout-catalog.js', 'icon-license.txt'
];
