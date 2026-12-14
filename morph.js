// Liquid morph between the Google "G" and the Gemini star.
// Both outlines are resampled into the same number of points; the points then
// flow from one shape to the other in a travelling wave with a watery wobble,
// while the colour layers cross-fade.
(() => {
  'use strict';
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const path = document.getElementById('morph-path');
  const layerG = document.getElementById('layer-g');
  const layerStar = document.getElementById('layer-star');
  if (!path || !layerG || !layerStar) return;

  // Outlines in the logo's 48×48 space
  const G_D =
    'M43.611 20.083H42V20H24v8h11.303c-1.649 4.657-6.08 8-11.303 8-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 12.955 4 4 12.955 4 24s8.955 20 20 20 20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z';
  // Star from the 24×24 icon, mapped to 48×48 by (x * 46/24 + 1)
  const STAR_D_24 = 'M12 0.9A14 14 0 0 0 23.1 12A14 14 0 0 0 12 23.1A14 14 0 0 0 0.9 12A14 14 0 0 0 12 0.9Z';
  const STAR_SCALE = 46 / 24;
  const STAR_STROKE = 1.5 * STAR_SCALE; // rounds the star's tips (round line-join)

  const N = 240;          // points per outline
  const DURATION = 450;   // ms for a full morph (matches the mode switch pill)
  const WAVE = 0.25;      // how far the wave trails behind (fraction of the morph)
  const CX = 24, CY = 24;

  // ---------- Sampling ----------
  const scratch = document.createElementNS(SVG_NS, 'svg');
  scratch.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
  document.body.appendChild(scratch);

  function sample(d, map = (x, y) => [x, y]) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    scratch.appendChild(p);
    const len = p.getTotalLength();
    const pts = [];
    for (let i = 0; i < N; i++) {
      const pt = p.getPointAtLength((len * i) / N);
      pts.push(map(pt.x, pt.y));
    }
    p.remove();
    return pts;
  }

  const signedArea = (pts) =>
    pts.reduce((a, [x, y], i) => {
      const [nx, ny] = pts[(i + 1) % pts.length];
      return a + (x * ny - nx * y);
    }, 0);

  const gPts = sample(G_D);
  let starPts = sample(STAR_D_24, (x, y) => [x * STAR_SCALE + 1, y * STAR_SCALE + 1]);
  scratch.remove();

  // Same winding direction, then rotate the star's point order so each point
  // travels the shortest way
  if (Math.sign(signedArea(gPts)) !== Math.sign(signedArea(starPts))) starPts.reverse();
  let best = 0, bestCost = Infinity;
  for (let k = 0; k < N; k++) {
    let cost = 0;
    for (let i = 0; i < N; i++) {
      const [ax, ay] = gPts[i];
      const [bx, by] = starPts[(i + k) % N];
      cost += (ax - bx) ** 2 + (ay - by) ** 2;
    }
    if (cost < bestCost) { bestCost = cost; best = k; }
  }
  starPts = starPts.map((_, i) => starPts[(i + best) % N]);

  // Each point starts moving a little later depending on its angle around the
  // centre, so the change sweeps around the logo like flowing water
  const delays = gPts.map(([x, y]) => {
    const a = Math.atan2(y - CY, x - CX); // -PI..PI
    return ((a + Math.PI) / (2 * Math.PI)) * WAVE;
  });
  const angles = gPts.map(([x, y], i) => {
    const [sx, sy] = starPts[i];
    return Math.atan2((y + sy) / 2 - CY, (x + sx) / 2 - CX);
  });

  const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
  const smooth = (t) => t * t * (3 - 2 * t);
  const clamp01 = (t) => Math.min(1, Math.max(0, t));

  const STAR_POLY = 'M' + starPts.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L') + 'Z';

  // ---------- Rendering ----------
  const xs = new Float32Array(N), ys = new Float32Array(N);
  const tx = new Float32Array(N), ty = new Float32Array(N);
  let progress = 0; // 0 = G, 1 = star
  let target = 0;
  let raf = 0;
  let last = 0;

  function draw(g, time) {
    if (g <= 0) {
      path.setAttribute('d', G_D);
      path.setAttribute('stroke-width', '0');
    } else if (g >= 1) {
      path.setAttribute('d', STAR_POLY);
      path.setAttribute('stroke-width', STAR_STROKE.toFixed(3));
    } else {
      // Ripple strength peaks halfway through the morph
      const mid = Math.sin(Math.PI * g);
      const amp = 1.2 * mid;
      const phase = time / 160;
      for (let i = 0; i < N; i++) {
        const e = easeInOut(clamp01(g * (1 + WAVE) - delays[i]));
        const [ax, ay] = gPts[i];
        const [bx, by] = starPts[i];
        const wobble = amp * Math.sin(angles[i] * 4 + phase) * Math.sin(Math.PI * e);
        xs[i] = ax + (bx - ax) * e + Math.cos(angles[i]) * wobble;
        ys[i] = ay + (by - ay) * e + Math.sin(angles[i]) * wobble;
      }
      // Surface tension: relax each point toward its neighbours so the
      // in-between shape stays rounded like a drop of liquid
      const k = 0.5 * mid;
      for (let pass = 0; pass < 4; pass++) {
        for (let i = 0; i < N; i++) {
          const p = (i - 1 + N) % N, n = (i + 1) % N;
          tx[i] = xs[i] + k * ((xs[p] + xs[n]) / 2 - xs[i]);
          ty[i] = ys[i] + k * ((ys[p] + ys[n]) / 2 - ys[i]);
        }
        xs.set(tx);
        ys.set(ty);
      }
      // Smooth curve through the points (quadratic segments between midpoints)
      const mx = (i) => ((xs[i] + xs[(i + 1) % N]) / 2).toFixed(2);
      const my = (i) => ((ys[i] + ys[(i + 1) % N]) / 2).toFixed(2);
      let d = `M${mx(N - 1)} ${my(N - 1)}`;
      for (let i = 0; i < N; i++) {
        d += `Q${xs[i].toFixed(2)} ${ys[i].toFixed(2)} ${mx(i)} ${my(i)}`;
      }
      path.setAttribute('d', d + 'Z');
      path.setAttribute('stroke-width', (STAR_STROKE * easeInOut(g)).toFixed(3));
    }
    const mix = smooth(clamp01((g - 0.15) / 0.7));
    layerStar.setAttribute('opacity', mix.toFixed(3));
    layerG.setAttribute('opacity', (1 - mix).toFixed(3));
  }

  function tick(now) {
    const dt = last ? now - last : 16;
    last = now;
    const step = dt / DURATION;
    progress = target > progress ? Math.min(target, progress + step) : Math.max(target, progress - step);
    draw(progress, now);
    if (progress !== target) {
      raf = requestAnimationFrame(tick);
    } else {
      raf = 0;
      last = 0;
    }
  }

  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  window.logoMorph = {
    // Jump straight to a mode (no animation)
    set(mode) {
      cancelAnimationFrame(raf);
      raf = 0;
      last = 0;
      progress = target = mode === 'ai' ? 1 : 0;
      draw(progress, 0);
    },
    // Morph to a mode; reverses smoothly if called mid-morph
    to(mode) {
      target = mode === 'ai' ? 1 : 0;
      if (reduceMotion) return this.set(mode);
      if (!raf) raf = requestAnimationFrame(tick);
    },
  };

  window.logoMorph.set(document.body.classList.contains('mode-ai') ? 'ai' : 'google');
})();
