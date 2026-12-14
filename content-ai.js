// Runs on Google Search. When the new tab hands off an AI Mode query
// (URL hash #hw-ai + a fresh entry in storage), type it into AI Mode's input
// and submit, so Google treats it as a query typed by the user instead of
// showing the "Continue with this search?" confirmation. Before that it
// picks the chosen model in Google's menu, and pastes the attached images and
// files into the box one by one, waiting for Google to upload them.
// While that happens, a cover showing the question hides the empty AI Mode
// page, so it feels like going straight to the answer.
(async () => {
  'use strict';
  // Runs at document_start so the hash is read before Google rewrites the URL
  if (location.hash !== '#hw-ai') return;
  history.replaceState(history.state, '', location.href.replace(/#hw-ai$/, ''));

  const cover = hwCover({ mode: 'settled' }); // cover.js, picks up the new tab's final frame
  let shownAt = 0;

  const { hwPendingAI: pending } = await chrome.storage.local.get('hwPendingAI');
  await chrome.storage.local.remove('hwPendingAI'); // single use
  // Only accept a query the new tab stored a moment ago
  const files = pending?.files || [];
  if (!(pending?.q || files.length) || Date.now() - pending.ts > 20000) return cover.remove();
  cover.setText(pending.label || pending.q, pending.at);
  shownAt = performance.now();

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // Sent: the URL gets the question, or (an image alone) the preview leaves the box
  let withImageSent = () => false;
  const submitted = () => new URLSearchParams(location.search).has('q') || withImageSent();
  // Fall back to opening the question by its URL; not with an image, which
  // that would drop (a wrong answer): then just show the page
  const fallback = () =>
    pending.q && !files.length
      ? location.replace('https://www.google.com/search?udm=50&q=' + encodeURIComponent(pending.q))
      : cover.remove();

  // Start as soon as the input exists instead of waiting for the whole page
  const findInput = () => [...document.querySelectorAll('textarea')].find((t) => t.offsetParent);
  let input = null;
  for (let i = 0; i < 150 && !input; i++) {
    input = findInput();
    if (!input) await sleep(80);
  }
  if (!input) return fallback();

  // The box around the input: where the image preview and the send button are
  const composer = () => {
    let el = findInput() || input;
    for (let i = 0; i < 8 && el.parentElement; i++) el = el.parentElement;
    return el;
  };
  // Each attachment shows in the box with a "Remove …" button (an image also
  // as a picture)
  const visible = (sel) => [...composer().querySelectorAll(sel)].filter((el) => el.offsetParent);
  const shown = () => Math.max(
    visible('img').length,
    visible('[aria-label]').filter((el) => /^(remove|xóa|xoá|gỡ|bỏ)\b/i.test(el.getAttribute('aria-label'))).length,
  );
  let shownBefore = 0;
  const uploading = () => [...composer().querySelectorAll('[aria-label]')]
    .some((el) => el.offsetParent && /upload|đang tải/i.test(el.getAttribute('aria-label')));
  const sendButton = () => [...composer().querySelectorAll('button')]
    .find((b) => b.offsetParent && !b.disabled && /^(send|gửi)\b/i.test(b.getAttribute('aria-label') || ''));

  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
  // What happened when, for the console if an image doesn't make it
  const log = [];
  const trace = (m) => log.push(`${Math.round(performance.now())}ms ${m}`);

  // The box is in the page's HTML long before Google's code that handles a
  // paste or the menu has loaded, and anything done before that is lost:
  // wait for the page to finish loading and the box's own buttons
  const pageReady = async () => {
    for (let t = 0; t < 15000 && document.readyState !== 'complete'; t += 100) await sleep(100);
    for (let t = 0; t < 5000 && !composer().querySelector('button[aria-label]'); t += 100) await sleep(100);
    await sleep(400);
    trace('ready');
  };
  if (files.length || pending.model > 0) await pageReady();

  // The model: Google's page always starts on the first one
  const menuItems = () => [...document.querySelectorAll('[role="menuitemradio"]')].filter((el) => el.getClientRects().length);
  if (pending.model > 0) {
    const btn = visible('button[aria-label]').find((b) => /model|mô hình/i.test(b.getAttribute('aria-label')));
    if (btn) {
      btn.click();
      for (let t = 0; t < 2500 && !menuItems().length; t += 100) await sleep(100);
      const item = menuItems()[pending.model];
      if (item && item.getAttribute('aria-checked') !== 'true') item.click();
      await sleep(300);
      if (menuItems().length) {
        // Still open (it was already the one): close it
        document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
        await sleep(200);
      }
      trace(item ? `model ${pending.model + 1}` : 'model: no menu');
    } else {
      trace('model: no button');
    }
  }

  // Attachments: pasted one at a time, as a person would; again if one didn't take
  let withImage = false;
  if (files.length) {
    shownBefore = shown();
    for (const [n, f] of files.entries()) {
      // The data URL back into a file (no fetch: the page's rules could block it)
      const [head, b64] = f.url.split(',');
      const type = /^data:([^;,]+)/.exec(head)?.[1] || 'application/octet-stream';
      const file = new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], f.name, { type });
      const want = shownBefore + n + 1;
      for (let attempt = 0; attempt < 3 && shown() < want; attempt++) {
        const dt = new DataTransfer();
        dt.items.add(file);
        input = findInput() || input;
        input.focus();
        input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
        for (let t = 0; t < 2500 && shown() < want; t += 100) await sleep(100);
      }
      trace(`${f.name}: ${shown() >= want ? 'shown' : 'not shown'}`);
    }
    if (shown() < shownBefore + files.length) {
      // Sending the question without all of them gets a wrong answer: leave
      // it typed in the box instead, for the rest to be added by hand
      console.warn('[HW New Tab] Could not paste every attachment into AI Mode', log);
      input = findInput() || input;
      setValue.call(input, pending.q || '');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
      return cover.remove();
    }
    withImage = true;
    withImageSent = () => shown() <= shownBefore; // they leave the box once sent
    // Sending before the uploads finish would drop them
    await sleep(300);
    for (let t = 0; t < 30000 && uploading(); t += 150) await sleep(150);
    trace('uploaded');
  }

  const typeAndSubmit = () => {
    input = findInput() || input;
    input.focus();
    setValue.call(input, pending.q || '');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    // An image with no text may not go on Enter: use the send button then
    const send = withImage && !pending.q && sendButton();
    if (send) return send.click();
    input.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true,
    }));
  };
  // Check often, but give each attempt the full 1.5s before typing again so a
  // slow first submit is never sent twice
  const waitSubmitted = async (ms) => {
    for (let t = 0; t < ms; t += 100) {
      if (submitted()) return true;
      await sleep(100);
    }
    return submitted();
  };

  // Retry a few times in case Google's handlers weren't attached yet
  for (let attempt = 0; attempt < 5; attempt++) {
    typeAndSubmit();
    if (await waitSubmitted(1500)) {
      trace('sent');
      if (pending.model > 0 || files.length) console.info('[HW New Tab] AI Mode handoff:', log.join(' → '));
      // Let the question bubble render under the cover, and let the cover's
      // own animation finish so it never cuts off halfway
      await sleep(Math.max(250, 950 - (performance.now() - shownAt)));
      return cover.remove();
    }
  }
  fallback();
})();
