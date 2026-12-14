// Dia (and some other Chromium browsers) ignore `chrome_url_overrides.newtab`
// and open their own start page instead. Redirect those tabs to our page.
const NEWTAB_URL = chrome.runtime.getURL('newtab.html');

function isBrowserNewTab(url) {
  if (!url) return false;
  return (
    url.startsWith('chrome://start-page') || // Dia: chrome://start-page/<uuid>
    url === 'chrome://newtab/' ||
    url === 'chrome://new-tab-page/'
  );
}

function redirect(tabId, url) {
  if (isBrowserNewTab(url)) {
    chrome.tabs.update(tabId, { url: NEWTAB_URL }).catch(() => {});
  }
}

// Fastest path: catch the tab as soon as it is created
chrome.tabs.onCreated.addListener((tab) => redirect(tab.id, tab.pendingUrl || tab.url));

// Fallback: catch it when the URL is committed
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => redirect(tabId, changeInfo.url));
