// Loaded in <head>, before anything is drawn.
// Browsers (Chrome, Ardia, …) keep keyboard focus in their own address /
// command bar when a new tab opens. Re-loading the page once hands the
// keyboard to the page so the search box can take it. Doing it here, and
// hiding the page meanwhile, means the intro animation only plays once.
(() => {
  'use strict';
  // A per-tab flag stops it from reloading more than once
  const FLAG = 'hwFocusReload';
  let reloaded = false;
  try {
    reloaded = sessionStorage.getItem(FLAG) === '1';
    sessionStorage.removeItem(FLAG);
  } catch {}
  if (reloaded || document.hasFocus()) return;
  try {
    sessionStorage.setItem(FLAG, '1');
  } catch {
    return; // no flag means no loop guard: don't reload at all
  }
  window.hwReloading = true; // the other scripts skip their set-up
  document.documentElement.classList.add('hw-reloading');
  // Keep the `?f`: going to the same address counts as a plain reload and the
  // keyboard stays in the address bar; and Ardia treats the exact New Tab
  // address as its own New Tab page and pulls the keyboard back (tested).
  location.replace(location.pathname + '?f');
})();
