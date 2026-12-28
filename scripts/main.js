/**
 * Circular Token Enhancements — Foundry VTT 14 / PIXI 7.
 * No document writes, actor resource changes, or core monkey-patches.
 * A low-priority ticker reapplies visual placement after core/system refreshes.
 */
const ID = "circular-token-enhancements";
const NAME = "CircularTokenEnhancements.Highlight";

const defaults = {
  circularHighlights: true,
  hoverHighlights: true,
  selectionHighlights: true,
  radiusScale: 0.50,
  outerWidth: 8,
  innerWidth: 3,
  hoverColor: "",
  selectionColor: "",
  externalBars: true,
  barGap: 10,
  swapBars: false,
  suppressHoverDistance: true,
  foregroundNameplates: true,
  foregroundBars: true,
  foregroundDistance: true
};

const settings = [
  ["circularHighlights", "Circular highlights", "Replace the native rectangular token outline with a black-backed circular outline.", Boolean],
  ["hoverHighlights", "Highlight hovered tokens", "Draw a circle when the pointer is over a token.", Boolean],
  ["selectionHighlights", "Highlight selected tokens", "Draw a circle when a token is controlled. Selection takes precedence over hover.", Boolean],
  ["radiusScale", "Circle radius", "Fraction of the smaller token dimension. 0.50 puts the stroke on the token edge.", Number, { min: 0.25, max: 0.75, step: 0.01 }],
  ["outerWidth", "Black outline width", "Width of the black contrast stroke, in canvas pixels.", Number, { min: 1, max: 20, step: 1 }],
  ["innerWidth", "Colored outline width", "Width of the colored stroke, in canvas pixels; clamped to leave a black edge.", Number, { min: 1, max: 12, step: 1 }],
  ["hoverColor", "Hover color override", "Optional #RRGGBB hex color. Leave blank to use Foundry's disposition color.", String],
  ["selectionColor", "Selection color override", "Optional #RRGGBB hex color. Leave blank to use Foundry's controlled-token color.", String],
  ["externalBars", "Move resource bars outside tokens", "Move the existing native bars above and below the token, preserving all segments, values and visibility.", Boolean],
  ["barGap", "Resource bar spacing", "Gap between the token bounding box and each resource bar, in canvas pixels.", Number, { min: 0, max: 60, step: 1 }],
  ["swapBars", "Swap upper and lower resource bars", "By default Bar 1 is above, Bar 2 is below. Enable to reverse this.", Boolean],
  ["suppressHoverDistance", "Hide Hover Distance background", "Suppress only Hover Distance's rectangular HDHighlight graphics. The distance and range tooltip remains visible.", Boolean],
  ["foregroundNameplates", "Render nameplates above all tokens", "Move native token names to a shared foreground layer while respecting Foundry visibility rules.", Boolean],
  ["foregroundBars", "Render resource bars above all tokens", "Keep native resource bars visible over neighboring token artwork. Independent of moving the bars outside tokens.", Boolean],
  ["foregroundDistance", "Render distance tooltips above all tokens", "Move the optional Hover Distance distance/range text to the shared foreground layer.", Boolean]
];

let cfg = { ...defaults };
let ticker = null;
let sceneLayer = null;
let foreground = null;
const states = new Map();
const warned = new WeakSet();

function numberOr(value, fallback) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

