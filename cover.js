// AI Mode handoff, both sides of the navigation:
// - new tab: newtab.js springs the real Gemini logo and the real search text
//   to the centre; hwCover({ mode: 'frames' }) only adds the edge glow on top.
// - Google AI Mode (content-ai.js): hwCover() repeats that final frame, with
//   the logo and text where the new tab measured them, while the question is
//   submitted, then dissolves into the page.
// Returns { t0, setText(text, at), remove() }. at.theme picks light / dark.
(() => {
  'use strict';

  const EASE_OUT = 'cubic-bezier(.22,1,.36,1)';
  const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
  const ring = (cls) => `<div class="frame ${cls}"><div class="m"><i></i></div></div>`;

  // The new tab logo's star (layer-star in newtab.html), in its 48×48 box
  const STAR = `<svg viewBox="0 0 48 48" aria-hidden="true"><defs>
    <mask id="gm" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
      <path d="M12 0.9A14 14 0 0 0 23.1 12A14 14 0 0 0 12 23.1A14 14 0 0 0 0.9 12A14 14 0 0 0 12 0.9Z" fill="#fff" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></mask>
    <radialGradient id="gr" cx="0.32" cy="0.16" r="0.36"><stop offset="0" stop-color="#f94543"/><stop offset="0.45" stop-color="#f94543" stop-opacity="0.75"/><stop offset="1" stop-color="#f94543" stop-opacity="0"/></radialGradient>
    <radialGradient id="gy" cx="0.06" cy="0.5" r="0.4"><stop offset="0" stop-color="#fbc200"/><stop offset="0.55" stop-color="#f3c214" stop-opacity="0.85"/><stop offset="1" stop-color="#f3c214" stop-opacity="0"/></radialGradient>
    <radialGradient id="go" cx="0.2" cy="0.36" r="0.25"><stop offset="0" stop-color="#f08a2a" stop-opacity="0.8"/><stop offset="1" stop-color="#f08a2a" stop-opacity="0"/></radialGradient>
    <radialGradient id="gg" cx="0.47" cy="0.94" r="0.48"><stop offset="0" stop-color="#14b866"/><stop offset="0.5" stop-color="#2fbf62" stop-opacity="0.85"/><stop offset="1" stop-color="#2fbf62" stop-opacity="0"/></radialGradient>
    <radialGradient id="gl" cx="0.28" cy="0.64" r="0.26"><stop offset="0" stop-color="#9ed147"/><stop offset="1" stop-color="#9ed147" stop-opacity="0"/></radialGradient>
    <linearGradient id="gb" x1="0" y1="0" x2="1" y2="0"><stop offset="0.35" stop-color="#3186ff"/><stop offset="1" stop-color="#4c94ff"/></linearGradient>
    </defs><g transform="translate(1 1) scale(1.916667)"><g mask="url(#gm)">
    <rect width="24" height="24" fill="url(#gb)"/><rect width="24" height="24" fill="url(#gg)"/>
    <rect width="24" height="24" fill="url(#gl)"/><rect width="24" height="24" fill="url(#gy)"/>
    <rect width="24" height="24" fill="url(#go)"/><rect width="24" height="24" fill="url(#gr)"/></g></g></svg>`;

  const CSS = `
    :host { all: initial; }
    .wrap {
      position: fixed; inset: 0; overflow: hidden; pointer-events: none;
      background: #121212; color: #ececec; font-family: ${FONT};
      -webkit-font-smoothing: antialiased;
      transition: opacity .45s ease .1s;
    }
    .frames-only { background: transparent; }
    /* Light theme, matching the new tab's */
    .wrap.light { background: #f6f6f7; color: #1f1f1f; }
    .wrap.light.frames-only { background: transparent; }
    .light .txt { background-image: linear-gradient(100deg, #1f1f1f 0 38%, #3c4043 44%, #9334e6 50%, #1a73e8 56%, #1f1f1f 62% 100%); }
    .light .f2 { --o: .7; }
    .light .f3 { --o: .4; }
    .frames-only .logo, .frames-only .txt { display: none; }
    .instant, .instant * { transition: none !important; }

    /* Same look as the new tab's .gem in AI mode, and its .gem-glow */
    .logo { position: absolute; }
    .logo svg { position: relative; display: block; width: 100%; height: 100%; overflow: visible;
      filter: drop-shadow(0 8px 26px rgba(120,110,255,.45)) saturate(1.15) brightness(1.05); }
    .logo .glow {
      position: absolute; inset: -52%; border-radius: 50%;
      background:
        radial-gradient(circle at 50% 30%, rgba(255,70,65,.16), transparent 45%),
        radial-gradient(circle at 25% 55%, rgba(255,212,0,.12), transparent 45%),
        radial-gradient(circle at 50% 75%, rgba(0,185,92,.13), transparent 45%),
        radial-gradient(circle at 70% 50%, rgba(49,134,255,.22), transparent 50%);
      filter: blur(14px); animation: breathe 5s ease-in-out infinite;
    }
    .txt {
      position: absolute; white-space: nowrap; overflow: hidden; line-height: 1.25;
      background: linear-gradient(100deg, #ececec 0 38%, #fff 44%, #c58af9 50%, #8ab4f8 56%, #ececec 62% 100%);
      background-size: 260% 100%; background-position: 100% 0;
      -webkit-background-clip: text; background-clip: text; color: transparent;
      animation: shimmer 1.5s linear .3s infinite;
    }

    /* Edge glow */
    .frame { position: absolute; inset: 0; opacity: 0; transition: opacity .6s ease; }
    .on .frame { opacity: var(--o); }
    .frame .m {
      position: absolute; inset: 0; overflow: hidden; padding: var(--t);
      -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
      -webkit-mask-composite: xor;
    }
    .frame i {
      position: absolute; left: 50%; top: 50%;
      width: 200vmax; height: 200vmax; margin: -100vmax 0 0 -100vmax;
      background: conic-gradient(#4285f4, #9b72cb, #d96570, #f2a65a, #4285f4);
      animation: spin 3.2s linear infinite;
    }
    .f1 { --t: 3px; --o: 1; }
    .f2 { --t: 18px; --o: .9; filter: blur(16px); }
    .f3 { --t: 70px; --o: .55; filter: blur(56px); }
    .f3 i { animation-duration: 4.6s; animation-direction: reverse; }

    /* Exit: logo and text swell and dissolve, the glow lets go */
    .out { opacity: 0; }
    .out .logo, .out .txt {
      transition: transform .45s ${EASE_OUT}, opacity .35s ease, filter .45s ease;
      opacity: 0; filter: blur(10px);
    }
    .out .logo { transform: scale(1.3); }
    .out .txt { opacity: 0; translate: 0 -4px; }
    .out .frame { opacity: 0; transition: opacity .35s ease; }
    .no-fx .frame { display: none; }

    @keyframes spin { to { transform: rotate(1turn); } }
    @keyframes breathe { 0%, 100% { scale: .9; } 50% { scale: 1.1; } }
    @keyframes shimmer { from { background-position: 100% 0; } to { background-position: -60% 0; } }
    @media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
  `;

  // Where the new tab puts the logo and the text (newtab.js uses the same numbers)
  const layout = () => ({
    logo: { cx: innerWidth / 2, cy: innerHeight / 2 - 40, size: 90 },
    text: { cy: innerHeight / 2 + 42, size: 22 },
  });

  // theme: the new tab's (data-theme); until it is known, the system's
  const systemTheme = () => (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');

  globalThis.hwCover = function hwCover({ mode = 'settled', safety = 9000, theme = systemTheme() } = {}) {
    const host = document.createElement('hw-ai-cover');
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:block;pointer-events:none';
    const root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `<style>${CSS}</style><div class="wrap">${ring('f3')}${ring('f2')}${ring('f1')}
      <div class="logo"><div class="glow"></div>${STAR}</div><div class="txt"></div></div>`;
    document.documentElement.appendChild(host);
    const wrap = root.querySelector('.wrap');
    const logo = root.querySelector('.logo');
    const txt = root.querySelector('.txt');
    const t0 = Date.now();
    wrap.classList.toggle('light', theme === 'light');

    if (mode === 'frames') {
      wrap.classList.add('frames-only');
      requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.add('on')));
    } else {
      // The final frame straight away; transitions back on for the exit
      wrap.classList.add('on', 'instant');
      requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.remove('instant')));
      const { logo: l } = layout();
      place(logo, { x: l.cx - l.size / 2, y: l.cy - l.size / 2, w: l.size, h: l.size });
    }

    function place(el, r) {
      Object.assign(el.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' });
    }

    const timer = safety ? setTimeout(() => remove(), safety) : 0;
    let gone = false;
    function remove() {
      if (gone) return;
      gone = true;
      clearTimeout(timer);
      wrap.classList.add('out');
      setTimeout(() => host.remove(), 600);
    }

    return {
      t0,
      // at: what the new tab measured on its last frame ({ t0, vw, vh, logo, text })
      setText(text, at) {
        txt.textContent = text;
        if (at?.theme) wrap.classList.toggle('light', at.theme === 'light');
        wrap.classList.toggle('no-fx', !!at?.noFx); // effects turned off in the new tab's settings
        const fits = at && Math.abs(at.vw - innerWidth) < 2 && Math.abs(at.vh - innerHeight) < 2;
        if (fits) {
          place(logo, at.logo);
          // Scaled like the new tab scales its input, so the glyphs match exactly
          const t = at.text;
          Object.assign(txt.style, {
            left: t.x + 'px', top: t.y + 'px', width: t.w + 'px', height: t.h + 'px',
            fontSize: t.size + 'px', lineHeight: t.h + 'px',
            transformOrigin: '0 0', transform: `scale(${t.s})`,
          });
        } else {
          const { text: t } = layout();
          txt.style.fontSize = t.size + 'px';
          txt.style.maxWidth = '86vw';
          txt.style.top = t.cy - t.size * 0.625 + 'px';
          txt.style.left = Math.max(innerWidth * 0.07, (innerWidth - txt.scrollWidth) / 2) + 'px';
        }
        // Keep the edge glow turning from where the new tab left it
        if (at?.t0) {
          const ago = (Date.now() - at.t0) / 1000;
          for (const [sel, dur] of [['.f1 i', 3.2], ['.f2 i', 3.2], ['.f3 i', 4.6]]) {
            root.querySelector(sel).style.animationDelay = `${-(ago % dur)}s`;
          }
        }
      },
      remove,
    };
  };
})();
