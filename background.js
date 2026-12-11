// Background worker:
//  - 'run': inject engine.js into the game tab (MAIN world) and start its page-side loop
//  - 'stopRun': stop the page-side loop
//  - 'trustedClick': trusted CDP mouse click via chrome.debugger (menu buttons)
//  - 'status': read window.__ctAutoStatus from the page
async function ensureEngine(tabId) {
  const has = await chrome.scripting.executeScript({
    target: { tabId: tabId },
    func: function () { return typeof window.__ctAutoTick === 'function' && typeof window.__ctAutoRun === 'function' && typeof window.__ctRaceArm === 'function' && window.__ctEngineVer === '3.7.26'; },
    world: 'MAIN'
  });
  if (!has || !has[0] || !has[0].result) {
    await chrome.scripting.executeScript({
      target: { tabId: tabId },
      files: ['engine.js'],
      world: 'MAIN'
    });
  }
}

let lastBadgeState = null;

function ctBadgeTotals(st) {
  if (!st) return null;
  if (st.sessionKnown) return { money: st.sessionCoins, xp: st.sessionXp, xpKnown: true };
  if (st.coinsDelta != null) return { money: st.coinsDelta, xp: null, xpKnown: false };
  return null;
}

// Toolbar icon: icon only, no badge text — the session money/XP info
// lives in the hover tooltip. The icon click toggles the overlay
// (see onClicked below).
function ctUpdateBadge(st) {
  try {
    if (!chrome.action) return;
    const t = ctBadgeTotals(st);
    const moneyTxt = t && t.money != null ? (t.money >= 0 ? '+$' : '-$') + Math.abs(Math.round(t.money)).toLocaleString('en-US') : null;
    const xpTxt = t && t.xpKnown ? '+' + t.xp + ' XP' : null;
    if (st && st.running) {
      lastBadgeState = st;
      chrome.action.setBadgeText({ text: '' });
      chrome.action.setTitle({ title: 'Car Town Auto' + (moneyTxt ? '\n' + moneyTxt + ' coins' + (xpTxt ? ' • ' + xpTxt : ' • XP —') + ' since Start' : '') });
    } else {
      chrome.action.setBadgeText({ text: '' });
      chrome.action.setTitle({ title: 'Car Town Auto' + (moneyTxt ? '\nLast session: ' + moneyTxt + ' coins' + (xpTxt ? ' • ' + xpTxt : '') : '') });
    }
  } catch (e) {}
}

async function trustedClick(tabId, x, y) {
  const target = { tabId: tabId };
  await chrome.debugger.attach(target, '1.3');
  try {
    await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
      type: 'mousePressed', x: x, y: y, button: 'left', buttons: 1, clickCount: 1
    });
    await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
      type: 'mouseReleased', x: x, y: y, button: 'left', buttons: 0, clickCount: 1
    });
  } finally {
    try { await chrome.debugger.detach(target); } catch (e) {}
  }
}

chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  (async function () {
    try {
      const senderTabId = sender.tab && sender.tab.id;

      if (msg.type === 'run') {
        const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
        const tabId = msg.tabId || senderTabId || (tabs[0] && tabs[0].id);
        if (!tabId) { sendResponse({ ok: false, error: 'no tab' }); return; }
        await ensureEngine(tabId);
        await chrome.scripting.executeScript({
          target: { tabId: tabId },
          func: function (j, w) { return window.__ctAutoRun(j, w, 8000); },
          args: [msg.job || 'carwash', msg.workerCount || 0],
          world: 'MAIN'
        });
        ctUpdateBadge({ running: true, sessionKnown: false, coinsDelta: 0 });
        sendResponse({ ok: true });
      } else if (msg.type === 'stopRun') {
        const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
        const tabId = msg.tabId || senderTabId || (tabs[0] && tabs[0].id);
        if (!tabId) { sendResponse({ ok: false, error: 'no tab' }); return; }
        await chrome.scripting.executeScript({
          target: { tabId: tabId },
          func: function () { if (window.__ctAutoStop) window.__ctAutoStop(); },
          world: 'MAIN'
        });
        ctUpdateBadge(lastBadgeState ? Object.assign({}, lastBadgeState, { running: false }) : { running: false });
        sendResponse({ ok: true });
      } else if (msg.type === 'raceArm' || msg.type === 'raceStop' || msg.type === 'raceCfg') {
        const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
        const tabId = msg.tabId || senderTabId || (tabs[0] && tabs[0].id);
        if (!tabId) { sendResponse({ ok: false, error: 'no tab' }); return; }
        if (msg.type === 'raceArm') {
          await ensureEngine(tabId);
          await chrome.scripting.executeScript({
            target: { tabId: tabId },
            func: function (c) { if (window.__ctRaceArm) window.__ctRaceArm(c); },
            args: [msg.cfg || {}],
            world: 'MAIN'
          });
        } else if (msg.type === 'raceStop') {
          await chrome.scripting.executeScript({
            target: { tabId: tabId },
            func: function () { if (window.__ctRaceStop) window.__ctRaceStop(); },
            world: 'MAIN'
          });
        } else {
          await chrome.scripting.executeScript({
            target: { tabId: tabId },
            func: function (c) { if (window.__ctRaceCfg) window.__ctRaceCfg(c); },
            args: [msg.cfg || {}],
            world: 'MAIN'
          });
        }
        sendResponse({ ok: true });
      } else if (msg.type === 'trustedClick') {
        if (!senderTabId) { sendResponse({ ok: false, error: 'no sender tab' }); return; }
        await trustedClick(senderTabId, msg.x, msg.y);
        sendResponse({ ok: true });
      } else if (msg.type === 'status') {
        const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
        const tabId = msg.tabId || senderTabId || (tabs[0] && tabs[0].id);
        if (!tabId) { sendResponse({ ok: false, error: 'no active tab' }); return; }
        await ensureEngine(tabId);
        const res = await chrome.scripting.executeScript({
          target: { tabId: tabId },
          // Scan-only tick: live bay status even when jobs aren't started.
          func: function () { return window.__ctAutoTick ? window.__ctAutoTick(null, 0, true) : (window.__ctAutoStatus || null); },
          world: 'MAIN'
        });
        const st = res && res[0] ? res[0].result : null;
        ctUpdateBadge(st);
        sendResponse({ ok: true, status: st });
      } else {
        sendResponse({ ok: false, error: 'unknown message' });
      }
    } catch (e) {
      sendResponse({ ok: false, error: String((e && e.message) || e) });
    }
  })();
  return true;
});

// No popup: the in-page overlay is the only UI, so the toolbar icon toggles
// it. If the content script isn't in the tab yet (opened before install or
// update), inject it — the freshly built overlay starts visible, which is
// the state a click wants, so no toggle message follows the injection.
chrome.action.onClicked.addListener(async function (tab) {
  if (!tab || !tab.id || !/^https:\/\/cartown\.fbgamesweb\.com\//.test(tab.url || '')) return;
  try {
    await chrome.tabs.sendMessage(tab.id, { type: 'ctToggleOverlay' });
  } catch (e) {
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
    } catch (e2) {}
  }
});