function parseHex(value) {
  const s = String(value ?? "").trim();
  return /^#?[0-9a-fA-F]{6}$/.test(s)
    ? Number.parseInt(s.replace(/^#/, ""), 16) : null;
}

function loadSettings() {
  cfg = Object.fromEntries(Object.keys(defaults).map(key => [key, game.settings.get(ID, key)]));
  cfg.radiusScale = clamp(numberOr(cfg.radiusScale, defaults.radiusScale), 0.25, 0.75);
  cfg.outerWidth = clamp(numberOr(cfg.outerWidth, defaults.outerWidth), 2, 20);
  cfg.innerWidth = clamp(numberOr(cfg.innerWidth, defaults.innerWidth), 1, cfg.outerWidth - 1);
  cfg.barGap = clamp(numberOr(cfg.barGap, defaults.barGap), 0, 60);
}

function registerSettings() {
  for (const [key, name, hint, type, range] of settings) {
    game.settings.register(ID, key, {
      name, hint, type, scope: "world", config: true,
      default: defaults[key],
      ...(range ? { range } : {}),
      onChange: () => {
        loadSettings();
        if (sceneLayer) tick();
      }
    });
  }
}

function stateFor(t) {
  let s = states.get(t);
  if (!s) {
    s = { token: t, graphic: null, signature: null, suppressed: new Map(), bars: new Map(), group: null, moved: new Map() };
    states.set(t, s);
  }
  return s;
}

// Suppress only the specified Graphics, not the token mesh or the bars.
function suppress(s, obj) {
  if (!obj || obj.destroyed) return;
  if (!s.suppressed.has(obj)) s.suppressed.set(obj, obj.renderable);
  obj.renderable = false;
}

function restoreUnusedSuppression(s, keep = new Set()) {
  for (const [obj, prior] of s.suppressed) {
    if (keep.has(obj) && !obj.destroyed) continue;
    if (!obj.destroyed) obj.renderable = prior;
    s.suppressed.delete(obj);
  }
}

function dropGraphic(s) {
  const g = s.graphic;
  if (g && !g.destroyed) {
    g.parent?.removeChild(g);
    g.destroy();
  }
  s.graphic = null;
  s.signature = null;
}

function restoreUnusedBars(s, keep = new Set()) {
  for (const [bar, prior] of s.bars) {
    if (keep.has(bar) && !bar.destroyed) continue;
    if (!bar.destroyed && bar.x === prior.lastX && bar.y === prior.lastY) {
      bar.position.set(prior.x, prior.y);
    }
    s.bars.delete(bar);
  }
}

function restoreState(s) {
  dropGraphic(s);
  restoreUnusedSuppression(s);
  restoreUnusedBars(s);
  restoreForeground(s);
}

function highlightColor(t, selected) {
  const override = parseHex(selected ? cfg.selectionColor : cfg.hoverColor);
  if (override !== null) return override;
  const palette = CONFIG.Canvas?.dispositionColors ?? {};
  if (selected) return numberOr(palette.CONTROLLED, 0xFF9829);
  // Foundry 14 public method, respecting core disposition logic.
  const color = t.getDispositionColor?.();
  return numberOr(color, numberOr(palette.NEUTRAL, 0xF1D836));
}

function updateCircle(t, s) {
  if (!cfg.circularHighlights) {
    dropGraphic(s);
    return;
  }

  const selected = Boolean(t.controlled && cfg.selectionHighlights);
  const hovered = Boolean((t.hover || sceneLayer.hover === t) && cfg.hoverHighlights);
  // Do not create visible graphics for tokens the current client cannot see.
  const active = Boolean((selected || hovered) && t.visible && t.renderable &&
    t.worldVisible !== false && sceneLayer.active !== false);

  let g = s.graphic;
  if (!active) {
    if (g && !g.destroyed) g.visible = false;
    return;
  }
  if (!g || g.destroyed || g.parent !== t) {
    dropGraphic(s);
    g = new PIXI.Graphics();
    g.name = NAME;
    g.eventMode = "none";
    g.interactive = false;
    g.interactiveChildren = false;
    g.zIndex = 9999;
    t.addChild(g);
    s.graphic = g;
  }

  const w = t.w, h = t.h;
  if (!(w > 0 && h > 0)) {
    g.visible = false;
    return;
  }
  const color = highlightColor(t, selected);
  const r = Math.min(w, h) * cfg.radiusScale;
  const signature = [w, h, r, color, cfg.outerWidth, cfg.innerWidth].join(":");

  // Rebuild geometry only when dimensions, color or configuration change.
  if (s.signature !== signature) {
    g.clear();
    g.lineStyle(cfg.outerWidth, 0x000000, 1);
    g.drawCircle(w / 2, h / 2, r);
    g.lineStyle(cfg.innerWidth, color, 1);
    g.drawCircle(w / 2, h / 2, r);
    s.signature = signature;
  }

  g.visible = true;
  // Foundry may add other children during a refresh.
  if (t.children[t.children.length - 1] !== g) {
    t.setChildIndex(g, t.children.length - 1);
  }
}

function updateBars(t, s) {
  const keep = new Set();
  const container = t.bars;
  if (cfg.externalBars && t.actor && container && !container.destroyed) {
    // Use named bars where available, otherwise match tested child order.
    const bars = [
      container.bar1 ?? container.children?.[0],
      container.bar2 ?? container.children?.[1]
    ];
    bars.forEach((bar, i) => {
      if (!bar || bar.destroyed || keep.has(bar)) return;
      keep.add(bar);

      // No changes to bar.visible, bar.renderable, or resource values.
      // A system may leave a bar empty until hover/selection.
      if (!container.visible || !container.renderable || !bar.visible || !bar.renderable) return;
      const b = bar.getLocalBounds();
      if (!(b.width > 0 && b.height > 0)) return;
      const sx = bar.scale.x, sy = bar.scale.y;
      if (!(sx > 0 && sy > 0)) return;

      const width = b.width * sx, height = b.height * sy;
      const above = cfg.swapBars ? i === 1 : i === 0;

      const x = (t.w - width) / 2 - b.x * sx;
      const y = (above ? -height - cfg.barGap : t.h + cfg.barGap) - b.y * sy;
      let prior = s.bars.get(bar);

      // If the system repositioned the bar during refresh, retain that native
      // placement for later restoration instead of the earlier override.
      if (!prior) {
        prior = { x: bar.x, y: bar.y, lastX: x, lastY: y };
        s.bars.set(bar, prior);
      } else {
        if (bar.x !== prior.lastX) prior.x = bar.x;
        if (bar.y !== prior.lastY) prior.y = bar.y;
        prior.lastX = x;
        prior.lastY = y;
      }

      if (bar.x !== x || bar.y !== y) bar.position.set(x, y);
    });
  }
  restoreUnusedBars(s, keep);
}

// Shared overlay: a sibling of the placeables container, not a child of
// an individual token. Only native information graphics are reparented.
// Draw order matches native Foundry: bars, then nameplate, then distance text.
const foregroundFields = [
  ["bars", "foregroundBars"],
  ["nameplate", "foregroundNameplates"],
  ["distanceTooltip", "foregroundDistance"]
];

function ensureForeground() {
  if (!foreground || foreground.destroyed) {
    foreground = new PIXI.Container();
    foreground.name = "CircularTokenEnhancements.Foreground";
    foreground.zIndex = 1000000;
    foreground.sortableChildren = true;
    foreground.eventMode = "none";
    foreground.interactiveChildren = false;
    sceneLayer.addChild(foreground);
  }
  return foreground;
}

function restoreForeground(s, keep = new Set()) {
  const t = s.token;
  const group = s.group;
  // Restore native child order where practical. Never reattach stale graphics
  // that a token redraw has already replaced with a different object.
  const entries = [...s.moved].sort((a, b) => a[1].index - b[1].index);
  for (const [obj, record] of entries) {
    if (!obj.destroyed && keep.has(obj) && obj.parent === group) continue;
    if (!obj.destroyed && obj.parent === group) {
      if (!t.destroyed && t[record.field] === obj && t.children) {
        t.addChildAt(obj, Math.min(record.index, t.children.length));
      } else {
        // Ownership was transferred to our layer; the old token/object is gone.
        group.removeChild(obj);
        obj.destroy({ children: true });
      }
    }
    s.moved.delete(obj);
  }
  if (!s.moved.size && group) {
    if (!group.destroyed) {
      group.parent?.removeChild(group);
      group.destroy({ children: false });
    }
    s.group = null;
  }
}

function updateForeground(t, s) {
  const desired = new Map();
  for (const [field, option] of foregroundFields) {
    const obj = t[field];
    if (cfg[option] && obj && !obj.destroyed &&
        (obj.parent === t || obj.parent === s.group)) {
      desired.set(obj, field);
    }
  }
  restoreForeground(s, new Set(desired.keys()));
  if (!desired.size) return;

  const overlay = ensureForeground();
  let group = s.group;
  if (!group || group.destroyed) {
    group = new PIXI.Container();
    group.name = "CTE.TokenInfo";
    group.eventMode = "none";
    group.interactiveChildren = false;
    overlay.addChild(group);
    s.group = group;
  }

  // Snapshot indices before removing any child, so multiple moves do not
  // artificially shift the stored order. Refreshes can replace these objects.
  const pending = [];
  for (const [obj, field] of desired) {
    if (obj.parent === t) {
      pending.push([obj, { field, index: t.getChildIndex(obj) }]);
    }
  }
  for (const [obj, record] of pending) {
    group.addChild(obj);
    s.moved.set(obj, record);
  }

  // Re-apply every tick so a later-added bar cannot cover the nameplate.
  let overlayIndex = 0;
  for (const [field] of foregroundFields) {
    const obj = t[field];
    if (obj && !obj.destroyed && obj.parent === group) {
      group.setChildIndex(obj, Math.min(overlayIndex, group.children.length - 1));
      overlayIndex++;
    }
  }

  // A group contains the same objects with their original local transforms.
  // Preserve their own visible/renderable flags, native permission decisions
  // and the visibility/alpha of the token itself; never expose a hidden token
  // to a non-GM even if some module has set its display container visible.
  group.visible = Boolean(t.visible && t.renderable && t.worldVisible !== false &&
    t.isVisible !== false && (game.user?.isGM || !t.document?.hidden));
  if (!group.visible) return;

  // Sync transforms in shared canvas coordinates, including camera zoom/pan,
  // token movement, scale, rotation and transformed parent containers.
  const origin = new PIXI.Point(0, 0);
  t.toGlobal(origin);
  overlay.toGlobal(origin);
  const matrix = overlay.worldTransform.clone().invert().append(t.worldTransform);
  group.transform.setFromMatrix(matrix);

  // Replicate inherited alpha without multiplying the common layer twice.
  const tokenAlpha = numberOr(t.worldAlpha, numberOr(t.alpha, 1));
  const parentAlpha = numberOr(overlay.worldAlpha, 1);
  group.alpha = parentAlpha > 0 ? clamp(tokenAlpha / parentAlpha, 0, 1) : 0;
  // When two information overlays overlap, prioritize the token being hovered.
  group.zIndex = t.hover ? 2 : t.controlled ? 1 : 0;
}

function finishForeground() {
  if (!foreground || foreground.destroyed) return;
  if (!foreground.children.length) {
    foreground.parent?.removeChild(foreground);
    foreground.destroy({ children: false });
    foreground = null;
    return;
  }
  if (foreground.parent === sceneLayer &&
      sceneLayer.children[sceneLayer.children.length - 1] !== foreground) {
    sceneLayer.setChildIndex(foreground, sceneLayer.children.length - 1);
  }
}

function updateToken(t) {
  if (!t || t.destroyed) return;
  const s = stateFor(t);
  const keep = new Set();

  if (cfg.circularHighlights && t.border && !t.border.destroyed) {
    keep.add(t.border);
    suppress(s, t.border);
  }
  if (cfg.suppressHoverDistance && t.HDHighlight && !t.HDHighlight.destroyed) {
    keep.add(t.HDHighlight);
    suppress(s, t.HDHighlight);
  }
  restoreUnusedSuppression(s, keep);
  updateCircle(t, s);
  updateBars(t, s);
  updateForeground(t, s);
}

function tick() {
  if (!sceneLayer || sceneLayer.destroyed || canvas.tokens !== sceneLayer) return;
  const tokens = sceneLayer.placeables ?? [];
  const live = new Set(tokens);
  for (const [t, s] of states) {
    if (t.destroyed || !live.has(t)) {
      restoreState(s);
      states.delete(t);
    }
  }
  for (const t of tokens) {
    try {
      updateToken(t);
    } catch (error) {
      if (!warned.has(t)) {
        warned.add(t);
        console.warn(ID + " | Token visual update failed:", t.name, error);
      }
      // Restore core visuals if an unexpected object/layout is encountered.
      const s = states.get(t);
      if (s) {
        restoreState(s);
        states.delete(t);
      }
    }
  }
  finishForeground();
}

function stop() {
  if (ticker) ticker.remove(tick);
  ticker = null;
  for (const s of states.values()) restoreState(s);
  states.clear();
  if (foreground && !foreground.destroyed) {
    foreground.parent?.removeChild(foreground);
    foreground.destroy({ children: true });
  }
  foreground = null;
  sceneLayer = null;
}

function start() {
  stop();
  const layer = canvas.tokens;
  const nextTicker = canvas.app?.ticker;
  if (!layer || !nextTicker) return;
  loadSettings();
  sceneLayer = layer;
  ticker = nextTicker;
  // Match the successful diagnostic macros: after normal refreshes and before render.
  ticker.add(tick, null, -50);
  tick();
}

Hooks.once("init", registerSettings);
Hooks.on("canvasReady", start);
Hooks.on("canvasTearDown", stop);
Hooks.once("ready", () => {
  if (canvas.ready && !ticker) start();
  console.log(ID + " | Loaded");
});
