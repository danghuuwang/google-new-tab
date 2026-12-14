// Background styles besides the starfield ("space", stars.js). theme.js picks
// one at random per new tab and sets <html data-bg> early; this draws it.
//   aurora: northern-light ribbons      dots: dot grid lit around the pointer
//   waves:  flowing line waves
(() => {
  'use strict';
  if (window.hwReloading) return; // focus.js is about to reload the page
  const root = document.documentElement;
  const host = document.querySelector('.bg');
  if (!host) return;

  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isLight = () => root.dataset.theme === 'light';
  const isAI = () => document.body.classList.contains('mode-ai');
  // Gemini-ish colours across the screen, for the AI mode tint
  const AI_STOPS = [[66, 133, 244], [155, 114, 203], [217, 101, 112], [242, 166, 90]];
  const aiColor = (f) => {
    const p = Math.min(0.999, Math.max(0, f)) * (AI_STOPS.length - 1);
    const i = Math.floor(p), k = p - i, a = AI_STOPS[i], b = AI_STOPS[i + 1];
    return a.map((v, j) => Math.round(v + (b[j] - v) * k));
  };

  let layer = null;
  let stop = null;
  const mouse = { x: -9999, y: -9999, tx: -9999, ty: -9999 };
  addEventListener('pointermove', (e) => { mouse.tx = e.clientX; mouse.ty = e.clientY; });
  document.addEventListener('pointerleave', () => { mouse.tx = mouse.ty = -9999; });

  // ---------- Canvas helper: sized to the window, redrawn every frame ----------
  function canvasLoop(draw) {
    const c = document.createElement('canvas');
    layer.appendChild(c);
    const ctx = c.getContext('2d');
    let w = 0, h = 0, dpr = 1, raf = 0;
    const size = () => {
      dpr = Math.min(devicePixelRatio || 1, 2);
      w = innerWidth; h = innerHeight;
      c.width = w * dpr; c.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    size();
    addEventListener('resize', size);
    const frame = (t) => {
      mouse.x += (mouse.tx - mouse.x) * 0.12;
      mouse.y += (mouse.ty - mouse.y) * 0.12;
      if (mouse.tx < -9000) { mouse.x = mouse.tx; mouse.y = mouse.ty; }
      ctx.clearRect(0, 0, w, h);
      draw(ctx, w, h, t / 1000);
      if (!still) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); removeEventListener('resize', size); };
  }

  // ---------- Dots: a quiet grid that lights up around the pointer ----------
  function dots() {
    const GAP = 26;
    let ai = isAI() ? 1 : 0;
    return canvasLoop((ctx, w, h, t) => {
      ai += ((isAI() ? 1 : 0) - ai) * 0.05;
      const ink = isLight() ? 20 : 235;
      const base = isLight() ? 0.16 : 0.13;
      const ox = (w % GAP) / 2, oy = (h % GAP) / 2;
      for (let x = ox; x < w; x += GAP) {
        const tint = aiColor(x / w);
        const r0 = Math.round(ink + (tint[0] - ink) * ai);
        const g0 = Math.round(ink + (tint[1] - ink) * ai);
        const b0 = Math.round(ink + (tint[2] - ink) * ai);
        for (let y = oy; y < h; y += GAP) {
          // A slow diagonal swell plus a spotlight under the pointer
          const wave = 0.5 + 0.5 * Math.sin(x * 0.012 + y * 0.009 - t * 0.9);
          const d = Math.hypot(x - mouse.x, y - mouse.y);
          const lit = Math.max(0, 1 - d / 220) ** 2;
          const a = base * (0.55 + 0.6 * wave) + lit * 0.75 + ai * 0.08;
          const r = 0.9 + lit * 1.4 + wave * 0.25;
          ctx.fillStyle = `rgba(${r0},${g0},${b0},${Math.min(1, a)})`;
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    });
  }

  // ---------- Waves: flowing lines across the lower half ----------
  function waves() {
    const LINES = 24;
    let ai = isAI() ? 1 : 0;
    return canvasLoop((ctx, w, h, t) => {
      ai += ((isAI() ? 1 : 0) - ai) * 0.05;
      const ink = isLight() ? '0,0,0' : '255,255,255';
      const grad = ctx.createLinearGradient(0, 0, w, 0);
      AI_STOPS.forEach((c, i) => grad.addColorStop(i / (AI_STOPS.length - 1), `rgb(${c})`));
      ctx.lineWidth = 1;
      const pull = (mouse.x > -9000 ? (mouse.y / h - 0.5) : 0) * 40;
      for (let i = 0; i < LINES; i++) {
        const f = i / (LINES - 1);
        const y0 = h * (0.5 + f * 0.55);
        const amp = 18 + f * 46;
        const alpha = (isLight() ? 0.05 : 0.04) + f * (isLight() ? 0.2 : 0.22);
        ctx.beginPath();
        for (let x = -10; x <= w + 10; x += 10) {
          const u = x / w;
          const y = y0
            + Math.sin(u * 5.2 + t * 0.35 + f * 2.4) * amp
            + Math.sin(u * 11.0 - t * 0.22 + f * 5.1) * amp * 0.35
            - Math.exp(-(((x - mouse.x) / 260) ** 2)) * pull * f;
          x < 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        if (ai > 0.02) {
          ctx.globalAlpha = alpha * ai * 1.6;
          ctx.strokeStyle = grad;
          ctx.stroke();
        }
        if (ai < 0.98) {
          ctx.globalAlpha = 1;
          ctx.strokeStyle = `rgba(${ink},${alpha * (1 - ai)})`;
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
    });
  }

  // ---------- CSS-only style: aurora (newtab.css) ----------
  function cssLayer(name, count) {
    for (let i = 0; i < count; i++) layer.appendChild(document.createElement('i'));
    layer.classList.add(name);
    return null;
  }

  const BUILD = {
    aurora: () => cssLayer('aurora', 4),
    dots,
    waves,
  };

  function show(name) {
    stop?.();
    stop = null;
    layer?.remove();
    layer = null;
    if (root.classList.contains('no-bg')) return; // turned off in the settings
    if (!BUILD[name]) return; // 'space': stars.js and the blobs do it
    layer = document.createElement('div');
    layer.className = 'bg-alt';
    host.appendChild(layer);
    stop = BUILD[name]();
  }

  show(root.dataset.bg);
  // Settings popover (theme.js) switches the background live
  globalThis.hwSetBg = (name) => {
    if (root.dataset.bg === name) return;
    root.dataset.bg = name;
    show(name);
  };
  // ...and turns it off / back on (<html class="no-bg">)
  globalThis.hwRefreshBg = () => show(root.dataset.bg);
})();
