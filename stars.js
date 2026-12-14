// Animated starfield: twinkling, slowly drifting particles with mouse
// parallax and the occasional shooting star. Tints to Gemini colours in AI Mode.
(() => {
  'use strict';
  if (window.hwReloading) return; // focus.js is about to reload the page
  const canvas = document.getElementById('stars');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Light theme (data-theme from theme.js): dark specks instead of white stars
  let base = 235, dim = 1;
  const applyTheme = () => {
    const light = document.documentElement.dataset.theme === 'light';
    base = light ? 30 : 235;
    dim = light ? 0.8 : 1;
  };
  applyTheme();
  new MutationObserver(applyTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  const AI_COLORS = [
    [138, 180, 248], // blue
    [197, 138, 249], // purple
    [242, 139, 130], // red
    [253, 214, 99],  // yellow
    [129, 201, 149], // green
  ];

  let w = 0, h = 0, dpr = 1;
  let stars = [];
  let meteors = [];
  let aiMix = document.body.classList.contains('mode-ai') ? 1 : 0;
  let typingBoost = 0;
  const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
  let nextMeteor = performance.now() + 3000;

  function makeStar() {
    const z = Math.random() ** 1.6 * 0.85 + 0.15; // depth: most stars far away
    return {
      x: Math.random() * w,
      y: Math.random() * h,
      z,
      r: 0.35 + z * 1.15,
      vx: (Math.random() - 0.5) * 0.04 * z,
      vy: -(0.02 + Math.random() * 0.06) * z,
      phase: Math.random() * Math.PI * 2,
      speed: 0.6 + Math.random() * 1.8,
      color: AI_COLORS[(Math.random() * AI_COLORS.length) | 0],
    };
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const target = Math.min(260, Math.round((w * h) / 7000));
    while (stars.length < target) stars.push(makeStar());
    stars.length = target;
  }

  function spawnMeteor() {
    const fromLeft = Math.random() < 0.5;
    meteors.push({
      x: fromLeft ? Math.random() * w * 0.5 : w * 0.5 + Math.random() * w * 0.5,
      y: Math.random() * h * 0.35,
      vx: (fromLeft ? 1 : -1) * (5 + Math.random() * 3),
      vy: 2 + Math.random() * 1.5,
      life: 1,
    });
  }

  let paused = false;
  function draw(t) {
    // Another background style is picked (bg.js), or none: idle until it comes back
    const root = document.documentElement;
    if ((root.dataset.bg && root.dataset.bg !== 'space') || root.classList.contains('no-bg')) {
      if (!paused) { ctx.clearRect(0, 0, w, h); paused = true; }
      if (!reduceMotion) requestAnimationFrame(draw);
      return;
    }
    paused = false;
    // Ease toward the current mode / typing state
    const wantAi = document.body.classList.contains('mode-ai') ? 1 : 0;
    aiMix += (wantAi - aiMix) * 0.04;
    const wantBoost = document.body.classList.contains('typing') ? 1 : 0;
    typingBoost += (wantBoost - typingBoost) * 0.05;

    mouse.x += (mouse.tx - mouse.x) * 0.05;
    mouse.y += (mouse.ty - mouse.y) * 0.05;

    ctx.clearRect(0, 0, w, h);
    const time = t / 1000;

    for (const s of stars) {
      if (!reduceMotion) {
        s.x += s.vx * (1 + typingBoost * 2);
        s.y += s.vy * (1 + typingBoost * 2);
        if (s.y < -4) { s.y = h + 4; s.x = Math.random() * w; }
        if (s.x < -4) s.x = w + 4;
        if (s.x > w + 4) s.x = -4;
      }

      const twinkle = 0.55 + 0.45 * Math.sin(time * s.speed + s.phase);
      const alpha = (0.15 + 0.6 * s.z) * twinkle * dim;
      // Parallax: near stars move more with the mouse
      const px = s.x - mouse.x * 18 * s.z;
      const py = s.y - mouse.y * 18 * s.z;

      const [cr, cg, cb] = s.color;
      const r = Math.round(base + (cr - base) * aiMix);
      const g = Math.round(base + (cg - base) * aiMix);
      const b = Math.round(base + (cb - base) * aiMix);

      ctx.beginPath();
      ctx.fillStyle = `rgba(${r},${g},${b},${alpha})`;
      ctx.arc(px, py, s.r, 0, Math.PI * 2);
      ctx.fill();

      // Soft halo on the brightest, nearest stars
      if (s.z > 0.75 && twinkle > 0.85) {
        ctx.beginPath();
        ctx.fillStyle = `rgba(${r},${g},${b},${alpha * 0.12})`;
        ctx.arc(px, py, s.r * 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Shooting stars
    if (!reduceMotion && t > nextMeteor) {
      spawnMeteor();
      nextMeteor = t + 6000 + Math.random() * 9000;
    }
    for (const m of meteors) {
      m.x += m.vx;
      m.y += m.vy;
      m.life -= 0.012;
      const tailX = m.x - m.vx * 14;
      const tailY = m.y - m.vy * 14;
      const grad = ctx.createLinearGradient(m.x, m.y, tailX, tailY);
      const head = aiMix > 0.5 ? '197,138,249' : `${base},${base},${base}`;
      grad.addColorStop(0, `rgba(${head},${0.7 * m.life})`);
      grad.addColorStop(1, `rgba(${head},0)`);
      ctx.strokeStyle = grad;
      ctx.lineWidth = 1.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(m.x, m.y);
      ctx.lineTo(tailX, tailY);
      ctx.stroke();
    }
    meteors = meteors.filter((m) => m.life > 0);

    if (!reduceMotion) requestAnimationFrame(draw);
  }

  window.addEventListener('resize', resize);
  window.addEventListener('mousemove', (e) => {
    mouse.tx = e.clientX / w - 0.5;
    mouse.ty = e.clientY / h - 0.5;
  });

  resize();
  requestAnimationFrame(draw);
})();
