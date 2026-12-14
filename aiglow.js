// Apple Intelligence-style effect for AI Mode:
//  - a light sweep that rushes up the screen when AI Mode turns on
//  - a glowing, shimmering multi-layer border that stays while in AI Mode
//
// Performance: nothing is drawn per frame. While the page is idle we pre-render
// a few variants of the blurred border (different colour-stop layouts) and the
// light sweep into small canvases. CSS then only animates their opacity and
// transform — pure compositor work, no JS, no repaint, no per-frame blur.
// The shimmer comes from cross-fading the variants on out-of-sync timers.
(() => {
  'use strict';
  if (window.hwReloading) return; // focus.js is about to reload the page
  const root = document.getElementById('ai-glow');
  if (!root) return;

  const RES = 0.5;    // canvas resolution vs CSS px (it's all soft light)
  const LO = 0.25;    // resolution for the widest blurs
  const RADIUS = 12;  // corner radius (CSS px)
  const VARIANTS = 3;
  const COLORS = ['#bc82f3', '#f5b9ea', '#8d9fff', '#ff6778', '#ffba71', '#c686ff', '#8d9fff', '#bc82f3'];

  // Border layers, widest/softest first. Widths/blurs in CSS px.
  const LAYERS = [
    { width: 18, blur: 30, alpha: 0.85, lo: true },
    { width: 10, blur: 12, alpha: 1, lo: true },
    { width: 5, blur: 3, alpha: 1 },
    { width: 2, blur: 0, alpha: 1 },
  ];

  const randomStops = () => Array.from({ length: 6 }, () => 0.04 + Math.random() * 0.92).sort((a, b) => a - b);

  function roundRect(c, x, y, rw, rh, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + rw, y, x + rw, y + rh, r);
    c.arcTo(x + rw, y + rh, x, y + rh, r);
    c.arcTo(x, y + rh, x, y, r);
    c.arcTo(x, y, x + rw, y, r);
    c.closePath();
  }

  function strokeRing(c, scale, L, stops, rot) {
    const lw = Math.max(1, L.width * scale);
    const cw = c.canvas.width, ch = c.canvas.height;
    const g = c.createConicGradient(rot - Math.PI / 2, cw / 2, ch / 2);
    g.addColorStop(0, COLORS[0]);
    stops.forEach((v, i) => g.addColorStop(v, COLORS[i + 1]));
    g.addColorStop(1, COLORS[7]);
    c.save();
    c.globalAlpha = L.alpha;
    c.filter = L.blur ? `blur(${(L.blur * scale).toFixed(2)}px)` : 'none';
    c.globalCompositeOperation = 'screen';
    c.strokeStyle = g;
    c.lineWidth = lw;
    roundRect(c, lw / 2, lw / 2, cw - lw, ch - lw, RADIUS * scale);
    c.stroke();
    c.restore();
  }

  function renderBorder(target, w, h) {
    target.width = Math.ceil(w * RES);
    target.height = Math.ceil(h * RES);
    const ctx = target.getContext('2d');
    const lo = document.createElement('canvas');
    lo.width = Math.ceil(w * LO);
    lo.height = Math.ceil(h * LO);
    const lctx = lo.getContext('2d');
    for (const L of LAYERS) {
      // each layer gets its own stop layout, like the original's layers
      const stops = randomStops();
      const rot = Math.random() - 0.5;
      if (L.lo) strokeRing(lctx, LO, L, stops, rot);
      else strokeRing(ctx, RES, L, stops, rot);
    }
    ctx.globalCompositeOperation = 'destination-over'; // soft glow underneath the crisp lines
    ctx.drawImage(lo, 0, 0, target.width, target.height);
  }

  // The sweep: a band of soft coloured light (drawn once, moved by CSS)
  // Every ellipse stays inside the canvas vertically so nothing gets cut off
  const SWEEP = [
    // [x, y, rx (fraction of width), ry (fraction of height), rgb, alpha]
    [0.5, 0.14, 0.42, 0.1, '255,255,255', 0.45],
    [0.5, 0.4, 0.55, 0.3, '198,134,255', 0.4],
    [0.3, 0.55, 0.45, 0.28, '255,103,120', 0.3],
    [0.7, 0.55, 0.45, 0.28, '141,159,255', 0.35],
    [0.5, 0.72, 0.55, 0.26, '255,186,113', 0.25],
  ];

  function renderSweep(target, w, h) {
    target.width = Math.ceil(w * RES);
    target.height = Math.ceil(h * RES);
    const ctx = target.getContext('2d');
    const cw = target.width, ch = target.height;
    ctx.globalCompositeOperation = 'screen';
    for (const [fx, fy, rx, ry, rgb, a] of SWEEP) {
      ctx.setTransform(cw * rx, 0, 0, ch * ry, cw * fx, ch * fy);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      g.addColorStop(0, `rgba(${rgb},${a})`);
      g.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(-1, -1, 2, 2);
    }
  }

  // ---------- Build the DOM layers ----------
  const frames = Array.from({ length: VARIANTS }, (_, i) => {
    const c = document.createElement('canvas');
    c.className = 'glow-frame' + (i === 0 ? ' base' : '');
    // Out-of-sync cross-fade timings make the colours flow without repeating
    c.style.setProperty('--dur', (2.4 + i * 0.9).toFixed(2) + 's');
    c.style.setProperty('--delay', (-i * 1.1).toFixed(2) + 's');
    root.appendChild(c);
    return c;
  });
  const sweep = document.createElement('canvas');
  sweep.className = 'glow-sweep';
  root.parentElement.appendChild(sweep);

  let rendered = '';
  function renderAll() {
    const w = window.innerWidth, h = window.innerHeight;
    const key = w + 'x' + h;
    if (key === rendered) return;
    rendered = key;
    frames.forEach((c) => renderBorder(c, w, h));
    renderSweep(sweep, w, h);
  }

  // Pre-render while idle so switching to AI Mode never waits on it
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 200));
  if (document.body.classList.contains('mode-ai')) renderAll();
  else idle(renderAll);

  // Make sure it's ready the moment AI Mode turns on
  new MutationObserver(() => {
    if (document.body.classList.contains('mode-ai')) renderAll();
  }).observe(document.body, { attributes: true, attributeFilter: ['class'] });

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(renderAll, 150);
  });
})();
