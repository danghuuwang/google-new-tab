// Appearance settings, from the gear popover in the bottom-right corner.
// Runs in <head> so the page never paints with the wrong theme or background.
// - Theme: Auto (follow the system) or the opposite of the system's theme;
//   the forced one is kept in localStorage 'theme'.
//     <html data-theme="light|dark" data-system="light|dark" data-theme-mode="auto|manual">
// - Background (bg.js): 'random' (a new one per tab, never the last one) or a
//   fixed style; kept in localStorage 'bgPref', the one shown in 'bg'.
// - Effects: the Apple Intelligence-style light and edge glow of AI Mode
//   ('fx-ai'), and the background itself ('show-bg'); '0' turns one off.
//     <html class="no-ai-fx no-bg">
(() => {
  'use strict';
  const root = document.documentElement;
  const query = matchMedia('(prefers-color-scheme: light)');
  const system = () => (query.matches ? 'light' : 'dark');
  const other = (t) => (t === 'light' ? 'dark' : 'light');
  const NAME = { light: 'Sáng', dark: 'Tối' };
  const BG_STYLES = ['space', 'aurora', 'dots', 'waves'];

  const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const set = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} };

  // ---------- Theme ----------
  // A saved theme only means something while it differs from the system's
  function forced() {
    const saved = get('theme');
    if (saved && saved === system()) { set('theme', null); return null; }
    return saved;
  }

  function applyTheme() {
    const sys = system();
    const pick = forced();
    root.dataset.system = sys;
    root.dataset.theme = pick || sys;
    root.dataset.themeMode = pick ? 'manual' : 'auto';
    syncControls();
  }

  // ---------- Background ----------
  const bgPref = () => {
    const p = get('bgPref');
    return BG_STYLES.includes(p) ? p : 'random';
  };
  function startBg() {
    const pref = bgPref();
    let bg = pref;
    if (pref === 'random') {
      const last = get('bg');
      const choices = BG_STYLES.filter((s) => s !== last);
      bg = choices[Math.floor(Math.random() * choices.length)];
    }
    root.dataset.bg = bg;
    set('bg', bg);
  }

  // ---------- Effects ----------
  const FX_CLASS = { 'fx-ai': 'no-ai-fx', 'show-bg': 'no-bg' };
  const fxOn = (k) => get(k) !== '0';
  const applyFx = () => {
    for (const [k, cls] of Object.entries(FX_CLASS)) root.classList.toggle(cls, !fxOn(k));
  };

  // ---------- Popover controls ----------
  function syncControls() {
    const mode = root.dataset.themeMode;
    document.querySelectorAll('[data-theme-pick]').forEach((b) =>
      b.setAttribute('aria-checked', String((b.dataset.themePick === 'auto') === (mode === 'auto'))));
    const otherName = document.querySelector('.seg .other-name');
    if (otherName) otherName.textContent = NAME[other(system())];
    const auto = document.querySelector('[data-theme-pick="auto"]');
    if (auto) auto.title = `Theo hệ thống (đang ${NAME[system()].toLowerCase()})`;
    const pref = bgPref();
    document.querySelectorAll('[data-bg-pick]').forEach((b) =>
      b.setAttribute('aria-checked', String(b.dataset.bgPick === pref)));
    document.querySelectorAll('[data-fx]').forEach((b) =>
      b.setAttribute('aria-checked', String(fxOn(b.dataset.fx))));
    document.querySelector('.bg-fold')?.toggleAttribute('inert', !fxOn('show-bg')); // folded away: not tabbable
  }

  // The new theme spreads out from the clicked control as a growing circle
  function switchTheme(from) {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!document.startViewTransition || still) return applyTheme();
    const r = from.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    const vt = document.startViewTransition(applyTheme);
    vt.ready.then(() => {
      root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 650, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', pseudoElement: '::view-transition-new(root)' },
      );
    }).catch(() => {});
  }

  applyTheme();
  query.addEventListener('change', applyTheme);
  startBg();
  applyFx();

  document.addEventListener('DOMContentLoaded', () => {
    const box = document.getElementById('settings');
    const btn = document.getElementById('settings-btn');
    if (!box || !btn) return;
    syncControls();

    const toggle = (open = !box.classList.contains('open')) => {
      box.classList.toggle('open', open);
      btn.setAttribute('aria-expanded', String(open));
    };
    btn.addEventListener('click', () => toggle());
    // Close on a click elsewhere or Escape
    document.addEventListener('pointerdown', (e) => {
      if (box.classList.contains('open') && !box.contains(e.target)) toggle(false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && box.classList.contains('open')) {
        toggle(false);
        btn.focus();
        e.stopPropagation();
      }
    }, true);

    document.querySelectorAll('[data-theme-pick]').forEach((b) =>
      b.addEventListener('click', () => {
        const want = b.dataset.themePick === 'auto' ? null : other(system());
        if ((forced() || null) === want) return;
        set('theme', want);
        switchTheme(b);
      }));

    document.querySelectorAll('[data-bg-pick]').forEach((b) =>
      b.addEventListener('click', () => {
        const pick = b.dataset.bgPick;
        set('bgPref', pick === 'random' ? null : pick);
        if (pick !== 'random') {
          set('bg', pick);
          globalThis.hwSetBg?.(pick);
        }
        syncControls();
      }));

    document.querySelectorAll('[data-fx]').forEach((b) =>
      b.addEventListener('click', () => {
        const k = b.dataset.fx;
        set(k, fxOn(k) ? '0' : null);
        applyFx();
        syncControls();
        if (k === 'show-bg') globalThis.hwRefreshBg?.();
      }));
  });
})();
