// Under the search box: the weather right now, then the recently visited
// sites in a row that scrolls sideways (no scrollbar).
(() => {
  if (document.documentElement.classList.contains('hw-reloading')) return;

  const $home = document.getElementById('home');
  const $wx = document.getElementById('weather');
  const $recent = document.getElementById('recent');
  if (!$home) return;

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const getJSON = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const setJSON = (k, v) => localStorage.setItem(k, JSON.stringify(v));

  // ---------- Weather ----------
  // Location from the browser (no prompt: the extension holds the
  // geolocation permission), else roughly from the IP address. Coordinates
  // are rounded to ~1 km before they go to the weather and place services.
  // Open-Meteo: weather, no key. BigDataCloud: place name, no key.
  const WX_FRESH = 20 * 60e3; // refetch after 20 minutes
  const WX_SHOW = 6 * 3600e3; // a cached reading older than this isn't shown

  const ICONS = {
    sun: '<g class="wx-sun"><circle cx="16" cy="16" r="6"/><path d="M16 3.5v3M16 25.5v3M3.5 16h3M25.5 16h3M7.2 7.2l2.1 2.1M22.7 22.7l2.1 2.1M7.2 24.8l2.1-2.1M22.7 9.3l2.1-2.1"/></g>',
    moon: '<path class="wx-moon" d="M21.5 20.5A9 9 0 0 1 12.4 7a9 9 0 1 0 12.2 12.3 9 9 0 0 1-3.1 1.2z"/>',
    sunSmall: '<g class="wx-sun"><circle cx="11" cy="11" r="4.5"/><path d="M11 2.5v2M11 17.5v2M2.5 11h2M17.5 11h2M5 5l1.4 1.4M15.6 15.6L17 17M5 17l1.4-1.4M15.6 6.4L17 5"/></g>',
    moonSmall: '<path class="wx-moon" d="M15 14.5A6.5 6.5 0 0 1 8.6 5a6.5 6.5 0 1 0 8.8 8.8 6.5 6.5 0 0 1-2.4.7z"/>',
    cloud: '<path class="wx-cloud" d="M10 26h14a5.5 5.5 0 0 0 .6-11A7.5 7.5 0 0 0 10.2 13 6.5 6.5 0 0 0 10 26z"/>',
    cloudHigh: '<path class="wx-cloud" d="M10 22h14a5.5 5.5 0 0 0 .6-11A7.5 7.5 0 0 0 10.2 9 6.5 6.5 0 0 0 10 22z"/>',
    rain: '<path class="wx-rain" d="M12 25l-1.5 4M17 25l-1.5 4M22 25l-1.5 4"/>',
    drizzle: '<path class="wx-rain" d="M12 25.5l-.8 2M17 25.5l-.8 2M22 25.5l-.8 2"/>',
    snow: '<g class="wx-snow"><circle cx="12" cy="27" r="1.2"/><circle cx="17" cy="29" r="1.2"/><circle cx="22" cy="27" r="1.2"/></g>',
    bolt: '<path class="wx-bolt" d="M17.5 22l-3 5h3.5l-2 4.5 5.5-6.5h-3.5l2-3z"/>',
    fog: '<path class="wx-fog" d="M6 14h20M8 19h16M6 24h20"/>',
  };
  function icon(code, day) {
    const sky = day ? ICONS.sunSmall : ICONS.moonSmall;
    let g;
    if (code === 0) g = day ? ICONS.sun : ICONS.moon;
    else if (code <= 2) g = sky + ICONS.cloud;
    else if (code === 3) g = ICONS.cloud;
    else if (code <= 48) g = ICONS.fog;
    else if (code <= 57) g = ICONS.cloudHigh + ICONS.drizzle;
    else if (code <= 67 || (code >= 80 && code <= 82)) g = ICONS.cloudHigh + ICONS.rain;
    else if (code <= 77 || code === 85 || code === 86) g = ICONS.cloudHigh + ICONS.snow;
    else g = ICONS.cloudHigh + ICONS.bolt;
    return `<svg class="wx-icon" viewBox="0 0 32 32" aria-hidden="true">${g}</svg>`;
  }
  function describe(code) {
    if (code === 0) return 'Trời quang';
    if (code === 1) return 'Quang đãng';
    if (code === 2) return 'Có mây';
    if (code === 3) return 'Nhiều mây';
    if (code <= 48) return 'Sương mù';
    if (code <= 57) return 'Mưa phùn';
    if (code === 65 || code === 67) return 'Mưa to';
    if (code <= 67) return 'Mưa';
    if (code <= 77) return 'Tuyết';
    if (code <= 82) return 'Mưa rào';
    if (code <= 86) return 'Mưa tuyết';
    return 'Dông';
  }

  // ---------- Moving sky inside the weather card ----------
  // One look per kind of weather, drawn with a few positioned elements that
  // CSS animates (newtab.css, "Weather effects")
  function sky(code, day) {
    if (code <= 1) return day ? 'clear-day' : 'clear-night';
    if (code === 2) return day ? 'partly' : 'clear-night';
    if (code === 3) return 'cloudy';
    if (code <= 48) return 'fog';
    if (code <= 67 || (code >= 80 && code <= 82)) return 'rain';
    if (code <= 77 || code === 85 || code === 86) return 'snow';
    return 'storm';
  }
  const rnd = (a, b) => (a + Math.random() * (b - a)).toFixed(2);
  const many = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('');
  const vars = (o) => Object.entries(o).map(([k, v]) => `--${k}:${v}`).join(';');
  function effects(kind) {
    const clouds = (n, op) => many(n, () => `<i class="cloud" style="${vars({ w: rnd(60, 110) + 'px', y: rnd(-10, 40) + 'px', s: rnd(16, 26) + 's', d: -rnd(0, 26) + 's' })};opacity:${op}"></i>`);
    const drops = (n, h, a, b) => many(n, () => `<i class="drop" style="${vars({ x: rnd(0, 105) + '%', h: h + 'px', s: rnd(a, b) + 's', d: -rnd(0, 2) + 's' })}"></i>`);
    switch (kind) {
      case 'clear-day':
        return many(3, (i) => `<i class="beam" style="${vars({ x: 20 + i * 30 + '%', w: rnd(16, 30) + 'px', s: rnd(6, 9) + 's', d: -rnd(0, 6) + 's' })}"></i>`)
          + '<i class="glow"></i>'
          + many(7, () => `<i class="mote" style="${vars({ x: rnd(5, 95) + '%', z: rnd(1.5, 3) + 'px', s: rnd(4, 7) + 's', d: -rnd(0, 7) + 's' })}"></i>`);
      case 'partly': return '<i class="glow"></i>' + clouds(2, 0.9);
      case 'cloudy': return clouds(4, 1);
      case 'rain': return clouds(2, 0.6) + drops(18, 14, 0.7, 1.1);
      case 'storm': return clouds(2, 0.8) + drops(22, 16, 0.5, 0.8) + '<i class="flash"></i>';
      case 'snow': return many(16, () => `<i class="flake" style="${vars({ x: rnd(0, 100) + '%', z: rnd(2, 4.5) + 'px', s: rnd(4, 7) + 's', d: -rnd(0, 6) + 's' })}"></i>`);
      case 'fog': return many(3, (i) => `<i class="band" style="${vars({ y: 10 + i * 20 + 'px', s: rnd(5, 8) + 's', d: -rnd(0, 5) + 's' })}"></i>`);
      case 'clear-night': return many(12, () => `<i class="star" style="${vars({ x: rnd(30, 98) + '%', y: rnd(8, 88) + '%', z: rnd(1.2, 2.4) + 'px', s: rnd(1.2, 3) + 's', d: -rnd(0, 3) + 's' })}"></i>`);
    }
    return '';
  }

  // ---------- What shows: settings toggles ----------
  const shown = (name) => localStorage.getItem('show-' + name) !== '0';
  let hasWeather = false;
  let hasRecent = false;
  // A part shows only when it is switched on and has something to show; the
  // recent sites move up to the start when the weather isn't there
  function layout() {
    $wx.hidden = !(shown('weather') && hasWeather);
    $recent.hidden = !(shown('recent') && hasRecent);
    $home.hidden = $wx.hidden && $recent.hidden;
    if (!$recent.hidden) edges();
  }

  function renderWeather(w) {
    if (!w) return;
    const t = Math.round(w.temp);
    // Big temperature; condition over city and the day's high / low
    const city = (w.place || '').split(',')[0].trim();
    const sub = [city, `C ${Math.round(w.max)}° T ${Math.round(w.min)}°`].filter(Boolean).join(' · ');
    const kind = sky(w.code, w.day);
    $wx.dataset.wx = kind;
    $wx.innerHTML = `
      <span class="fx" aria-hidden="true">${effects(kind)}</span>
      ${icon(w.code, w.day)}
      <span class="wx-temp">${t}°</span>
      <span class="wx-col">
        <span class="wx-desc">${esc(describe(w.code))}</span>
        <span class="wx-sub">${esc(sub)}</span>
      </span>`;
    $wx.title = [w.place, `Cao ${Math.round(w.max)}° · Thấp ${Math.round(w.min)}°`, `Cảm giác như ${Math.round(w.feels)}°`]
      .filter(Boolean).join('\n');
    $wx.dataset.query = `thời tiết ${city}`.trim();
    hasWeather = true;
    layout();
    showLocation(w);
  }

  // ---------- Where: a city picked in settings, else GPS, else the IP ----------
  // GPS needs macOS Location Services for the browser; without it the
  // request never answers, so it is given 6 seconds.
  function gpsPosition() {
    return new Promise((resolve) => {
      if (!navigator.geolocation) return resolve(null);
      navigator.geolocation.getCurrentPosition(
        (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, src: 'gps' }),
        () => resolve(null),
        { maximumAge: 30 * 60e3, timeout: 6000 },
      );
    });
  }
  async function ipPosition() {
    try {
      const r = await fetch('https://get.geojs.io/v1/ip/geo.json');
      const j = await r.json();
      return { lat: +j.latitude, lon: +j.longitude, place: j.city, src: 'ip' };
    } catch { return null; }
  }
  async function locate() {
    const picked = getJSON('wxCity');
    if (picked) return { ...picked, src: 'manual' };
    // Ask the IP at the same time only if GPS didn't answer last time
    const ip = getJSON('wx')?.src === 'gps' ? null : ipPosition();
    return (await gpsPosition()) || (await (ip || ipPosition()));
  }
  async function placeName(lat, lon) {
    try {
      const r = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=vi`);
      const j = await r.json();
      return [j.city || j.locality, j.countryName].filter(Boolean).join(', ');
    } catch { return ''; }
  }

  // The latest call wins: picking a city while GPS is still being waited
  // for must not be overwritten by that older answer
  let generation = 0;
  function refreshWeather() {
    const mine = ++generation;
    return (async () => {
      const pos = await locate();
      if (mine !== generation) return;
      if (!pos) return showLocation(null);
      const lat = Math.round(pos.lat * 100) / 100, lon = Math.round(pos.lon * 100) / 100;
      const r = await fetch('https://api.open-meteo.com/v1/forecast?' + new URLSearchParams({
        latitude: lat, longitude: lon, timezone: 'auto', forecast_days: 1,
        current: 'temperature_2m,apparent_temperature,weather_code,is_day',
        daily: 'temperature_2m_max,temperature_2m_min',
      }));
      if (!r.ok) return;
      const j = await r.json();
      if (mine !== generation) return;
      // The place name only changes when the location does
      const old = getJSON('wx');
      const samePlace = old && old.src === pos.src && Math.abs(old.lat - lat) < 0.05 && Math.abs(old.lon - lon) < 0.05 && old.place;
      const place = pos.src === 'manual' ? pos.name : samePlace ? old.place : (await placeName(lat, lon)) || pos.place || '';
      const w = {
        ts: Date.now(), lat, lon, place, src: pos.src,
        temp: j.current.temperature_2m, feels: j.current.apparent_temperature,
        code: j.current.weather_code, day: !!j.current.is_day,
        max: j.daily.temperature_2m_max[0], min: j.daily.temperature_2m_min[0],
      };
      if (mine !== generation) return;
      setJSON('wx', w);
      renderWeather(w);
    })().catch(() => {});
  }

  $wx.addEventListener('click', () => globalThis.hwGo?.('google', $wx.dataset.query || 'thời tiết'));

  // ---------- Settings: toggles and the weather's location ----------
  const $rows = document.querySelectorAll('.set-row[data-show]');
  const $loc = document.getElementById('set-loc');
  const $locName = document.getElementById('loc-name');
  const $locSrc = document.getElementById('loc-src');
  const $locAuto = document.getElementById('loc-auto');
  const $locInput = document.getElementById('loc-input');
  const $locHint = document.getElementById('loc-hint');
  const SRC = { gps: '· GPS', ip: '· gần đúng theo IP', manual: '· tự chọn' };

  function showLocation(w) {
    if (!$locName) return;
    $locName.textContent = w ? w.place || 'Không rõ tên' : 'Chưa lấy được vị trí';
    $locSrc.textContent = w ? SRC[w.src] || '' : '';
    $locAuto.hidden = !getJSON('wxCity');
    $locHint.hidden = !(w && w.src === 'ip');
    if (w?.src === 'ip') {
      $locHint.textContent = 'Để lấy đúng vị trí, bật Location Services cho Ardia trong Cài đặt hệ thống › Quyền riêng tư & Bảo mật, hoặc nhập thành phố ở trên.';
    }
  }
  function syncRows() {
    $rows.forEach((b) => b.setAttribute('aria-checked', String(shown(b.dataset.show))));
    if ($loc) $loc.hidden = !shown('weather');
  }
  $rows.forEach((b) => b.addEventListener('click', () => {
    const name = b.dataset.show;
    localStorage.setItem('show-' + name, shown(name) ? '0' : '1');
    syncRows();
    layout();
    // Turned on with nothing to show yet: fetch it now
    if (name === 'weather' && shown('weather') && !hasWeather) refreshWeather();
    if (name === 'recent' && shown('recent') && !hasRecent) renderRecent();
  }));

  // Pick a city: Open-Meteo's place search, first match
  $locInput?.addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    const q = $locInput.value.trim();
    if (!q) return;
    $locHint.hidden = false;
    $locHint.textContent = `Đang tìm “${q}”…`;
    try {
      const r = await fetch('https://geocoding-api.open-meteo.com/v1/search?' + new URLSearchParams({ name: q, count: 1, language: 'vi', format: 'json' }));
      const hit = (await r.json()).results?.[0];
      if (!hit) {
        $locHint.textContent = `Không tìm thấy “${q}”. Thử tên khác, ví dụ “Hội An”.`;
        return;
      }
      setJSON('wxCity', { name: [hit.name, hit.country].filter(Boolean).join(', '), lat: hit.latitude, lon: hit.longitude });
      $locInput.value = '';
      $locHint.hidden = true;
      await refreshWeather();
    } catch {
      $locHint.textContent = 'Không tìm được lúc này, thử lại sau.';
    }
  });
  $locAuto?.addEventListener('click', () => {
    localStorage.removeItem('wxCity');
    $locAuto.hidden = true;
    $locName.textContent = 'Đang lấy vị trí…';
    $locSrc.textContent = '';
    refreshWeather();
  });

  syncRows();
  const cached = getJSON('wx');
  if (cached && Date.now() - cached.ts < WX_SHOW) renderWeather(cached);
  else showLocation(null);
  if (shown('weather') && (!cached || Date.now() - cached.ts > WX_FRESH)) refreshWeather();

  // ---------- Recently visited ----------
  // Three kinds of card: a site (its icon, page title and domain), a Google
  // search and an AI Mode question (the logo, what was asked). One card per
  // site, its latest page; one per search.
  const SKIP_URL = /^(chrome|chrome-extension|edge|about|ardia|dia|file|view-source|data):|^https?:\/\/(www\.)?google\.[a-z.]+\/url\b/i;
  const GOOGLE_SEARCH = /^https?:\/\/(www\.)?google\.[a-z.]+\/search\b/i;
  const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
  const favUrl = (u) => chrome.runtime.getURL(`/_favicon/?pageUrl=${encodeURIComponent(u)}&size=32`);

  function classify(h) {
    if (GOOGLE_SEARCH.test(h.url)) {
      const p = new URL(h.url).searchParams;
      const q = (p.get('q') || '').trim();
      if (!q) return null; // the empty AI Mode page before the question is typed
      const kind = p.get('udm') === '50' ? 'ai' : 'google';
      return { kind, key: kind + ':' + q.toLowerCase(), url: h.url, title: q, time: h.lastVisitTime };
    }
    const host = hostOf(h.url);
    if (!host) return null;
    return { kind: 'site', key: 'site:' + host, url: h.url, title: h.title || host, sub: host, time: h.lastVisitTime };
  }

  const CARD_ICON = {
    google: '<svg class="site-logo" aria-hidden="true"><use href="#glogo" /></svg>',
    ai: '<svg class="site-logo" aria-hidden="true"><use href="#gemini" /></svg>',
  };
  const CARD_SUB = { google: 'Google', ai: 'AI Mode' };

  // "vừa xong", "5 phút", "2 giờ", "hôm qua", "3 ngày", then the date
  function ago(t) {
    if (!t) return '';
    const min = Math.floor((Date.now() - t) / 60000);
    if (min < 1) return 'vừa xong';
    if (min < 60) return `${min} phút`;
    if (min < 24 * 60) return `${Math.floor(min / 60)} giờ`;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const days = Math.ceil((today - t) / 86400000);
    if (days <= 1) return 'hôm qua';
    if (days < 7) return `${days} ngày`;
    const d = new Date(t);
    return `${d.getDate()}/${d.getMonth() + 1}`;
  }

  // Each mode shows its own history: Google mode the sites and Google
  // searches, AI Mode the questions asked there
  let allItems = [];
  let shownMode = null;
  const currentMode = () => (document.body.classList.contains('mode-ai') ? 'ai' : 'google');
  const forMode = (mode) => allItems.filter((it) => (mode === 'ai' ? it.kind === 'ai' : it.kind !== 'ai')).slice(0, 24);

  const card = (it, i) => `
      <a class="site" style="--i:${i}" data-kind="${it.kind}" data-q="${it.kind === 'site' ? '' : esc(it.title)}" href="${esc(it.url)}"
         title="${esc(it.kind === 'site' ? `${it.title}\n${it.url}` : `${CARD_SUB[it.kind]}: ${it.title}`)}">
        <span class="site-meta">
          <span class="site-ic">${CARD_ICON[it.kind] || `<img alt="" width="14" height="14" src="${favUrl(it.url)}">`}</span>
          <span class="site-sub">${esc(it.sub || CARD_SUB[it.kind])}</span>
          <span class="site-ago" data-t="${it.time || ''}">${ago(it.time)}</span>
        </span>
        <span class="site-title">${esc(it.title)}</span>
      </a>`;

  // The old cards fade up and away, then the new ones come in one by one
  let swapTimer = 0;
  function paintRecent(animate) {
    const mode = currentMode();
    shownMode = mode;
    const items = forMode(mode);
    const put = () => {
      $recent.classList.remove('swap-out');
      $recent.innerHTML = items.map(card).join('');
      $recent.scrollLeft = 0;
      hasRecent = items.length > 0;
      layout();
    };
    clearTimeout(swapTimer);
    if (animate && !$recent.hidden && $recent.children.length) {
      $recent.classList.add('swap-out');
      swapTimer = setTimeout(put, 170);
    } else {
      put();
    }
  }

  async function renderRecent() {
    if (!globalThis.chrome?.history) return;
    const hist = await chrome.history.search({ text: '', maxResults: 1000, startTime: 0 }).catch(() => []);
    hist.sort((a, b) => (b.lastVisitTime || 0) - (a.lastVisitTime || 0));
    const seen = new Set();
    const items = [];
    let ai = 0, rest = 0;
    for (const h of hist) {
      if (!h.url || SKIP_URL.test(h.url)) continue;
      const it = classify(h);
      if (!it || seen.has(it.key)) continue;
      seen.add(it.key);
      // Up to 24 for each mode
      if (it.kind === 'ai' ? ai++ >= 24 : rest++ >= 24) continue;
      items.push(it);
      if (ai >= 24 && rest >= 24) break;
    }
    allItems = items;
    paintRecent(false);
  }

  // A tab left open keeps its "5 phút" honest when it comes back into view
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    for (const el of $recent.querySelectorAll('.site-ago')) el.textContent = ago(+el.dataset.t);
  });

  // Follow the mode: newtab.js marks it on <body> (class mode-ai)
  new MutationObserver(() => {
    if (allItems.length && currentMode() !== shownMode && shown('recent')) paintRecent(true);
  }).observe(document.body, { attributes: true, attributeFilter: ['class'] });

  // Plain click: same waiting screens as the search box (a search runs again
  // in its own mode). Cmd/Ctrl/middle click keep the browser's new-tab behaviour.
  $recent.addEventListener('click', (e) => {
    const a = e.target.closest('a.site');
    if (!a || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    const kind = a.dataset.kind;
    if (!globalThis.hwGo) location.href = a.href;
    else if (kind === 'site') globalThis.hwGo('url', a.href);
    else globalThis.hwGo(kind, a.dataset.q);
  });

  // A mouse wheel scrolls the row sideways too
  $recent.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    e.preventDefault();
    $recent.scrollLeft += e.deltaY;
  }, { passive: false });

  // Fade only the edges that have more to scroll to
  function edges() {
    const max = $recent.scrollWidth - $recent.clientWidth;
    $recent.classList.toggle('more-left', $recent.scrollLeft > 2);
    $recent.classList.toggle('more-right', $recent.scrollLeft < max - 2);
  }
  $recent.addEventListener('scroll', edges, { passive: true });
  window.addEventListener('resize', edges);

  if (shown('recent')) renderRecent();
})();
