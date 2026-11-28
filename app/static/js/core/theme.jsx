const { useState, useMemo, useRef, useLayoutEffect, useEffect, useCallback } = React;

/* ============================================================================
   Tokens — identical to design/design-demos/approved-v2.html
   ========================================================================== */
const C = {
  card: 'oklch(0.995 0.002 90)',
  appBg: 'oklch(0.985 0.004 84)',
  ink: 'oklch(0.245 0.015 60)',
  inkMid: 'oklch(0.455 0.014 60)',
  inkSoft: 'oklch(0.615 0.012 62)',
  inkFaint: 'oklch(0.740 0.010 65)',
  hair: 'oklch(0.905 0.007 70)',
  hairSoft: 'oklch(0.945 0.005 74)',
  accent: 'oklch(0.640 0.155 52)',
  accentDeep: 'oklch(0.470 0.135 48)',
  accentWash: 'oklch(0.960 0.028 62)',
  accentEdge: 'oklch(0.885 0.060 58)',
  danger: 'oklch(0.530 0.210 25)',
  dangerWash: 'oklch(0.963 0.026 25)',
  dangerEdge: 'oklch(0.855 0.090 25)',
  done: 'oklch(0.520 0.075 155)',
  doneWash: 'oklch(0.968 0.018 155)',
};
const MONO = 'ui-monospace, "SF Mono", "JetBrains Mono", "Roboto Mono", Menlo, monospace';

function cat(h) {
  return {
    h,
    fill: `oklch(0.800 0.105 ${h})`,
    dim:  `oklch(0.918 0.030 ${h})`,
    edge: `oklch(0.700 0.115 ${h})`,
    ink:  `oklch(0.290 0.075 ${h})`,
    inkDim: `oklch(0.560 0.030 ${h})`,
    slot: `oklch(0.955 0.020 ${h})`,
    slotEdge: `oklch(0.640 0.070 ${h})`,
  };
}
const CAT = {
  Control:     cat(275),
  Variable:    cat(68),
  Sensing:     cat(310),
  Motion:      cat(196),
  Calculation: cat(150),
  Function:    cat(340),
  Screen:      cat(245),
  Sound:       cat(105),
  'Low-Level Bus Matrix Registers': cat(20),
};
function catOf(name) { return CAT[name] || CAT.Control; }

