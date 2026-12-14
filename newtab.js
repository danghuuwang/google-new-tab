(() => {
  'use strict';

  // focus.js is reloading the page to get the keyboard: nothing to set up
  if (window.hwReloading) return;

  const URLS = {
    google: (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}`,
    // udm=50 opens the query directly in Google AI Mode
    ai: (q) => `https://www.google.com/search?udm=50&q=${encodeURIComponent(q)}`,
  };
  const AI_HANDOFF_URL = 'https://www.google.com/search?udm=50#hw-ai';
  const LABELS = { google: 'Google', ai: 'AI Mode' };
  const PLACEHOLDERS = { google: 'Tìm kiếm trên Google…', ai: 'Hỏi AI Mode bất cứ điều gì…' };
  function placeholder() {
    if (!attached.length) return PLACEHOLDERS[mode];
    if (mode === 'google') return 'Tìm bằng ảnh này, thêm chữ nếu muốn…';
    const what = attached.every((a) => a.isImage) ? 'ảnh' : 'file';
    return attached.length > 1 ? `Hỏi gì về các ${what} này?` : `Hỏi gì về ${what} này?`;
  }
  // Google Lens takes one image; anything else only AI Mode can read
  const lensOk = () => attached.length === 1 && attached[0].isImage;
  const needsAI = () => attached.length > 0 && !lensOk();
  const SUGGEST_URL = 'https://suggestqueries.google.com/complete/search?client=chrome&hl=vi&ie=utf-8&oe=utf-8&q=';
  const MAX_SUGGESTIONS = 6;

  const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
  const MOD = isMac ? '⌘' : 'Ctrl+';

  const $form = document.getElementById('panel');
  const $q = document.getElementById('q');
  const $wrap = document.getElementById('results-wrap');
  const $results = document.getElementById('results');
  const $hl = document.getElementById('hl');
  const $indicator = document.getElementById('mode-indicator');
  const $gem = document.querySelector('.gem');
  const $gemWrap = document.querySelector('.gem-wrap');
  const $modeBtns = document.querySelectorAll('.mode-btn');

  // baseMode: what the user picked (saved). mode: what is in effect right now,
  // which may be AI Mode temporarily because the query looks like a question.
  let baseMode = localStorage.getItem('mode') === 'ai' ? 'ai' : 'google';
  let mode = baseMode;
  let autoAI = false;        // mode was switched automatically for this query
  let manualOverride = false; // user toggled while typing: stop auto-switching
  let suggestions = [];
  let active = 0;
  let fetchCtl = null;
  let debounceId = 0;
  let wasOpen = false;
  let local = { items: [], tabs: [] }; // history and open tabs matching the text
  let localSeq = 0;
  let completion = null; // inline completion: { typed, value, url, title }
  let attached = []; // images and files to send: { url (data URL), name, type, isImage }

  const other = (m) => (m === 'google' ? 'ai' : 'google');

  // ---------- Mode ----------
  // Place the pill where the picked button ends up once its label has opened
  // (the labels animate their width, so the live layout is mid-way)
  const LABEL_GAP = 8; // .mode-btn.on .mode-text margin-left
  function moveIndicator() {
    let x = $modeBtns[0].offsetLeft;
    for (const b of $modeBtns) {
      const cs = getComputedStyle(b);
      const icon = b.querySelector('.mode-icon').getBoundingClientRect().width;
      const base = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + icon;
      const on = b.dataset.mode === mode;
      const w = base + (on ? LABEL_GAP + b.querySelector('.mode-text').scrollWidth : 0);
      if (on) {
        $indicator.style.left = x + 'px';
        $indicator.style.width = w + 'px';
      }
      x += w;
    }
  }

  function setMode(next, { animate = true, keepActive = false } = {}) {
    const changed = next !== mode;
    mode = next;
    document.body.classList.toggle('mode-ai', mode === 'ai');
    document.body.classList.toggle('auto-ai', autoAI && mode === 'ai');

    $modeBtns.forEach((b) => {
      const on = b.dataset.mode === mode;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', String(on));
    });
    moveIndicator();

    $q.placeholder = placeholder();

    if (!animate) window.logoMorph?.set(mode);
    if (animate && changed) {
      window.logoMorph?.to(mode);
      const wave = document.getElementById('ai-wave');
      const stage = document.querySelector('.stage');
      // Into AI Mode the light rises; back to Google it falls and the edge
      // glow drains away downwards
      const [cls, nudge, ms] = mode === 'ai' ? ['run', 'nudge', 1400] : ['fall', 'nudge-down', 800];
      clearTimeout(wave._t);
      wave.classList.remove('run', 'fall');
      stage.classList.remove('nudge', 'nudge-down');
      void wave.offsetWidth; // restart the animations
      wave.classList.add(cls);
      stage.classList.add(nudge);
      // Hand over to the steady state (edge glow on or off) once it's done
      wave._t = setTimeout(() => wave.classList.remove(cls), ms);
    }

    if (!keepActive) active = modeIndex(mode);
    render();
  }

  // A mode chosen by the user: saved, and it wins over auto-detection
  // Arrowing onto the Google / AI Mode line switches to that mode only while
  // the line is picked: moving on to any other line goes back to the mode
  // from before (restMode)
  let restMode = null;
  function followActiveRow() {
    const r = rows()[active];
    if (!r) return;
    if (r.kind === 'google' || r.kind === 'ai') {
      if (r.kind === mode) return;
      if (restMode === null) restMode = mode;
      setMode(r.kind, { keepActive: true });
    } else if (restMode !== null) {
      const back = restMode;
      restMode = null;
      if (back !== mode) setMode(back, { keepActive: true });
    }
  }
  // Typing again, Tab or clearing the box ends the arrow-only switch
  function dropRestMode() {
    if (restMode === null) return;
    const back = restMode;
    restMode = null;
    if (back !== mode) setMode(back);
  }

  function userSetMode(next) {
    restMode = null;
    baseMode = next;
    localStorage.setItem('mode', next);
    autoAI = false;
    manualOverride = $q.value.trim() !== '' || attached.length > 0;
    setMode(next);
  }

  // The picked mode's button runs the search; the other one switches to it
  $modeBtns.forEach((b) =>
    b.addEventListener('click', () => {
      if (b.dataset.mode === mode) {
        execute(active, false);
      } else {
        userSetMode(b.dataset.mode);
      }
      $q.focus();
    })
  );

  $gem.addEventListener('click', () => {
    userSetMode(other(mode));
    $q.focus();
  });

  // ---------- Question detection ----------
  // Vietnamese / English phrases that mark a question or a request for an
  // explanation. Matched as whole words (Vietnamese letters included).
  const QUESTION_PHRASES = [
    // Vietnamese
    'làm thế nào', 'làm sao', 'như thế nào', 'thế nào', 'ra sao', 'tại sao', 'vì sao',
    'sao lại', 'có cách nào', 'có cách gì', 'cách nào', 'liệu', 'có nên', 'nên làm gì',
    'có phải', 'phải không', 'đúng không', 'được không', 'có được', 'là gì', 'là ai',
    'gì', 'nào', 'ở đâu', 'đi đâu', 'khi nào', 'bao giờ', 'bao nhiêu', 'bao lâu', 'bao xa',
    'mấy giờ', 'mấy tuổi', 'mấy ngày', 'mấy người', 'hay không', 'hay là', 'có thể',
    'giải thích', 'so sánh', 'hướng dẫn', 'tư vấn', 'gợi ý', 'giúp tôi', 'giúp mình',
    'giúp em', 'cho tôi hỏi', 'cho mình hỏi', 'khác nhau', 'khác gì', 'nghĩa là',
    'nhỉ', 'vậy', 'hả', 'chăng',
    // English
    'what', 'why', 'how', 'when', 'where', 'who', 'whom', 'which', 'whose',
    'should', 'could', 'would', 'can i', 'can you', 'is it', 'are there', 'is there',
    'do i', 'does', 'explain', 'compare', 'difference between', 'vs',
  ];
  const escRe = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const QUESTION_RE = new RegExp(
    `(?<![\\p{L}\\p{M}])(?:${QUESTION_PHRASES.map(escRe).join('|')})(?![\\p{L}\\p{M}])`,
    'iu'
  );
  // "có ... không" / "... chưa" at the end, e.g. "iphone 15 có chống nước không"
  const QUESTION_END_RE = /(?<![\p{L}\p{M}])(?:không|chưa|ko|k)\s*\??$/iu;

  function isQuestion(text) {
    const t = text.trim().normalize('NFC');
    if (!t) return false;
    if (t.endsWith('?')) return true;
    if (t.split(/\s+/).length < 2) return false; // too short to judge
    return QUESTION_RE.test(t) || (/(?<![\p{L}\p{M}])có(?![\p{L}\p{M}])/iu.test(t) && QUESTION_END_RE.test(t));
  }

  function autoDetect() {
    // Files, or more than one image: only AI Mode can take them
    if (needsAI() && !manualOverride) {
      if (mode !== 'ai') {
        autoAI = baseMode !== 'ai';
        setMode('ai');
      }
      return;
    }
    const text = typedText().trim();
    if (!text) {
      // Input cleared: forget overrides and go back to the user's mode
      manualOverride = false;
      restMode = null;
      if (autoAI || mode !== baseMode) {
        autoAI = false;
        setMode(baseMode);
      }
      return;
    }
    if (manualOverride || baseMode === 'ai') return;
    const wantAI = !toUrl(text) && isQuestion(text);
    if (wantAI !== autoAI) {
      autoAI = wantAI;
      setMode(wantAI ? 'ai' : baseMode);
    }
  }

  // ---------- Address detection ----------
  // Typing an address (URL, domain, IP, localhost, intranet host) opens it
  // instead of searching, like the browser's own address bar.
  const TLDS = new Set(
    ('com net org edu gov mil int info biz name pro io ai app dev co me tv cc gg so sh to ly fm am im is ws ' +
      'xyz site online tech store shop blog cloud page link live news club top asia eu email space world today work ' +
      'vn us uk de fr jp kr cn tw hk sg my th id ph in au nz ca br mx ar it es pt nl be ch at se no fi dk pl cz ru ua tr ir il za ae sa')
      .split(' ')
  );
  // Names that only resolve on local networks / company DNS
  const LOCAL_TLDS = new Set('local localhost internal lan corp home intranet test arpa svc cluster'.split(' '));
  const ADDRESS_RE = /^(\[[0-9a-f:.]+\]|[^\s/:?#@]+)(:\d{1,5})?([/?#]\S*)?$/i;
  const IPV4_RE = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
  const LABEL_RE = /^(?!-)[a-z0-9¡-￿-]{1,63}(?<!-)$/i;

  function toUrl(input) {
    const text = input.trim();
    if (!text || /\s/.test(text)) return null;
    // Explicit scheme: http://…, chrome://…, file:///…, about:blank
    if (/^[a-z][a-z0-9+.-]*:\/\/\S+$/i.test(text) || /^(about|view-source|data):\S+$/i.test(text)) return text;

    const m = ADDRESS_RE.exec(text);
    if (!m) return null;
    const [, host, port = '', rest = ''] = m;
    if (port && Number(port.slice(1)) > 65535) return null;
    const lower = host.toLowerCase();
    let local;

    if (host.startsWith('[') || IPV4_RE.test(host) || lower === 'localhost') {
      local = true;
    } else {
      const labels = lower.split('.');
      if (!labels.every((l) => LABEL_RE.test(l))) return null;
      const tld = labels[labels.length - 1];
      if (labels.length === 1) {
        // Bare intranet name: only with a port or a trailing path ("nas:5000", "router/")
        if (!port && !rest) return null;
        local = true;
      } else if (LOCAL_TLDS.has(tld)) {
        local = true;
      } else if (TLDS.has(tld) || tld.startsWith('xn--')) {
        local = false;
      } else if (port || rest.startsWith('/')) {
        // Unknown suffix, but a port or path makes it look like an address
        local = true;
      } else {
        return null; // "node.js", "file.txt" stay searches
      }
    }
    return `${local ? 'http' : 'https'}://${host}${port}${rest}`;
  }

  // Pages like chrome:// or file:// can't be opened with location.href from here
  async function openUrl(url) {
    // The leaving shrink is for a plain exit: on the waiting screen it would
    // make the text jump
    if (!handoff) document.body.classList.add('leaving');
    try {
      const tab = await chrome.tabs.getCurrent();
      await chrome.tabs.update(tab.id, { url });
    } catch {
      window.location.href = url;
    }
  }

  // ---------- History, open tabs and inline completion ----------
  // Like the browser's address bar: pages from history (with their favicon),
  // open tabs to switch to, and typing "face" fills in "face|book.com".
  const SKIP_URL = /^(chrome|chrome-extension|edge|about|ardia|dia|file|view-source|data):|^https?:\/\/(www\.)?google\.[a-z.]+\/(search|url)\b/i;
  const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
  const display = (u) => u.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
  const normUrl = (u) => (u || '').replace(/#.*$/, '').replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '').toLowerCase();

  // What the user actually typed: the value minus a selected inline completion
  function typedText() {
    const v = $q.value;
    const s = $q.selectionStart, e = $q.selectionEnd;
    return s !== e && e === v.length ? v.slice(0, s) : v;
  }
  const completed = () => !!completion && $q.value === completion.value && typedText() === completion.typed;

  // Fill in the rest of the best matching site and select it, from the
  // history already fetched (so it shows on the same keystroke)
  function tryComplete() {
    const typed = $q.value;
    if (!typed || /\s/.test(typed) || $q.selectionStart !== typed.length) return false;
    const lower = typed.toLowerCase();
    const www = lower.startsWith('www.') ? 'www.' : '';
    const withPath = lower.includes('/');
    let best = null;
    for (const h of local.items) {
      const cand = withPath ? www + display(h.url) : www + hostOf(h.url);
      if (cand.length > typed.length && cand.toLowerCase().startsWith(lower)) { best = { h, cand }; break; }
    }
    if (!best) return false;
    let { h, cand } = best;
    let url = h.url, title = h.title || '';
    if (!withPath) {
      // Whole site: its home page if it is in history, else the origin
      const home = local.items.find((x) => hostOf(x.url) === hostOf(h.url) && /^\/?$/.test(new URL(x.url).pathname + new URL(x.url).search));
      url = home ? home.url : new URL(h.url).origin + '/';
      title = home?.title || '';
    }
    const value = typed + cand.slice(typed.length);
    $q.value = value;
    $q.setSelectionRange(typed.length, value.length);
    completion = { typed, value, url, title };
    return true;
  }

  // history.search with text scans the whole history (~300ms a keystroke),
  // so the recent history (5000 pages, ~50ms) and the open tabs are loaded
  // once and matched in memory on every keystroke, as the address bar does.
  // Only when that finds little is the full history searched as well.
  let index = [];
  let openTabsAll = [];
  let myTabId = null;
  const FAV_CACHE = [];

  function prepare(list) {
    const seen = new Set();
    const out = [];
    for (const h of list) {
      if (!h.url || SKIP_URL.test(h.url)) continue;
      const k = normUrl(h.url);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({
        url: h.url, title: h.title || '', host: hostOf(h.url), path: display(h.url).toLowerCase(),
        lowTitle: (h.title || '').toLowerCase(),
        weight: (h.typedCount || 0) * 20 + Math.log2(1 + (h.visitCount || 0)) * 10,
      });
    }
    return out;
  }

  async function loadIndex() {
    if (!globalThis.chrome?.history) return;
    const [hist, me] = await Promise.all([
      chrome.history.search({ text: '', maxResults: 5000, startTime: 0 }).catch(() => []),
      chrome.tabs.getCurrent().catch(() => null),
    ]);
    myTabId = me?.id ?? null;
    index = prepare(hist);
    loadTabs();
    // Warm the icons of the most used sites so they show at once
    const hosts = new Set();
    for (const h of [...index].sort((a, b) => b.weight - a.weight)) {
      if (hosts.size >= 40) break;
      if (hosts.has(h.host)) continue;
      hosts.add(h.host);
      const img = new Image();
      img.src = favUrl(new URL(h.url).origin + '/', 32);
      FAV_CACHE.push(img);
    }
    // Typed before the index was ready: show its matches now
    const text = typedText().trim();
    if (text) {
      refreshLocal(text, false);
      render();
    }
  }

  async function loadTabs() {
    if (!globalThis.chrome?.tabs) return;
    const tabs = await chrome.tabs.query({}).catch(() => []);
    openTabsAll = tabs.filter((t) => t.id !== myTabId && t.url && !SKIP_URL.test(t.url));
  }

  function matchIn(list, lower) {
    const out = [];
    for (const h of list) {
      const where = h.host.startsWith(lower) ? 1000 : h.path.includes(lower) ? 200 : 0;
      const inTitle = h.lowTitle.includes(lower) ? 100 : 0;
      if (where + inTitle) out.push({ ...h, score: where + inTitle + h.weight });
    }
    return out.sort((a, b) => b.score - a.score);
  }

  // Synchronous: matches from memory, so rows and the completion land on the
  // same keystroke
  function refreshLocal(text, canComplete) {
    const seq = ++localSeq;
    if (!text) return;
    const lower = text.toLowerCase();
    const items = matchIn(index, lower);
    const tabs = openTabsAll
      .filter((t) => (t.title || '').toLowerCase().includes(lower) || display(t.url).toLowerCase().includes(lower))
      .sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))
      .slice(0, 2);
    local = { items, tabs };
    if (canComplete && !completed()) tryComplete();
    if (items.length < 3 && globalThis.chrome?.history) {
      // Rarely visited or old pages: ask the full history, after a pause in typing
      clearTimeout(refreshLocal._t);
      refreshLocal._t = setTimeout(async () => {
        const more = await chrome.history.search({ text, maxResults: 40, startTime: 0 }).catch(() => []);
        if (seq !== localSeq || typedText().trim() !== text) return;
        const known = new Set(local.items.map((h) => normUrl(h.url)));
        const extra = matchIn(prepare(more), lower).filter((h) => !known.has(normUrl(h.url)));
        if (!extra.length) return;
        local = { ...local, items: [...local.items, ...extra].sort((a, b) => b.score - a.score) };
        render();
      }, 250);
    }
  }

  async function switchToTab(r) {
    try {
      await chrome.tabs.update(r.tabId, { active: true });
      await chrome.windows.update(r.windowId, { focused: true });
      const me = await chrome.tabs.getCurrent();
      if (me) chrome.tabs.remove(me.id); // this new tab isn't needed any more
    } catch {
      openUrl(r.url);
    }
  }

  function favUrl(url, size) {
    return chrome.runtime.getURL(`/_favicon/?pageUrl=${encodeURIComponent(url)}&size=${size}`);
  }

  // ---------- Rows ----------
  function rows() {
    const text = typedText().trim();
    if (!text) return [];
    // With something attached every row sends it: Google (Lens) / AI Mode,
    // then the suggestions as the text to send with it. No sites, tabs or history.
    if (attached.length) {
      return [
        ...(lensOk() ? [{ kind: 'google', text }] : []), { kind: 'ai', text },
        ...suggestions
          .filter((s) => s.toLowerCase() !== text.toLowerCase())
          .slice(0, MAX_SUGGESTIONS)
          .map((s) => ({ kind: 'suggest', text: s })),
      ];
    }
    const list = [];
    if (completed()) {
      list.push({ kind: 'url', text: completion.value, url: completion.url, title: completion.title });
    } else {
      const url = toUrl(text);
      if (url) list.push({ kind: 'url', text, url });
    }
    const shown = new Set(list.map((r) => normUrl(r.url)));
    for (const t of local.tabs) {
      list.push({ kind: 'tab', text: t.title || display(t.url), url: t.url, title: t.title, tabId: t.id, windowId: t.windowId });
    }
    list.push({ kind: 'google', text }, { kind: 'ai', text });
    let history = 0;
    for (const h of local.items) {
      if (history >= 3) break;
      if (shown.has(normUrl(h.url))) continue;
      shown.add(normUrl(h.url));
      list.push({ kind: 'history', text: h.title || display(h.url), url: h.url, title: h.title });
      history++;
    }
    return [
      ...list,
      ...suggestions
        .filter((s) => s.toLowerCase() !== text.toLowerCase())
        .slice(0, MAX_SUGGESTIONS - history)
        .map((s) => ({ kind: 'suggest', text: s, url: toUrl(s) })),
    ];
  }

  // Row index of the Google / AI Mode line
  function modeIndex(m) {
    return Math.max(0, rows().findIndex((r) => r.kind === m));
  }

  // The site's icon, from the browser's favicon cache
  // Host-level icons (one per site, shared by all its pages) come from the
  // cache warmed in loadIndex()
  const favicon = (url, size = 32) =>
    globalThis.chrome?.runtime?.id
      ? `<img class="icon fav" alt="" width="16" height="16" decoding="sync" src="${favUrl(url, size)}">`
      : ICON_GLOBE;

  const ICON_SEARCH =
    '<svg class="icon" viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>';
  const ICON_GEMINI = '<svg class="icon gem-icon"><use href="#gemini"/></svg>';
  const ICON_GLOBE =
    '<svg class="icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.4 3.5 5.3 3.5 8.5s-1.1 6.1-3.5 8.5c-2.4-2.4-3.5-5.3-3.5-8.5s1.1-6.1 3.5-8.5z"/></svg>';

  function esc(s) {
    return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function highlight(suggestion, typed) {
    if (suggestion.toLowerCase().startsWith(typed.toLowerCase())) {
      return esc(suggestion.slice(0, typed.length)) + '<b>' + esc(suggestion.slice(typed.length)) + '</b>';
    }
    return '<b>' + esc(suggestion) + '</b>';
  }

  function render() {
    const list = rows();
    const open = list.length > 0;
    $wrap.classList.toggle('open', open);

    // Stagger rows in only when the list first opens, not on every keystroke
    const justOpened = open && !wasOpen;
    if (justOpened) {
      $results.classList.add('opening');
      setTimeout(() => $results.classList.remove('opening'), 600);
    }
    wasOpen = open;

    if (!open) {
      // Leave old rows in place so the collapse animates smoothly
      $hl.classList.remove('show');
      return;
    }
    if (active >= list.length) active = list.length - 1;

    const typed = typedText().trim();
    $results.innerHTML = list
      .map((r, i) => {
        let icon, label, kbd = '', cls = '';
        if (r.kind === 'url') {
          cls = ' fixed';
          icon = favicon(r.url);
          label = r.title
            ? `${esc(r.title)} <span class="suffix">— ${esc(display(r.url))}</span>`
            : `${esc(display(r.url))} <span class="suffix">— Mở trang</span>`;
          kbd = '↵';
        } else if (r.kind === 'tab') {
          icon = favicon(r.url);
          label = `${esc(r.text)} <span class="suffix">— Chuyển tới tab</span>`;
          kbd = '↵';
        } else if (r.kind === 'history') {
          icon = favicon(r.url);
          label = `${esc(r.text)} <span class="suffix">— ${esc(display(r.url))}</span>`;
          kbd = '↵';
        } else if (r.kind === 'suggest') {
          icon = r.url ? favicon(r.url) : ICON_SEARCH;
          label = highlight(r.text, typed);
          kbd = '↵';
        } else {
          cls = ' fixed';
          icon = r.kind === 'ai' ? ICON_GEMINI : ICON_SEARCH;
          const where = attached.length && r.kind === 'google' ? 'Google Lens' : LABELS[r.kind];
          label = `${esc(r.text)} <span class="suffix${r.kind === 'ai' ? ' ai' : ''}">— ${where}</span>`;
          kbd = r.kind === mode ? '↵' : `${MOD}↵`;
        }
        return `<li class="row${cls}${i === active ? ' active' : ''}" role="option" data-i="${i}" style="--i:${i}">
          ${icon}<span class="label">${label}</span><span class="kbd">${kbd}</span></li>`;
      })
      .join('');
    moveHighlight(justOpened);
  }

  // Slide the highlight to the active row (jump there when the list opens)
  function moveHighlight(instant = false) {
    const li = $results.children[active];
    if (!li) {
      $hl.classList.remove('show');
      return;
    }
    if (instant) $hl.classList.add('instant');
    $hl.style.transform = `translateY(${li.offsetTop}px)`;
    $hl.style.height = li.offsetHeight + 'px';
    $hl.classList.toggle('on-ai', li.querySelector('.gem-icon') !== null && li.classList.contains('fixed'));
    $hl.classList.add('show');
    if (instant) {
      void $hl.offsetWidth; // apply the jump before re-enabling transitions
      $hl.classList.remove('instant');
    }
  }

  function setActive(i) {
    if (i === active) return;
    const lis = $results.children;
    lis[active]?.classList.remove('active');
    active = i;
    lis[active]?.classList.add('active');
    moveHighlight();
  }

  // ---------- AI Mode handoff ----------
  // The real Gemini logo glides down to the centre and the real search text
  // fades in under it (same spots as cover.js's layout()), the box and
  // background fade away and the edge lights up. The last frame is measured and passed on, so the
  // cover on Google's page can carry on from exactly there.
  const HANDOFF_MS = 800; // AI Mode: the cover on Google's page picks up from here
  const NAV_MS = 560;     // Google search / web address
  let handoff = null; // { frames, s, padL, vis }

  // kind: 'ai' (star + question, edge glow), 'google' (G + query) or
  // 'url' (the site's icon on a tile + its address, or tileHtml in its place)
  function flyOut(text, kind = 'ai', url = null, tileHtml = null) {
    const vw = innerWidth, vh = innerHeight;
    // The logo morphs to the star (AI) or the G (Google) on its way
    if (kind === 'ai' && mode !== 'ai') setMode('ai');
    if (kind === 'google' && mode !== 'google') setMode('google');
    $q.value = text;
    $q.setSelectionRange(0, 0); // no leftover highlight from the inline completion
    $q.scrollLeft = 0;

    // Logo: its centre to (vw/2, vh/2 - 40), 90px wide
    const gem = document.querySelector('.gem .logo').getBoundingClientRect();
    const gs = 90 / gem.width;
    const gx = vw / 2 - (gem.left + gem.width / 2);
    const gy = vh / 2 - 40 - (gem.top + gem.height / 2);

    // Text: 22px, centred on (vw/2, vh/2 + 42); scale about the input's left edge
    const cs = getComputedStyle($q);
    const box = $q.getBoundingClientRect();
    const padL = parseFloat(cs.paddingLeft);
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const vis = Math.min(ctx.measureText(text).width, box.width - 2 * padL);
    const s = Math.min(22 / parseFloat(cs.fontSize), (vw * 0.86) / vis);
    const tx = vw / 2 - (vis * s) / 2 - (box.left + padL * s);
    const ty = vh / 2 + 42 - (box.top + box.height / 2);

    // Drop the logo's intro animation first and commit that, otherwise its
    // fill holds the transform and the logo jumps instead of gliding
    $gemWrap.style.animation = 'none';
    $gemWrap.getBoundingClientRect();
    document.body.classList.add('handoff');
    let tile = null;
    if (kind === 'url') {
      // The logo steps back; the site's icon takes its place
      document.body.classList.add('handoff-url');
      $gemWrap.style.transform = 'scale(0.6)';
      tile = document.createElement('div');
      tile.className = 'handoff-tile';
      tile.innerHTML = tileHtml || favicon(url, 32); // the size the browser stores; larger is upscaled
      document.body.appendChild(tile);
      requestAnimationFrame(() => requestAnimationFrame(() => tile.classList.add('on')));
    } else {
      $gemWrap.style.transform = `translate(${gx}px, ${gy}px) scale(${gs})`;
    }
    // Text: once it has faded out of the box, move it (unseen) and fade it in
    setTimeout(() => {
      if (!handoff) return;
      $q.style.transformOrigin = 'left center';
      $q.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
      requestAnimationFrame(() => requestAnimationFrame(() => handoff && document.body.classList.add('handoff-text')));
    }, 140);
    const frames = kind === 'ai' && !document.documentElement.classList.contains('no-ai-fx')
      ? globalThis.hwCover?.({ mode: 'frames', safety: 0, theme: document.documentElement.dataset.theme })
      : null;
    return { frames, tile, s, padL, vis };
  }

  function lastFrame(h) {
    const gem = document.querySelector('.gem .logo').getBoundingClientRect();
    const box = $q.getBoundingClientRect();
    return {
      t0: h.frames?.t0, vw: innerWidth, vh: innerHeight, theme: document.documentElement.dataset.theme,
      noFx: document.documentElement.classList.contains('no-ai-fx'), // no edge glow on Google's page either
      logo: { x: gem.left, y: gem.top, w: gem.width, h: gem.height },
      // Unscaled size plus the scale, so the cover can scale its text the same way
      text: {
        x: box.left + h.padL * h.s, y: box.top, w: h.vis, h: box.height / h.s,
        size: parseFloat(getComputedStyle($q).fontSize), s: h.s,
      },
    };
  }

  // Back from Google can restore this page mid-handoff from the cache
  function undoHandoff() {
    if (!handoff) return;
    handoff.frames?.remove();
    handoff.tile?.remove();
    handoff = null;
    document.body.classList.remove('handoff', 'handoff-text', 'handoff-url');
    $gemWrap.style.transform = $gemWrap.style.animation = '';
    $q.style.transform = $q.style.transformOrigin = '';
  }

  // ---------- Search by image, files for AI Mode ----------
  // Pick (camera / paper clip button), drop or paste: what is attached sits in
  // the box where the icon was. Enter sends it with whatever was typed:
  // one image in Google mode to Google Lens (text too: Google searches both),
  // anything in AI Mode into AI Mode's own box (content-ai.js pastes it there,
  // like a person would). A file, or a second image, switches to AI Mode.
  const $imgLead = document.getElementById('img-lead');
  const $attFace = document.getElementById('att-face');
  const $attCount = document.getElementById('att-count');
  const $imgFile = document.getElementById('img-file');
  const $cam = document.getElementById('cam');
  const LENS_URL = 'https://lens.google.com/v3/upload?ep=ccm&re=dcsp&s=4&hl=vi';
  const IMG_MAX = 1600;               // longest side sent
  const IMG_KEEP = 3 * 1024 * 1024;   // smaller common images are sent as they are
  const FILE_MAX = 25 * 1024 * 1024;  // larger files are left out
  const MAX_ATTACHED = 10;
  const isImage = (f) => f?.type.startsWith('image/');
  const DOC_COLORS = { pdf: '#e5484d', doc: '#2b6cd4', docx: '#2b6cd4', xls: '#1f8a4c', xlsx: '#1f8a4c', csv: '#1f8a4c', ppt: '#d9622b', pptx: '#d9622b', txt: '#7a7f87', md: '#7a7f87' };

  const readAsDataUrl = (blob) => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = rej;
    r.readAsDataURL(blob);
  });

  async function readImage(file) {
    const bmp = await createImageBitmap(file); // throws if it isn't an image the browser can open
    const big = Math.max(bmp.width, bmp.height);
    if (file.size <= IMG_KEEP && big <= IMG_MAX * 1.25 && /^image\/(png|jpeg|webp|gif)$/.test(file.type)) {
      bmp.close();
      return readAsDataUrl(file);
    }
    const k = Math.min(1, IMG_MAX / big);
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; // JPEG has no transparency: white, not black, behind it
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    return c.toDataURL('image/jpeg', 0.88);
  }

  async function readAttachment(file) {
    if (isImage(file)) {
      try {
        return { url: await readImage(file), name: file.name || 'image', isImage: true };
      } catch { /* an image type the browser can't draw (HEIC…): send it as a file */ }
    }
    if (file.size > FILE_MAX) return null;
    // A file with no type still needs one in its data URL
    const url = await readAsDataUrl(file.type ? file : new Blob([file], { type: 'application/octet-stream' }));
    return { url, name: file.name || 'file', isImage: false };
  }

  function paintAttached() {
    const n = attached.length;
    $imgLead.hidden = n === 0;
    document.body.classList.toggle('has-img', n > 0);
    if (n) {
      const last = attached[n - 1];
      const ext = (last.name.split('.').pop() || '').toLowerCase();
      $attFace.innerHTML = last.isImage
        ? `<img alt="" src="${last.url}">`
        : `<span class="att-doc" style="--doc:${DOC_COLORS[ext] || '#7a7f87'}">${esc((ext || 'file').slice(0, 4).toUpperCase())}</span>`;
      $imgLead.classList.toggle('many', n > 1);
      $attCount.hidden = n < 2;
      $attCount.textContent = n;
      $imgLead.title = attached.map((a) => a.name).join('\n');
    } else {
      $attFace.textContent = '';
    }
    autoDetect(); // a file, or more than one image, needs AI Mode
    $q.placeholder = placeholder();
    render();
  }

  async function takeFiles(files) {
    files = [...files].filter(Boolean);
    if (!files.length || handoff) return;
    const read = (await Promise.all(files.map((f) => readAttachment(f).catch(() => null)))).filter(Boolean);
    if (!read.length) return;
    // In Google mode a new single image replaces the old one (Lens takes one);
    // otherwise they add up
    const replace = mode === 'google' && !manualOverride && read.length === 1 && read[0].isImage && lensOk();
    attached = (replace ? read : [...attached, ...read]).slice(-MAX_ATTACHED);
    if (completion) $q.value = typedText(); // drop the inline completion
    completion = null;
    $imgLead.style.animation = 'none'; // pop in again for the new one
    void $imgLead.offsetWidth;
    $imgLead.style.animation = '';
    paintAttached();
    $q.focus();
  }

  function dropAttached(i = null) {
    if (!attached.length) return;
    attached = i === null ? [] : attached.filter((_, j) => j !== i);
    if (!attached.length) {
      manualOverride = false;
      const text = typedText().trim();
      if (text) refreshLocal(text, false); // the suggestions come back for the text
    }
    paintAttached();
  }

  // Google mode picks images; AI Mode any file
  $cam.addEventListener('click', () => {
    $imgFile.accept = mode === 'ai' ? '' : 'image/*';
    $imgFile.click();
  });
  $imgFile.addEventListener('change', () => {
    takeFiles($imgFile.files);
    $imgFile.value = '';
  });
  document.getElementById('img-x').addEventListener('click', () => {
    dropAttached();
    $q.focus();
  });

  // Paste a copied image (a screenshot…) or file, but not text that also
  // comes as a picture (cells copied from a spreadsheet)
  document.addEventListener('paste', (e) => {
    const dt = e.clipboardData;
    if (!dt?.files.length || dt.types.includes('text/plain')) return;
    if (e.target.closest?.('input:not(#q), textarea')) return; // the settings' city box
    e.preventDefault();
    takeFiles(dt.files);
  });

  // Drag a file over the page: the box shows "Thả … vào đây". Any dropped
  // file is caught so the browser doesn't open it in place of the new tab.
  let dragDepth = 0;
  const hasFiles = (e) => e.dataTransfer?.types.includes('Files');
  const endDrag = () => {
    dragDepth = 0;
    document.body.classList.remove('dragging-img');
  };
  window.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth++;
    if (!handoff) document.body.classList.add('dragging-img');
  });
  window.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });
  window.addEventListener('dragleave', (e) => {
    if (hasFiles(e) && --dragDepth <= 0) endDrag();
  });
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    endDrag();
    takeFiles(e.dataTransfer.files);
  });

  function sendToLens(img, text) {
    const [head, b64] = img.url.split(',');
    const type = /^data:([^;,]+)/.exec(head)?.[1] || 'image/jpeg';
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], 'image.' + type.split('/')[1], { type }));
    const form = document.createElement('form');
    form.method = 'POST';
    form.enctype = 'multipart/form-data';
    form.hidden = true;
    form.action = `${LENS_URL}${text ? '&q=' + encodeURIComponent(text) : ''}&st=${Date.now()}`;
    const input = document.createElement('input');
    input.type = 'file';
    input.name = 'encoded_image';
    input.files = dt.files;
    form.append(input);
    document.body.append(form);
    form.submit();
    form.remove();
  }

  async function goAttached(kind, text) {
    if (!attached.length || handoff) return;
    const items = attached;
    if (kind === 'google' && lensOk()) {
      // Google Lens: the image takes the place of the logo, above the text
      handoff = flyOut(text || 'Google Lens', 'url', null, `<img class="lens-img" alt="" src="${items[0].url}">`);
      await new Promise((r) => setTimeout(r, NAV_MS));
      return sendToLens(items[0], text);
    }
    if (!globalThis.chrome?.storage?.local) return;
    const label = text || placeholder().replace(/\?$/, '');
    handoff = flyOut(label, 'ai');
    await new Promise((r) => setTimeout(r, HANDOFF_MS));
    await chrome.storage.local.set({
      hwPendingAI: {
        q: text, label, model, ts: Date.now(), at: lastFrame(handoff),
        files: items.map((a) => ({ url: a.url, name: a.name })),
      },
    });
    window.location.href = AI_HANDOFF_URL;
  }

  // ---------- AI Mode model ----------
  // Google's page always starts on the first model; content-ai.js picks this
  // one in its menu before sending. Remembered for the next questions.
  const MODELS = ['Hydrogen', 'Neon', 'Carbon'];
  const $modelBtn = document.getElementById('model-btn');
  const $modelMenu = document.getElementById('model-menu');
  const $modelItems = $modelMenu.querySelectorAll('[role="menuitemradio"]');
  let model = Math.min(MODELS.length - 1, Math.max(0, parseInt(localStorage.getItem('ai-model'), 10) || 0));

  function paintModel() {
    document.getElementById('model-name').textContent = MODELS[model];
    $modelItems.forEach((b, i) => b.setAttribute('aria-checked', String(i === model)));
  }
  document.body.appendChild($modelMenu); // see .model-menu in newtab.css
  function openModelMenu(open) {
    if (open) {
      // Under the button, its right edge lined up with the button's
      const btn = $modelBtn.getBoundingClientRect();
      $modelMenu.style.top = btn.bottom + 8 + 'px';
      $modelMenu.style.right = document.documentElement.clientWidth - btn.right + 'px';
    }
    $modelMenu.classList.toggle('open', open);
    $modelBtn.setAttribute('aria-expanded', String(open));
    if (open) $modelItems[model].focus();
  }
  $modelBtn.addEventListener('click', () => openModelMenu(!$modelMenu.classList.contains('open')));
  $modelItems.forEach((b, i) => b.addEventListener('click', () => {
    model = i;
    localStorage.setItem('ai-model', String(i));
    paintModel();
    openModelMenu(false);
    $q.focus();
  }));
  $modelMenu.addEventListener('keydown', (e) => {
    const i = [...$modelItems].indexOf(document.activeElement);
    e.stopPropagation(); // not the page's keys (Tab switches mode, letters go to the box)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      $modelItems[(i + (e.key === 'ArrowDown' ? 1 : -1) + MODELS.length) % MODELS.length].focus();
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      openModelMenu(false);
      $q.focus();
    }
  });
  document.addEventListener('pointerdown', (e) => {
    if ($modelMenu.classList.contains('open') && !e.target.closest('#model-menu, #model-btn')) openModelMenu(false);
  });
  window.addEventListener('resize', () => openModelMenu(false));
  paintModel();

  // ---------- Navigation ----------
  async function go(kind, text) {
    if (!text || handoff) return;

    if (kind === 'ai' && globalThis.chrome?.storage?.local) {
      // Opening AI Mode with ?q= from another site makes Google ask
      // "Continue with this search?". Instead, open an empty AI Mode page and
      // let content-ai.js type the query into Google's own input box.
      handoff = flyOut(text, 'ai');
      await new Promise((r) => setTimeout(r, HANDOFF_MS));
      await chrome.storage.local.set({ hwPendingAI: { q: text, model, ts: Date.now(), at: lastFrame(handoff) } });
      window.location.href = AI_HANDOFF_URL;
      return;
    }
    // Google search or a web address: a short waiting frame, then go
    handoff = flyOut(kind === 'url' ? display(text) : text, kind, kind === 'url' ? text : null);
    await new Promise((r) => setTimeout(r, NAV_MS));
    if (kind === 'url') return openUrl(text);
    window.location.href = URLS[kind](text);
  }

  // For home.js: the weather card and recent sites use the same waiting screens
  globalThis.hwGo = (kind, text) => go(kind, text);

  function execute(index, useOther) {
    const list = rows();
    const r = list[index] || list[0];
    if (attached.length) {
      const kind = useOther ? other(mode) : !r || r.kind === 'suggest' ? mode : r.kind;
      return goAttached(kind, r?.text || typedText().trim());
    }
    if (!r) return;
    const typed = typedText().trim();
    if (useOther) return go(other(mode), ['suggest', 'google', 'ai'].includes(r.kind) ? r.text : typed);
    if (r.kind === 'tab') return switchToTab(r);
    if (r.url) return go('url', r.url);
    go(r.kind === 'suggest' ? mode : r.kind, r.text);
  }

  // Coming back with the Back button restores the page from cache
  window.addEventListener('pageshow', () => {
    document.body.classList.remove('leaving');
    undoHandoff();
    $q.focus();
  });

  // ---------- Suggestions ----------
  async function fetchSuggestions(text) {
    if (fetchCtl) fetchCtl.abort();
    if (!text) {
      suggestions = [];
      render();
      return;
    }
    fetchCtl = new AbortController();
    try {
      const res = await fetch(SUGGEST_URL + encodeURIComponent(text), { signal: fetchCtl.signal });
      const buf = await res.arrayBuffer();
      const charset = /charset=([^;]+)/i.exec(res.headers.get('content-type') || '')?.[1] || 'utf-8';
      const data = JSON.parse(new TextDecoder(charset).decode(buf));
      if (typedText().trim() !== text) return; // stale response
      suggestions = Array.isArray(data[1]) ? data[1] : [];
      render();
    } catch (err) {
      if (err.name !== 'AbortError') console.warn('Suggest failed:', err);
    }
  }

  // ---------- Events ----------
  $q.addEventListener('input', (e) => {
    completion = null;
    dropRestMode();
    // Complete only while typing forward (not deleting, not mid-IME)
    const canComplete = e.inputType === 'insertText' && !e.isComposing && !attached.length;
    const text = typedText().trim();
    if (text) {
      refreshLocal(text, canComplete); // matches this keystroke, then completes
    } else {
      suggestions = [];
      local = { items: [], tabs: [] };
    }
    document.body.classList.toggle('typing', $q.value.length > 0);
    autoDetect();
    active = rows()[0]?.kind === 'url' ? 0 : modeIndex(mode);
    render();
    clearTimeout(debounceId);
    debounceId = setTimeout(() => fetchSuggestions(text), 120);
  });

  $q.addEventListener('keydown', (e) => {
    // Don't hijack keys while a Vietnamese IME (Telex/VNI) is composing
    if (e.isComposing || e.keyCode === 229) return;
    const count = rows().length;
    // Backspace at the very start of the box takes the last attachment away
    if (e.key === 'Backspace' && attached.length && $q.selectionStart === 0 && $q.selectionEnd === 0) {
      e.preventDefault();
      dropAttached(attached.length - 1);
      return;
    }

    switch (e.key) {
      case 'ArrowDown':
        if (!count) return;
        e.preventDefault();
        setActive((active + 1) % count);
        followActiveRow();
        break;
      case 'ArrowUp':
        if (!count) return;
        e.preventDefault();
        setActive((active - 1 + count) % count);
        followActiveRow();
        break;
      case 'Tab':
        e.preventDefault();
        userSetMode(other(mode));
        break;
      case 'Enter':
        e.preventDefault();
        execute(active, e.metaKey || e.ctrlKey);
        break;
      case 'Escape':
        $q.value = '';
        suggestions = [];
        local = { items: [], tabs: [] };
        completion = null;
        document.body.classList.remove('typing');
        autoDetect();
        render();
        break;
    }
  });

  $results.addEventListener('mousemove', (e) => {
    const li = e.target.closest('.row');
    if (li) setActive(Number(li.dataset.i));
  });

  // mousedown + preventDefault keeps focus in the input
  $results.addEventListener('mousedown', (e) => {
    const li = e.target.closest('.row');
    if (!li) return;
    e.preventDefault();
    execute(Number(li.dataset.i), e.metaKey || e.ctrlKey);
  });

  $form.addEventListener('submit', (e) => {
    e.preventDefault();
    execute(active, false);
  });

  // Clicking empty space keeps the search box focused
  document.addEventListener('mousedown', (e) => {
    if (!e.target.closest('button, input, a, .row, .gem')) {
      e.preventDefault();
      $q.focus();
    }
  });

  // Typing anywhere on the page focuses the search box
  document.addEventListener('keydown', (e) => {
    if (document.activeElement === $q || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target.closest?.('input, textarea')) return; // typing in another box (settings)
    // Tab switches Google / AI Mode from anywhere on the page, not only the box
    // (except inside the open settings popover, where Tab moves between choices)
    if (e.key === 'Tab' && !handoff && !document.querySelector('.settings.open')) {
      e.preventDefault();
      userSetMode(other(mode));
      $q.focus();
      return;
    }
    if (e.key.length === 1) $q.focus();
  });

  window.addEventListener('resize', moveIndicator);
  document.fonts?.ready.then(moveIndicator); // label widths change once the font loads

  // ---------- Init ----------
  setMode(mode, { animate: false });
  loadIndex();
  // Tabs opened or closed elsewhere since: refresh when coming back here
  document.addEventListener('visibilitychange', () => document.hidden || loadTabs());
  requestAnimationFrame(() => $indicator.classList.add('ready'));
  $q.focus();
  // If the browser hands the keyboard to the page later, give it to the search box
  window.addEventListener('focus', () => {
    if (document.activeElement !== $q) $q.focus();
  });
})();
