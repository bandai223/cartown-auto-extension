// Car Town Auto engine v2 - injected into the game's MAIN world, called per tick
// by content.js via the background worker.
//
// Verified live:
//  - Game-native MouseEvent dispatched on a WorkBayFloorObj works (opens menu, collects).
//  - Game-native dispatch on the Service Menu Start TextButton does NOT reliably
//    trigger it. Start buttons must be clicked with trusted CDP input (debugger),
//    at client coords computed below from the button's stage-global position.
//    Calibration (2344x1246 canvas): Car Wash Start stage (292,458) -> client (1035,900);
//    Fuzzy Dice Start stage (145,458) -> client (~770,900).
//
// Bay states: WorkBayFloorObj._stateType 0=empty, 1=Car Wash running,
//             2=other long job, 3=ready to collect (coin icon),
//             4=expired/spoiled job — click to collect, then bay is empty.
window.__ctEngineVer = '3.24.2';
window.__ctBayJobs = window.__ctBayJobs || {};
window.__ctSetBayJobs = function (map, defaultJob) {
  // Worker task IDs in the overlay's CT_JOBS catalog.
  const ids = new Set('2 4 5 10 11 12 13 14 15 16 17 18 19 20 21 23 24 25 26 27 28 29 31 32 33 35 46 47 48 49 50 51 52 53 54 55 56 57 58 59 60 61 62 63 fuzzy carwash'.split(' '));
  const valid = id => (typeof id === 'string' || typeof id === 'number') && ids.has(String(id));
  const jobs = {};
  const splits = {};
  for (const [key, value] of Object.entries(map || {})) {
    if (!/^(h:.+|n:\d+)$/.test(key)) continue;
    const list = Array.isArray(value) ? value : value?.ids;
    if (Array.isArray(list)) {
      const pool = [...new Set(list.filter(valid).map(String))].slice(0, 5);
      if (pool.length) jobs[key] = pool;
      const shares = value.shares;
      if (Array.isArray(shares) && list.length === pool.length && shares.length === pool.length &&
          shares.every(n => Number.isInteger(n) && n > 0) && shares.reduce((a,b) => a+b, 0) === 100) {
        splits[key] = shares.slice();
      }
    } else if (valid(value)) jobs[key] = value;
  }
  window.__ctBayJobs = jobs;
  window.__ctBaySplits = splits;
  if (valid(defaultJob)) window.__ctDefaultJob = defaultJob;
};
window.__ctAutoStop = function () {
  window.__ctPendingBay = null;
  if (window.__ctAutoTimer) clearInterval(window.__ctAutoTimer);
  window.__ctAutoTimer = null;
  window.__ctSetJobInterval = null;
  if (window.__ctAutoVisHandler) {
    document.removeEventListener('visibilitychange', window.__ctAutoVisHandler);
    window.__ctAutoVisHandler = null;
  }
  window.__ctAutoStatus = null;
  window.__ctCollectSince = {};
};

// Page-side loop (MAIN world): survives extension reloads/orphaned content scripts.
// Trusted-click requests are bridged to the content script via a DOM event + dataset.
window.__ctAutoRun = function (job, workerCount, intervalMs, maxIntervalMs) {
  window.__ctPendingBay = null;
  window.__ctDefaultJob = job;
  if (window.__ctAutoTimer) clearInterval(window.__ctAutoTimer);
  window.__ctCollectSince = {};
  // Session tally for the toolbar badge: money/XP added by auto jobs since
  // this Start, plus the coin-balance baseline for the net-delta fallback.
  window.__ctSession = { coins: 0, xp: 0, known: false };
  window.__ctCoinsBase = null;
  let lastDoTick = 0;
  let clickRepeats = 0, lastClickAction = '';
  const doTick = function () {
    // Debounce: the visibility handler and the scheduled tick can land within
    // ms of each other; two clicks back-to-back make the 2nd one hit the bay
    // and open its menu ("work in progress") instead of the intended target.
    const nowD = Date.now();
    if (nowD - lastDoTick < 1200) return;
    lastDoTick = nowD;
    const st = window.__ctAutoTick(window.__ctDefaultJob, workerCount);
    if (!st || !st.click) { clickRepeats = 0; lastClickAction = ''; return; }
    // Default: press the game canvas directly (same method as the race buttons).
    // The debugger path shows a browser-wide banner, so it is opt-in only.
    if (document.documentElement.dataset.ctBackup !== '1') {
      const canvas = document.querySelector('canvas');
      const opts = { bubbles: true, cancelable: true, clientX: st.click.x, clientY: st.click.y, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0 };
      canvas.dispatchEvent(new PointerEvent('pointerdown', Object.assign({ buttons: 1 }, opts)));
      canvas.dispatchEvent(new PointerEvent('pointerup', Object.assign({ buttons: 0 }, opts)));
      clickRepeats = st.action === lastClickAction ? clickRepeats + 1 : 1;
      lastClickAction = st.action;
      if (clickRepeats >= 3) st.action = 'Could not press the game button. Turn on Backup clicks in the Jobs tab.';
    } else {
      const payload = JSON.stringify({ x: st.click.x, y: st.click.y, t: Date.now() });
      try {
        document.documentElement.setAttribute('data-ct-click', payload);
        document.dispatchEvent(new CustomEvent('ctAutoClick', { detail: { x: st.click.x, y: st.click.y, t: Date.now() } }));
      } catch (e) {}
      st.action += ' [trusted click bridged to extension]';
    }
  };
  // Randomized tick delay: each tick waits a random time between min and max.
  window.__ctSetJobInterval = function (ms, maxMs) {
    if (window.__ctAutoTimer) { clearTimeout(window.__ctAutoTimer); clearInterval(window.__ctAutoTimer); }
    const lo = Math.max(500, Number(ms) || 8000);
    const hi = Math.max(lo, Number(maxMs) || lo);
    const schedule = function () {
      const delay = lo + Math.floor(Math.random() * (hi - lo + 1));
      window.__ctLastDelayMs = delay; // exposed on status so the overlay can log each random interval
      window.__ctAutoTimer = setTimeout(function () { doTick(); schedule(); }, delay);
    };
    schedule();
  };
  window.__ctSetJobInterval(intervalMs, maxIntervalMs);
  // Tick immediately when the game tab becomes visible again, so a deferred
  // Start click isn't stuck waiting up to a full interval.
  if (window.__ctAutoVisHandler) document.removeEventListener('visibilitychange', window.__ctAutoVisHandler);
  window.__ctAutoVisHandler = function () { if (!document.hidden) doTick(); };
  document.addEventListener('visibilitychange', window.__ctAutoVisHandler);
  doTick();
  return true;
};

window.__ctAutoTick = function (job, workerCount, scanOnly) {
  job = job || 'carwash';
  workerCount = parseInt(workerCount, 10) || 0; // 0 = unlimited
  const prevStatus = window.__ctAutoStatus || null;
  const root = (window.__ctPlayerState || {}).stage;
  const status = { running: true, job: job, workerCount: workerCount, activeJobs: 0, last: Date.now(), action: 'idle', bays: [], baysDetailed: [], ready: [], coins: '', coinsNow: null, coinsDelta: null, sessionCoins: 0, sessionXp: 0, sessionKnown: false, click: null, playerLevel: window.__ctAutoPlayerLevel || null, lockedJobs: {}, nextDelayMs: window.__ctLastDelayMs || null };
  window.__ctAutoStatus = status;
  if (!root) { status.action = 'no game stage found'; return status; }

  const bays = [], starts = [], trackers = [], jobCards = [], pageDots = [];
  let menuOpen = false, runningMenu = false, maxWorkers = false, serviceMenuHead = null;
  const seen = new Set();
  let q = [root];
  while (q.length) {
    const next = [];
    for (const o of q) {
      if (!o || seen.has(o)) continue;
      seen.add(o);
      const cn = (o.constructor && o.constructor.name) || '';
      try {
        if (cn === 'WorkBayFloorObj') {
          let gx = 0, gy = 0, gp = o;
          for (let i = 0; i < 16 && gp; i++) { gx += gp._x || 0; gy += gp._y || 0; gp = gp._parent; }
          bays.push({ h: o._h, state: o._stateType, obj: o, x: gx, y: gy });
        } else if (cn === 'TextField') {
          const t = o._text || o.text || '';
          if (t === 'Start' && visibleChain(o)) {
            let x = 0, y = 0, p = o;
            for (let i = 0; i < 16 && p; i++) { x += p._x || 0; y += p._y || 0; p = p._parent; }
            starts.push({ x: x, y: y });
          } else if (t === 'Max Workers Hired' && visibleChain(o)) {
            maxWorkers = true;
          } else if (t.indexOf('Done in:') === 0 && visibleChain(o)) {
            // Map tracker countdown labels are not the Service Menu — ignore them.
            // A menu countdown counts as "still running" only if it is > 0
            // (an empty bay's menu can still show a zero/preview timer).
            let inTracker = false, pp2 = o;
            for (let i = 0; i < 16 && pp2; i++) { if (((pp2.constructor && pp2.constructor.name) || '') === 'SpoilableHomeTownWorkBayTaskTracker') { inTracker = true; break; } pp2 = pp2._parent; }
            if (!inTracker) {
              menuOpen = true;
              const nums = (t.slice(8).match(/\d+/g) || []).map(Number);
              const secs = nums.length ? nums.reduce(function (a, n) { return a * 60 + n; }, 0) : 0;
              if (secs > 0) runningMenu = true;
            }
          }
        } else if (cn === 'UIServiceMenuHead' && o._visible) {
          serviceMenuHead = o;
          menuOpen = true;
        } else if (cn === 'SpoilableHomeTownWorkBayTaskTracker') {
          let gx = 0, gy = 0, gp = o;
          for (let i = 0; i < 16 && gp; i++) { gx += gp._x || 0; gy += gp._y || 0; gp = gp._parent; }
          trackers.push({ name: (o._workerTask || {}).name || 'job', x: gx, y: gy, task: o._task || null });
          if (o._task && o._task.readyToCollect) status.ready.push((o._workerTask || {}).name || 'job');
        } else if (cn === 'WorkBayTaskSprite') {
          // Job card in the Service Menu carousel: capture identity + its Start button position.
          let startPos = null;
          const s3 = new Set(); let q3 = [o];
          while (q3.length && !startPos) {
            const n3 = [];
            for (const oo of q3) {
              if (!oo || s3.has(oo)) continue; s3.add(oo);
              if ((oo.constructor && oo.constructor.name) === 'TextField' && (oo._text || oo.text || '') === 'Start' && visibleChain(oo)) {
                let sx = 0, sy = 0, pp = oo;
                for (let i = 0; i < 16 && pp; i++) { sx += pp._x || 0; sy += pp._y || 0; pp = pp._parent; }
                startPos = { x: sx, y: sy };
              }
              const ch3 = oo._children || oo.children;
              if (Array.isArray(ch3)) n3.push.apply(n3, ch3);
            }
            q3 = n3;
          }
          const t = o._task || {};
          jobCards.push({ id: t._workerTaskID, title: t._title || '', locked: !!o._isLocked, minLevel: t._minLevel, start: startPos, page: Math.floor(jobCards.length / 4) });
        } else if (cn === 'UIRadioButton' && o.buttonMode) {
          let gx = 0, gy = 0, gp = o;
          for (let i = 0; i < 16 && gp; i++) { gx += gp._x || 0; gy += gp._y || 0; gp = gp._parent; }
          if (gy > 500 && gy < 530 && gx > 200 && gx < 560 && visibleChain(o)) pageDots.push({ x: gx, y: gy });
        }
      } catch (e) {}
      const ch = o._children || o.children;
      if (Array.isArray(ch)) next.push.apply(next, ch);
    }
    q = next;
    if (seen.size > 80000) break;
  }
  bays.sort(function (a, b) { return a.h - b.h; });
  status.bays = bays.map(function (b) { return b.state; });
  pageDots.sort(function (a, b) { return a.x - b.x; });
  jobCards.forEach(function (c) { if (c.id != null) status.lockedJobs[c.id] = c.locked; });
  // Infer player level from menu cards (highest unlocked minLevel); cache across ticks.
  let inferredLevel = 0;
  jobCards.forEach(function (c) { if (!c.locked && c.minLevel > inferredLevel) inferredLevel = c.minLevel; });
  if (inferredLevel > 0) { window.__ctAutoPlayerLevel = inferredLevel; status.playerLevel = inferredLevel; }
  const stateLabels = { 0: 'Empty', 1: 'Working', 2: 'Busy', 3: 'Finished', 4: 'Expired' };
  status.baysDetailed = bays.map(function (b, i) {
    let jobName = null, bestD = 250;
    trackers.forEach(function (tr) {
      const d = Math.hypot(tr.x - b.x, tr.y - b.y);
      if (d < bestD) { bestD = d; jobName = tr.name; }
    });
    return { bay: i + 1, h: b.h, state: b.state, label: stateLabels[b.state] || ('State ' + b.state), job: (b.state === 1 || b.state === 3 || b.state === 4) ? jobName : null };
  });
  // Jobs occupying a worker: running (1), ready (3) and expired (4) all keep
  // their worker until collected in step 2 below.
  status.activeJobs = bays.filter(function (b) { return b.state === 1 || b.state === 3 || b.state === 4; }).length;
  const workerLimit = workerCount > 0 ? workerCount : Infinity;
  const coinsEl = document.querySelector('#header-coins');
  status.coins = coinsEl ? coinsEl.textContent : '';
  const coinsNum = parseInt(String(status.coins).replace(/[^0-9-]/g, ''), 10);
  if (!isNaN(coinsNum)) {
    status.coinsNow = coinsNum;
    // Baseline is captured by the first real-run tick (timer already set),
    // so scan-only polls before Start don't move the goalposts.
    if (window.__ctAutoTimer && window.__ctCoinsBase == null) window.__ctCoinsBase = coinsNum;
    if (window.__ctCoinsBase != null) status.coinsDelta = coinsNum - window.__ctCoinsBase;
  }
  const sess0 = window.__ctSession || (window.__ctSession = { coins: 0, xp: 0, known: false });
  status.sessionCoins = sess0.coins; status.sessionXp = sess0.xp; status.sessionKnown = sess0.known;

  if (scanOnly) {
    // Read-only bay scan for overlay status polling: live bays always
    // show, even when job automation was never started. Returns before any
    // click/collect/start action below — never touches the game.
    status.running = !!window.__ctAutoTimer;
    if (prevStatus) {
      if (prevStatus.job != null) status.job = prevStatus.job;
      if (prevStatus.workerCount != null) status.workerCount = prevStatus.workerCount;
      if (prevStatus.action) status.action = prevStatus.action;
    } else {
      status.job = null;
      status.action = '';
    }
    return status;
  }

  function bayKeyOf(b) {
    return b.h != null ? 'h:' + b.h : 'n:' + (bays.indexOf(b) + 1);
  }
  if (!bays.length && window.__ctPendingBay) {
    status.action = 'Waiting for work bays to reload';
    return status;
  }
  if ((serviceMenuHead && window.__ctPendingMenu && serviceMenuHead !== window.__ctPendingMenu) ||
      !bays.some(b => b.state === 0 && bayKeyOf(b) === window.__ctPendingBay)) {
    window.__ctPendingBay = null;
  }
  window.__ctPendingMenu = window.__ctPendingBay ? serviceMenuHead : null;
  function clickObj(o) {
    for (const t of ['mousedown', 'mouseup', 'click']) {
      try { o.dispatchEvent(new MouseEvent(t, true, false, 0, 0)); } catch (e) {}
    }
  }
  function visibleChain(o) {
    let p = o;
    for (let i = 0; i < 16 && p; i++) { if (p._visible === false) return false; p = p._parent; }
    return true;
  }
  function toClient(sx, sy) {
    const c = document.querySelector('canvas');
    const r = c.getBoundingClientRect();
    // Game stage size (from CarTownMain): 760 × 700. Scale independently
    // on width & height so it works if the canvas is stretched non-uniformly.
    const scaleX = r.width / 760;
    const scaleY = r.height / 700;
    // Stage is centered in the canvas if aspect differs.
    const offX = r.x + Math.max(0, (r.width - 760 * Math.min(scaleX, scaleY)) / 2);
    const offY = r.y + Math.max(0, (r.height - 700 * Math.min(scaleX, scaleY)) / 2);
    // Empirical fudge from live calibration at 2344×1301: +20 X, +30 Y on stage coords.
    return {
      x: Math.round(offX + sx * Math.min(scaleX, scaleY) + 20),
      y: Math.round(offY + sy * Math.min(scaleX, scaleY) + 30)
    };
  }

  // 1) Max Workers popup: ask background for a trusted click on its X (proven coords, scaled).
  if (maxWorkers) {
    status.click = {
      x: Math.round(window.innerWidth * 1575 / 2344),
      y: Math.round(window.innerHeight * 325 / 1301)
    };
    status.action = 'closing Max Workers popup (trusted click requested)';
    return status;
  }

  // 2) Ready bay (coin icon, state 3) or expired job (state 4, left uncollected
  //    too long): click to collect via bay dispatch (verified works, even with
  //    menu open). Collecting an expired job frees the bay (it becomes empty).
  //    Stability delay: click only after the same bay has stayed in state 3/4
  //    for >=5s across automation ticks (one 8s tick). Clicking the instant the
  //    state flips sometimes opens the Service Menu instead of collecting.
  const readyBay = bays.find(function (b) { return b.state === 3; });
  const expiredBay = bays.find(function (b) { return b.state === 4; });
  const collectBay = readyBay || expiredBay;
  const collectSince = window.__ctCollectSince || (window.__ctCollectSince = {});
  if (collectBay) {
    const cKey = (collectBay.h != null ? collectBay.h : bays.indexOf(collectBay)) + ':' + collectBay.state;
    Object.keys(collectSince).forEach(function (k) { if (k !== cKey) delete collectSince[k]; });
    const nowC = Date.now();
    if (!collectSince[cKey]) collectSince[cKey] = nowC;
    if (nowC - collectSince[cKey] < 5000) {
      status.action = (collectBay.state === 4 ? 'expired' : 'finished') + ' job on bay h=' + collectBay.h + ' — waiting briefly before collecting (avoid opening menu early)';
      return status;
    }
    delete collectSince[cKey];
    // Session tally for the toolbar badge: payout/XP of the job being
    // collected (finished jobs only — expired ones pay nothing), read from
    // its task: the tracker nearest this bay, else the bay's own task.
    // Field names vary by build, so try the known shapes.
    if (collectBay.state === 3) {
      try {
        let tTask = (collectBay.obj && collectBay.obj._task) || null, bestD2 = 250;
        trackers.forEach(function (tr) {
          const d2 = Math.hypot(tr.x - collectBay.x, tr.y - collectBay.y);
          if (d2 < bestD2) { bestD2 = d2; if (tr.task) tTask = tr.task; }
        });
        const numField = function (t, names) {
          if (!t) return null;
          for (let i = 0; i < names.length; i++) {
            const v = t[names[i]];
            if (typeof v === 'number' && isFinite(v)) return v;
            if (typeof v === 'string' && v.trim() !== '' && !isNaN(Number(v))) return Number(v);
          }
          return null;
        };
        const earnsN = numField(tTask, ['_earns', 'earns', '_payout', 'payout', '_coins', 'coins', '_reward', 'reward', '_money', 'money']);
        const xpN = numField(tTask, ['_xpGains', 'xpGains', '_xp', 'xp', '_experience', 'experience', '_rewardXp', 'rewardXp']);
        const sess2 = window.__ctSession || (window.__ctSession = { coins: 0, xp: 0, known: false });
        if (earnsN != null) { sess2.coins += earnsN; sess2.known = true; }
        if (xpN != null) { sess2.xp += xpN; sess2.known = true; }
        status.sessionCoins = sess2.coins; status.sessionXp = sess2.xp; status.sessionKnown = sess2.known;
      } catch (e) {}
    }
    clickObj(collectBay.obj);
    status.action = (collectBay.state === 4 ? 'collected expired job' : 'collected finished job') + ' on bay h=' + collectBay.h;
    return status;
  }
  window.__ctCollectSince = {};

  // 3) Running-bay menu open (positive "Done in:" countdown): that bay's job is
  //    NOT finished yet — never click Start in this menu (it opened a bit
  //    early). Wait; collecting (step 2) still works with this menu open.
  //    If an empty bay exists, fall through so job selection still works.
  if (menuOpen && runningMenu && !bays.some(function (b) { return b.state === 0; })) {
    status.action = 'open bay menu shows a job still running (Done in: …) — waiting, not starting early';
    return status;
  }

  // 4) Service Menu open: click the selected job's own Start button.
  //    job may be 'fuzzy' (id 2), 'carwash' (id 4), or a workerTaskID from the overlay dropdown.
  //    If that job's card is scrolled off-screen, first click its page dot.
  //    Respect the user's available-worker limit: never exceed it.
  const emptyBay = bays.find(b => b.state === 0);
  const key = menuOpen ? window.__ctPendingBay : emptyBay && bayKeyOf(emptyBay);
  const override = key && window.__ctBayJobs[key];
  const toId = s => s === 'fuzzy' ? 2 : s === 'carwash' ? 4 : Number(s);
  let selected = override || job;
  if (Array.isArray(override)) {
    // Draw once per menu, keeping the same target through carousel navigation.
    selected = null;
    if (menuOpen) {
      const available = override.filter(id => jobCards.some(c => c.id === toId(id) && !c.locked));
      if (!available.length) {
        status.action = 'No selected jobs available for this bay. Check job locks or edit its list.';
        return status;
      }
      const shares = window.__ctBaySplits?.[key];
      const signature = JSON.stringify([key, override, shares]);
      const pick = window.__ctBayPick;
      if (pick && pick.signature === signature && available.includes(pick.id)) selected = pick.id;
      else {
        const weight = id => shares ? shares[override.indexOf(id)] : 1;
        const total = available.reduce((sum,id) => sum + weight(id), 0);
        let draw = Math.random() * total;
        selected = available.find(id => (draw -= weight(id)) < 0);
      }
      window.__ctBayPick = { signature, id: selected };
    }
  } else window.__ctBayPick = null;
  status.job = selected;
  const targetId = selected == null ? null : toId(selected);
  const card = targetId != null ? jobCards.find(function (c) { return c.id === targetId; }) : null;
  if (menuOpen && card && card.locked) {
    status.action = 'selected job "' + card.title + '" is locked (unlock Lv ' + card.minLevel + ') — pick an unlocked job';
    return status;
  }
  if (menuOpen && (card || starts.length) && status.activeJobs >= workerLimit) {
    status.action = 'waiting: worker limit reached (' + status.activeJobs + '/' + workerCount + ' jobs running)';
    return status;
  }
  if (menuOpen && card) {
    if (card.start && card.start.x >= 0 && card.start.x <= 760 && card.start.y >= 0 && card.start.y <= 700) {
      status.click = toClient(card.start.x, card.start.y);
      status.action = 'requesting trusted click on ' + card.title + ' Start at ' + status.click.x + ',' + status.click.y + (key ? ' for bay ' + key : '');
      return status;
    }
    const dot = pageDots[card.page];
    if (dot) {
      status.click = toClient(dot.x, dot.y);
      status.action = 'switching Service Menu to page ' + (card.page + 1) + ' for ' + card.title;
      return status;
    }
    status.action = card.title + ' Start is off-screen and page dots not found';
    return status;
  }
  if (menuOpen && override) {
    status.action = 'Waiting for assigned job ' + selected + ' in the Service Menu';
    return status;
  }
  if (menuOpen && starts.length && (targetId === 2 || targetId === 4) && !jobCards.length) {
    const s = starts[targetId === 2 ? 0 : 1];
    if (!s) return status;
    status.click = toClient(s.x, s.y);
    status.action = 'requesting trusted click on ' + (targetId === 2 ? 'Fuzzy Dice' : 'Car Wash') + ' Start (fallback) at ' + status.click.x + ',' + status.click.y;
    return status;
  }

  // 5) Empty bay: open the Service Menu via bay dispatch (verified works),
  //    unless the available-worker limit is already reached OR menu is already open.
  if (card && card.locked) {
    status.action = 'selected job "' + card.title + '" is locked (unlock Lv ' + card.minLevel + ') — pick an unlocked job';
    return status;
  }
  if (emptyBay && status.activeJobs >= workerLimit) {
    status.action = 'waiting: worker limit reached (' + status.activeJobs + '/' + workerCount + ' wash/dice jobs running)';
    return status;
  }
  if (emptyBay && menuOpen) {
    status.action = 'menu already open, waiting for Start click';
    return status;
  }
  if (emptyBay) {
    window.__ctBayPick = null;
    window.__ctPendingMenu = null;
    window.__ctPendingBay = bayKeyOf(emptyBay);
    clickObj(emptyBay.obj);
    status.action = 'opened Service Menu on empty bay h=' + emptyBay.h;
    return status;
  }

  status.action = 'all bays busy, waiting';
  return status;
};

// ---------------------------------------------------------------------------
// Race autoplay (MAIN world): tracks the practice-race gauge needle sprite
// and times synthetic presses in-page. Calibrated live (sweep script, 3 races):
//  - Needle = Sprite in ShiftGauge; angle = _rotationX (radians), also exposed
//    as needle.rotation degrees. Resets to ~0deg at EVERY gear start and
//    sweeps up ~0.147deg/ms (parks at 342deg). Click each gear as the sweep
//    crosses the target — do not carry angle assumptions across gears.
//  - Green segment: tracked LIVE per gear. Every tick the green window is
//    re-read from the gauge graphics and the trigger recomputed as
//    needleR = greenMid360 - 99 (tip phi = 90 + needleR, screenshot-
//    calibrated at R~190 -> tip up; trigger aims ~9deg of phi before the
//    green mid). Usual window -29..-23 (mid360 334) -> trigger R235,
//    landing ~238deg. Gear-start readings can be mid-redraw transients in
//    some panel states, so readings are ignored for the first 60ms of a
//    gear (needle is below 10deg then, far from the green).
//  - Launch: click when the 4TH LIGHT comes on (its dimmer hides; the
//    "Click!" label flips on the same tick). Pointerdown at that moment,
//    pointerup ~40ms later -> "Bonus!~1530". A fixed-delay timer
//    (lightsStart+4091ms) and the label flip are guarded backups — the
//    timer only fires if the 4th light/green is actually on, so an early
//    anchor (missed Start press) can never waste the launch.
//  - Shifts: landing window is sharp — R 241-247deg scores 1533-1552
//    ("Perfect!"), ~238deg only ~750 (a bit early), 249deg->-8, 300deg->-433.
//    Trigger R241 (mid360-93) lands ~244deg center-window. Perfect practice
//    total ~6187 = launch ~1532 + 1552 x3 (verified in user's overlay log).
// Status/log go to the overlay via document CustomEvent 'ctRaceEvent';
// arming normally arrives via background 'raceArm' (injects this file first).
function fuelOf(S) {
  // Fuel HUD gauge (EnergyFuelHUDGauge): _amount / _maxAmount. Internal
  // only (no overlay fuel text): used to auto-cancel a race at 0 fuel.
  try {
    const f = S && S.fuelObj;
    if (f && typeof f._amount === 'number') return { amt: f._amount, max: (typeof f._maxAmount === 'number' ? f._maxAmount : null) };
  } catch (e) {}
  return { amt: null, max: null };
}
function ctClosePickerPopup() {
  // Close the "Choose your car!" popup if open (race cancel/stop): click
  // its IconButton close button via canvas pointer events (verified live
  // at stage ~(695,171)). Returns true if a close click was sent.
  try {
    const root = window.__ctPlayerState && window.__ctPlayerState.stage;
    if (!root) return false;
    const vis = function (o) { let p = o; for (let i = 0; i < 16 && p; i++) { if (p._visible === false) return false; p = p._parent; } return true; };
    const glob = function (o) { let x = 0, y = 0, p = o; for (let i = 0; i < 20 && p; i++) { x += p._x || 0; y += p._y || 0; p = p._parent; } return { x: x, y: y }; };
    let popup = null;
    const seen = new Set(); let q = [root];
    while (q.length && !popup) {
      const n = [];
      for (const o of q) {
        if (!o || typeof o !== 'object' || seen.has(o)) continue; seen.add(o);
        if ((o.constructor && o.constructor.name) === 'TownRacingSelectCarPopup' && vis(o)) { popup = o; break; }
        const ch = o._children || o.children;
        if (Array.isArray(ch)) n.push.apply(n, ch);
      }
      q = n;
      if (seen.size > 200000) break;
    }
    if (!popup) return false;
    let pt = null;
    const s2 = new Set(); let q2 = [popup];
    while (q2.length && !pt) {
      const n2 = [];
      for (const o of q2) {
        if (!o || typeof o !== 'object' || s2.has(o)) continue; s2.add(o);
        if ((o.constructor && o.constructor.name) === 'IconButton' && o.buttonMode && vis(o)) { pt = glob(o); break; }
        const ch = o._children || o.children;
        if (Array.isArray(ch)) n2.push.apply(n2, ch);
      }
      q2 = n2;
      if (s2.size > 60000) break;
    }
    if (!pt) pt = { x: 695, y: 171 };
    const cvs = document.querySelector('canvas');
    if (!cvs) return false;
    const r = cvs.getBoundingClientRect();
    const s = Math.min(r.width / 760, r.height / 700);
    const cx = r.x + Math.max(0, (r.width - 760 * s) / 2) + pt.x * s + 20;
    const cy = r.y + Math.max(0, (r.height - 700 * s) / 2) + pt.y * s + 30;
    try { cvs.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: cx, clientY: cy, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 1 })); } catch (e) {}
    try { cvs.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, clientX: cx, clientY: cy, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 0 })); } catch (e) {}
    return true;
  } catch (e) { return false; }
}
function raceStatusOf(S) {
  let norm = null;
  try { if (S.refs && S.refs.needle) { const d = (S.refs.needle._rotationX || 0) * 180 / Math.PI; norm = Math.round(((d % 360) + 360) % 360); } } catch (e) {}
  return {
    on: !!S.on, phase: S.phase, finished: !!S.finished, gear: S.refs && S.refs.sc ? S.refs.sc._gear : null,
    lbl: S.refs && S.refs.lbl ? (S.refs.lbl._text || '') : null,
    norm: norm, target: S.currentTarget || 241,
    diag: S.refs && S.refs.diag ? (S.refs.diag._text || '') : null,
    score: S.refs && S.refs.score ? (S.refs.score._text || '') : null,
    pts: S.refs && S.refs.sc ? S.refs.sc._points : null,
    launch: S.launchDiag || null,
    cars: S.carsCache || null, // my cars' HP list from the picker popup (desc)
    carHp: (S.cfg && S.cfg.carHp != null) ? S.cfg.carHp : null,
    maxHp: (S.cfg && S.cfg.maxHp != null) ? S.cfg.maxHp : null,
    launchShiftOnly: !!S.launchShiftOnly
  };
}
window.__ctRaceStop = function () {
  const S = window.__ctRaceState;
  if (!S) return;
  S.on = false;
  if (S.timer) clearInterval(S.timer);
  if (S.launchTimer) clearTimeout(S.launchTimer);
  try { ctClosePickerPopup(); } catch (e) {}
  try { document.dispatchEvent(new CustomEvent('ctRaceEvent', { detail: { type: 'status', status: raceStatusOf(S) } })); } catch (e) {}
};
window.__ctRaceCfg = function (cfg) {
  const S = window.__ctRaceState;
  if (!S || !cfg) return;
  if ('carHp' in cfg) S.cfg.carHp = (cfg.carHp == null || cfg.carHp === '') ? null : parseInt(cfg.carHp, 10);
  if ('maxHp' in cfg) S.cfg.maxHp = (cfg.maxHp == null || cfg.maxHp === '') ? null : parseInt(cfg.maxHp, 10);
  if (S.cfg.maxHp != null && S.cfg.maxHp <= 0) S.cfg.maxHp = null; // 0 = any opponent
  S.holdLogged = false;
  S.oppHoldLogged = false;
  try { document.dispatchEvent(new CustomEvent('ctRaceEvent', { detail: { type: 'status', status: raceStatusOf(S) } })); } catch (e) {}
};
window.__ctRaceArm = function (cfg) {
  // Tear down any previous race WITHOUT emitting a stop status: emitting
  // !on here made the overlay count re-arms as finished races.
  const oldS = window.__ctRaceState;
  if (oldS) {
    oldS.on = false;
    if (oldS.timer) clearInterval(oldS.timer);
    if (oldS.launchTimer) clearTimeout(oldS.launchTimer);
    try { ctClosePickerPopup(); } catch (e) {}
  }
  cfg = cfg || {};
  const S = {
    on: true, phase: 'waitStart', phaseT: Date.now(), retries: 0,
    cfg: {
      carHp: (cfg.carHp == null || cfg.carHp === '') ? null : parseInt(cfg.carHp, 10),
      maxHp: (cfg.maxHp == null || cfg.maxHp === '') ? null : parseInt(cfg.maxHp, 10)
    },
    launchShiftOnly: !!cfg.launchShiftOnly, // "Race" button: launch+shift only, no car finding/results exit
    refs: null, lastFind: 0, waitedLogged: false,
    prevGear: null, prevNorm: null, armedGear: false, clicked: false, launched: false,
    gearStartNorm: null, launchDiag: null, lastStatus: 0, lastPractice: 0, log: [], errLogged: false,
    currentTarget: null, blankSince: 0,
    settledGreen: null, settledKey: null, greenKey: null, greenStableSince: 0, gearStartT: 0, targetDropped: false,
    launchTimer: null, prevDim4: null, lastStartPd: 0,
    fuelObj: null, lastStartTry: 0, carWaitLogged: false, carIdx: 0, cardTryIdx: 0,
    carsCache: null, holdLogged: false, oppHoldLogged: false, lastCarScan: 0,
    doneT: 0, doneLogged: false, lastOkTry: 0, okClicks: 0, lastOkT: 0, nextOkT: 0, finished: false, okExitTries: 0
  };
  window.__ctRaceState = S;
  if (S.cfg.maxHp != null && S.cfg.maxHp <= 0) S.cfg.maxHp = null; // 0 = any opponent
  const emit = function (detail) { try { document.dispatchEvent(new CustomEvent('ctRaceEvent', { detail: detail })); } catch (e) {} };
  const log = function (line) { S.log.push(line); if (S.log.length > 120) S.log.shift(); emit({ type: 'log', line: line }); };
  const emitStatus = function (force) {
    const now = Date.now();
    if (!force && now - S.lastStatus < 150) return;
    S.lastStatus = now;
    emit({ type: 'status', status: raceStatusOf(S) });
  };
  const findRefs = function () {
    // NOTE: instance names (instance2250 etc.) change when the panel is
    // recreated, so fields are identified by STRUCTURE (label inside the
    // gauge button) and POSITION (stage coords), never by name.
    const root = window.__ctPlayerState && window.__ctPlayerState.stage;
    if (!root) return null;
    const glob = function (o) { let x = 0, y = 0, p = o; for (let i = 0; i < 16 && p; i++) { x += p._x || 0; y += p._y || 0; p = p._parent; } return { x: x, y: y }; };
    const vis = function (o) { let p = o; for (let i = 0; i < 16 && p; i++) { if (p._visible === false) return false; p = p._parent; } return true; };
    const refs = {};
    const fields = [];
    let gauge = null;
    const seen = new Set(); let q = [root];
    while (q.length) {
      const n = [];
      for (const o of q) {
        if (!o || seen.has(o)) continue; seen.add(o);
        const cn = (o.constructor && o.constructor.name) || '';
        // Visibility-filtered: hidden stale panels from earlier races must
        // never win over the live one (last-in-BFS otherwise poisons refs).
        if ((cn === 'ShiftControl' || cn === 'TownRacingShiftControl') && vis(o)) { refs.sc = o; refs.scCn = cn; refs.lights = o._lights || refs.lights; }
        if (cn === 'EnergyFuelHUDGauge') refs.fuel = o;
        if (cn === 'ShiftGauge' && vis(o)) {
          gauge = o;
          const sprs = (o._children || []).filter(function (c) { return (c.constructor && c.constructor.name) === 'Sprite'; });
          refs.needle = sprs.find(function (c) {
            try { const cs = (c.graphics && c.graphics._commands) || []; return cs.some(function (k) { return (k.type === 'lineTo' || k.type === 'moveTo') && Math.abs((k.y || 0) - 80) < 2; }); } catch (e) { return false; }
          }) || sprs[0];
          refs.shape = (o._children || []).find(function (c) { return (c.constructor && c.constructor.name) === 'Shape'; });
        }
        if (cn === 'DomDiagField' && vis(o)) { const g = glob(o); fields.push({ o: o, x: g.x, y: g.y }); }
        const ch = o._children || o.children;
        if (Array.isArray(ch)) n.push.apply(n, ch);
      }
      q = n;
      if (seen.size > 250000) break;
    }
    // Label: the DomDiagField inside the gauge's button sprite.
    if (gauge) {
      const btn = (gauge._children || []).find(function (c) { return c.buttonMode; });
      if (btn) {
        const s2 = new Set(); let q2 = [btn];
        while (q2.length && !refs.lbl) {
          const n2 = [];
          for (const o of q2) {
            if (!o || s2.has(o)) continue; s2.add(o);
            if ((o.constructor && o.constructor.name) === 'DomDiagField') { refs.lbl = o; break; }
            const c2 = o._children || o.children;
            if (Array.isArray(c2)) n2.push.apply(n2, c2);
          }
          q2 = n2;
        }
      }
    }
    const near = function (tx, ty) {
      let best = null, bd = 1e9;
      for (const f of fields) { if (f.o === refs.lbl) continue; const d = Math.hypot(f.x - tx, f.y - ty); if (d < bd) { bd = d; best = f.o; } }
      return bd < 80 ? best : null;
    };
    if (gauge) {
      const gb = (gauge._children || []).find(function (c) { return c.buttonMode; });
      if (gb) { const gp2 = glob(gb); refs.pressX = gp2.x; refs.pressY = gp2.y; } // gauge center differs per panel type (practice 380,323 / town 380,485)
      const gg = glob(gauge);
      refs.diag = near(gg.x + 67, gg.y - 20);
    }
    if (!refs.diag) refs.diag = near(370, 226);
    refs.score = near(677, 20);
    if (refs.scCn === 'TownRacingShiftControl') { const ts = near(87, 528); if (ts) refs.score = ts; } // town cumulative counter (bottom-left)
    if (refs.fuel) S.fuelObj = refs.fuel;
    return (refs.sc && refs.needle && refs.lbl) ? refs : null;
  };
  const greenTargetDeg = function () {
    // Green segment of the gauge face (fill 0x00FF00). Screen angle phi maps
    // to needle _rotationX degrees via phi = 90 - rotX/2 (calibrated live),
    // so the perfect needle angle is rotX = 180 - 2*phi_mid. Recomputed every
    // gear so the tracker follows the green bar wherever it is drawn.
    const shape = S.refs && S.refs.shape;
    if (!shape || !shape.graphics) return null;
    const cs = shape.graphics._commands || [];
    let fill = null; const angs = [];
    for (const c of cs) {
      if (c.type === 'beginFill') fill = (c.fill && typeof c.fill === 'object') ? c.fill.color : null;
      if (fill === 65280 && (c.type === 'lineTo' || c.type === 'moveTo')) {
        const x = c.x || 0, y = c.y || 0;
        if (x * x + y * y > 1000) angs.push(Math.atan2(y, x) * 180 / Math.PI);
      }
    }
    if (!angs.length) return null;
    const mn = Math.min.apply(null, angs), mx = Math.max.apply(null, angs);
    const mid = (mn + mx) / 2;
    const mid360 = ((mid % 360) + 360) % 360;
    // Tip angle phi = 90 + needleR (screenshot-calibrated: R~190 -> tip up).
    // Perfect landing window is R 241-247 (center 244 = mid360 - 90, scores
    // 1533-1552 "Perfect!"; 240.9deg->763, 249deg->-8 — sharp cliffs).
    // Trigger at mid360 - 93 compensates ~3deg dispatch overshoot.
    const rTarget = ((mid360 - 93) % 360 + 360) % 360;
    return { min: Math.round(mn * 10) / 10, max: Math.round(mx * 10) / 10, mid: Math.round(mid * 10) / 10, target: Math.round(rTarget * 10) / 10 };
  };
  const clientXY = function (sx, sy) {
    const cvs = document.querySelector('canvas');
    if (!cvs) return null;
    const r = cvs.getBoundingClientRect();
    const s = Math.min(r.width / 760, r.height / 700);
    return {
      x: r.x + Math.max(0, (r.width - 760 * s) / 2) + sx * s + 20,
      y: r.y + Math.max(0, (r.height - 700 * s) / 2) + sy * s + 30
    };
  };
  const press = function (sx, sy, withUp) {
    const cvs = document.querySelector('canvas');
    const c = clientXY(sx, sy);
    if (!cvs || !c) return;
    try { cvs.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: c.x, clientY: c.y, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 1 })); } catch (e) {}
    if (withUp) { try { cvs.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, clientX: c.x, clientY: c.y, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 0 })); } catch (e) {} }
  };
  const pressPt = function () { return { x: (S.refs && S.refs.pressX != null) ? S.refs.pressX : 380, y: (S.refs && S.refs.pressY != null) ? S.refs.pressY : 323 }; };
  const pressGauge = function (withUp) { const p = pressPt(); press(p.x, p.y, withUp); };
  const bulb4Dimmer = function () {
    try {
      const L = S.refs && S.refs.lights;
      const ds = L && L._dimmers && L._dimmers._children;
      return ds && ds[3] ? ds[3] : null;
    } catch (e) { return null; }
  };
  const bulb4On = function () { const d = bulb4Dimmer(); return d ? d._visible === false : null; };
  const fireLaunch = function (via) {
    if (!S.launched && (S.phase === 'lights' || S.phase === 'waitStart')) {
      const dt = S.phaseT ? Date.now() - S.phaseT : null;
      pressGauge(false); // down at the green moment; up ~40ms later (full bonus)
      setTimeout(function () {
        const cvs2 = document.querySelector('canvas');
        const pp = pressPt(); const c2 = clientXY(pp.x, pp.y);
        if (cvs2 && c2) { try { cvs2.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, clientX: c2.x, clientY: c2.y, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 0 })); } catch (e) {} }
      }, 40);
      S.launched = true; S.phase = 'gear';
      log('launch pressed (' + via + (dt != null ? ', +' + dt + 'ms after lights' : '') + ')');
      emitStatus(true);
    }
  };
  const scheduleLaunch = function () {
    // Start-light delay is fixed (~4091ms): fire the launch press exactly
    // on schedule. The label-flip reaction in tick() is the backup.
    if (S.launchTimer) clearTimeout(S.launchTimer);
    S.phaseT = Date.now();
    S.lastStartPd = S.phaseT;
    S.prevDim4 = true; // dimmer4 starts visible (bulb off); its hide = 4th light on
    S.launchTimer = setTimeout(function () {
      // Fixed-delay moment: only fire if the 4th light/green is actually on.
      // An early anchor (missed Start press) must not waste the launch —
      // the 4th-light watcher in tick() fires at the real moment instead.
      if (bulb4On() || (S.refs && S.refs.lbl && S.refs.lbl._text === 'Click!')) fireLaunch('fixed delay + 4th light');
    }, 4091);
  };
  const normRot = function () {
    const d = (S.refs.needle._rotationX || 0) * 180 / Math.PI;
    return ((d % 360) + 360) % 360;
  };
  const practicePress = function (wantedArg) {
    const root = window.__ctPlayerState && window.__ctPlayerState.stage;
    if (!root) return false;
    const glob = function (o) { // scale-aware global pos (same math as sglob below)
      const chain = []; let p = o;
      for (let i = 0; i < 24 && p; i++) { chain.unshift(p); p = p._parent; }
      let x = 0, y = 0, sx = 1, sy = 1;
      for (const a of chain) { x += (a._x || 0) * sx; y += (a._y || 0) * sy; sx *= (a._scaleX == null ? 1 : a._scaleX); sy *= (a._scaleY == null ? 1 : a._scaleY); }
      return { x: x, y: y };
    };
    const vis = function (o) { let p = o; for (let i = 0; i < 16 && p; i++) { if (p._visible === false) return false; p = p._parent; } return true; };
    // Reset/exit buttons by panel type: Practice (practice panel), OK/Next (town results).
    const wanted = wantedArg || ['Practice', 'Next', 'OK'];
    for (const want of wanted) {
      let labelPt = null;
      const seen = new Set(); let q = [root];
      while (q.length) {
        const n = [];
        for (const o of q) {
          if (!o || seen.has(o)) continue; seen.add(o);
          if ((o.constructor && o.constructor.name) === 'TextField' && vis(o) && String(o._text || o.text || '').trim().toUpperCase() === String(want).toUpperCase()) {
            // Click the label centre (measured text size when available);
            // use the buttonMode ancestor only when it is near the label
            // (some ancestors' origins are panel corners, not centres).
            let btn = null, p = o;
            for (let i = 0; i < 10 && p; i++) { if (p.buttonMode) { btn = p; break; } p = p._parent; }
            const tp = glob(o);
            let tw = o._width || o.width || 0, th = o._height || o.height || 0;
            try { if (!(tw > 0) && o.getMeasuredWidth) tw = o.getMeasuredWidth(); } catch (e) {}
            try { if (!(th > 0) && o.getMeasuredHeight) th = o.getMeasuredHeight(); } catch (e) {}
            if (!(tw > 0 && tw < 300)) tw = 24;
            if (!(th > 0 && th < 80)) th = 16;
            const labelC = { x: tp.x + tw / 2, y: tp.y + th / 2 };
            let pt = labelC;
            if (btn) { const bp = glob(btn); if (Math.hypot(bp.x - labelC.x, bp.y - labelC.y) <= 90) pt = bp; }
            if (!labelPt || pt.y < labelPt.y) labelPt = pt; // button label, not a panel heading
          }
          const ch = o._children || o.children;
          if (Array.isArray(ch)) n.push.apply(n, ch);
        }
        q = n;
        if (seen.size > 250000) break;
      }
      if (labelPt) { press(labelPt.x, labelPt.y, true); return true; }
    }
    return false;
  };
  // --- Race starter (works everywhere): when no gauge panel is open, click
  // a parked car (CarFloorObj) to challenge it; confirm dialog buttons when
  // shown. Once any race panel appears (practice ShiftControl or town
  // TownRacingShiftControl), findRefs picks it up and tracking takes over.
  const visChain = function (o) { let p = o; for (let i = 0; i < 16 && p; i++) { if (p._visible === false) return false; p = p._parent; } return true; };
  const sglob = function (o) {
    const chain = []; let p = o;
    for (let i = 0; i < 24 && p; i++) { chain.unshift(p); p = p._parent; }
    let x = 0, y = 0, sx = 1, sy = 1;
    for (const a of chain) { x += (a._x || 0) * sx; y += (a._y || 0) * sy; sx *= (a._scaleX == null ? 1 : a._scaleX); sy *= (a._scaleY == null ? 1 : a._scaleY); }
    return { x: x, y: y };
  };
  // --- Car auto-scan: my UserCar records live in the object graph (town
  // also loads other players' cars, so the popup scan first LEARNS my
  // userID by matching the popup HP set; afterwards a 5s scan of UserCars
  // filtered by that userID keeps the overlay list current as I add/remove
  // cars, even with no popup open).
  const collectUserCars = function () {
    const root = window.__ctPlayerState && window.__ctPlayerState.stage;
    if (!root) return [];
    const out = [];
    const seen = new Set(); let q = [root]; let steps = 0;
    while (q.length && steps < 400000 && out.length < 80) {
      const n = [];
      for (const o of q) {
        if (!o || typeof o !== 'object' || seen.has(o)) continue; seen.add(o); steps++;
        if ((o.constructor && o.constructor.name) === 'UserCar') out.push(o);
        for (const k of Object.keys(o)) { const v = o[k]; if (Array.isArray(v) && v.length && typeof v[0] === 'object' && v[0] !== null) n.push.apply(n, v); }
        const ch = o._children || o.children;
        if (Array.isArray(ch)) n.push.apply(n, ch);
      }
      q = n;
    }
    return out;
  };
  const learnOwnUserID = function (popupHps) {
    if (window.__ctOwnUserID != null) return;
    try {
      const byUser = {};
      for (const c of collectUserCars()) {
        const uid = String(c.userID != null ? c.userID : '');
        if (!uid || uid === '0' || typeof c._hp !== 'number' || c.placeholderCar === true) continue;
        (byUser[uid] = byUser[uid] || []).push(c._hp);
      }
      const want = popupHps.slice().sort(function (a, b) { return b - a; }).join(',');
      for (const uid of Object.keys(byUser)) {
        if (byUser[uid].sort(function (a, b) { return b - a; }).join(',') === want) {
          window.__ctOwnUserID = uid;
          log('auto-scan: learned my cars (userID ' + uid + ') — dropdown refreshes as cars are added/removed');
          return;
        }
      }
    } catch (e) {}
  };
  // Car entries: {hp, carID, name}. HP is unique per car and stays the
  // overlay selection key; carID (UserCar._carID) keys the game's Car
  // catalog for display names ("2007 Cadillac Escalade"). Name resolution
  // walks the full object graph once per unknown carID (cached forever).
  const setCarsCache = function (entries, label) {
    const byHp = {};
    for (const e of entries) {
      const p = byHp[e.hp];
      if (!p || (p.carID == null && e.carID != null) || (p.name == null && e.name != null)) byHp[e.hp] = e;
    }
    const clean = Object.keys(byHp).map(function (k) { return byHp[k]; })
      .sort(function (a, b) { return b.hp - a.hp; })
      .map(function (e) { return { hp: e.hp, carID: e.carID != null ? e.carID : null, name: e.name || null }; });
    if (JSON.stringify(clean) !== JSON.stringify(S.carsCache)) {
      S.carsCache = clean;
      log(label + ': ' + clean.map(function (e) { return (e.name ? e.name + ' ' : '') + e.hp + 'hp'; }).join(', '));
      emitStatus(true);
      return true;
    }
    return false;
  };
  const resolveCarNames = function (entries) {
    try {
      const cache = window.__ctCarNames || (window.__ctCarNames = {});
      const tried = window.__ctCarNameTried || (window.__ctCarNameTried = {});
      const now = Date.now();
      const missing = [];
      for (const e of entries) {
        if (e.carID == null) continue;
        if (!e.name && cache[e.carID]) e.name = cache[e.carID];
        if (!e.name && !(now - (tried[e.carID] || 0) < 60000) && missing.indexOf(e.carID) < 0) missing.push(e.carID);
      }
      if (!missing.length) return;
      for (const id of missing) tried[id] = now;
      const want = new Set(missing);
      const root = window.__ctPlayerState && window.__ctPlayerState.stage;
      if (!root) return;
      const seen = new Set(); let q = [root]; let steps = 0;
      while (q.length && steps < 600000 && want.size) {
        const n = [];
        for (const o of q) {
          if (!o || typeof o !== 'object' || seen.has(o)) continue; seen.add(o); steps++;
          if ((o.constructor && o.constructor.name) === 'Car') {
            const id = o.carID != null ? o.carID : (o._carID != null ? o._carID : o._id);
            if (want.has(id)) {
              const nm = [o.modelYear != null ? o.modelYear : '', o.make || '', o.modelPlainText || o.modelFacebookText || ''].join(' ').replace(/\s+/g, ' ').trim();
              if (nm) { cache[id] = nm; want.delete(id); }
            }
          }
          for (const k of Object.keys(o)) {
            const v = o[k];
            if (Array.isArray(v)) { for (const el of v) if (el && typeof el === 'object') n.push(el); }
            else if (v && typeof v === 'object') n.push(v);
          }
        }
        q = n;
      }
      for (const e of entries) if (e.carID != null && cache[e.carID]) e.name = cache[e.carID];
    } catch (err) {}
  };
  const enrichCarIDs = function (entries) {
    const uid = window.__ctOwnUserID;
    if (uid == null) return entries;
    if (!entries.some(function (e) { return e.carID == null; })) return entries;
    try {
      const byHp = {};
      for (const c of collectUserCars()) {
        if (String(c.userID) === String(uid) && typeof c._hp === 'number' && typeof c._carID === 'number') byHp[c._hp] = c._carID;
      }
      for (const e of entries) if (e.carID == null && byHp[e.hp] != null) e.carID = byHp[e.hp];
    } catch (err) {}
    return entries;
  };
  const scanCarsAuto = function (now) {
    const uid = window.__ctOwnUserID;
    if (uid == null) return;
    if (now - (S.lastCarScan || 0) < 5000) return;
    S.lastCarScan = now;
    try {
      const prevByHp = {};
      (S.carsCache || []).forEach(function (e) { prevByHp[e.hp] = e; });
      const entries = [];
      for (const c of collectUserCars()) {
        if (String(c.userID) === String(uid) && typeof c._hp === 'number' && c.placeholderCar !== true && c._hideFromStorage !== true) {
          const p = prevByHp[c._hp];
          entries.push({
            hp: c._hp,
            carID: typeof c._carID === 'number' ? c._carID : (p ? p.carID : null),
            name: p ? p.name : null
          });
        }
      }
      if (!entries.length) return;
      resolveCarNames(entries);
      setCarsCache(entries, 'my cars (auto-scan)');
    } catch (e) {}
  };
  const findParkedCars = function () {
    // Visible parked cars (CarFloorObj) at this place. Fully-visible chain
    // required: hidden showroom/garage cars share the class but aren't here.
    const root = window.__ctPlayerState && window.__ctPlayerState.stage;
    if (!root) return [];
    const seen = new Set(); let q = [root]; let steps = 0; const pts = [];
    while (q.length && steps < 300000) {
      const n = [];
      for (const o of q) {
        if (!o || typeof o !== 'object' || seen.has(o)) continue; seen.add(o); steps++;
        if ((o.constructor && o.constructor.name) === 'CarFloorObj' && o.buttonMode && visChain(o)) {
          const g = sglob(o);
          if (g.x >= 0 && g.x <= 760 && g.y >= 0 && g.y <= 700) {
            const uc = o.userCar; // parked car's owner record: _hp = opponent HP (verified live)
            pts.push({ x: Math.round(g.x), y: Math.round(g.y), hp: (uc && typeof uc._hp === 'number') ? uc._hp : null });
          }
        }
        for (const k of Object.keys(o)) { const v = o[k]; if (Array.isArray(v) && v.length && typeof v[0] === 'object' && v[0] !== null) n.push.apply(n, v); }
        const ch = o._children || o.children;
        if (Array.isArray(ch)) n.push.apply(n, ch);
      }
      q = n;
    }
    const uniq = [];
    const used = new Set();
    for (const p of pts) { const k2 = p.x + ',' + p.y; if (!used.has(k2)) { used.add(k2); uniq.push(p); } }
    uniq.sort(function (a, b) { return (Math.hypot(a.x - 380, a.y - 350) - Math.hypot(b.x - 380, b.y - 350)); });
    return uniq;
  };
  const findDialogBtn = function () {
    // Street-challenge confirm dialog: button label is "Race!" (verified live
    // at Coffee Shop); click the buttonMode ancestor's center, not raw text.
    const root = window.__ctPlayerState && window.__ctPlayerState.stage;
    if (!root) return null;
    const seen = new Set(); let q = [root]; let best = null;
    while (q.length && !best) {
      const n = [];
      for (const o of q) {
        if (!o || seen.has(o)) continue; seen.add(o);
        if ((o.constructor && o.constructor.name) === 'TextField' && visChain(o)) {
          const tx = String(o._text || o.text || '').trim();
          if (tx === 'Race!' || tx === 'Race' || tx === 'Challenge' || tx === 'Start Race') {
            let btn = null, p = o;
            for (let i = 0; i < 10 && p; i++) { if (p.buttonMode) { btn = p; break; } p = p._parent; }
            const tp = sglob(o);
            best = btn ? sglob(btn) : { x: tp.x + 10, y: tp.y + 5 };
            break;
          }
        }
        const ch = o._children || o.children;
        if (Array.isArray(ch)) n.push.apply(n, ch);
      }
      q = n;
      if (seen.size > 90000) break;
    }
    return best;
  };
  // "Choose your car!" popup (TownRacingSelectCarPopup, verified live):
  // AbstractItemScroller._items = my cars (TownRacingSelectCarPickerSprite),
  // _itemsPerPage 3, page dots = UIRadioButtons sorted by x. Each item holds
  // an IconicPerformanceCard whose TextField is the car's HP (unique per
  // car; UserCar._hp matches). Card container pos is its bottom (HP) row;
  // calibrated click card@(135,449) -> (165,420) starts the race. Cars on
  // later pages get glob x outside the stage until their dot is clicked, so
  // selection = scan positions, flip dot if needed, click when visible.
  const inPopup = function (o) { let p = o; for (let i = 0; i < 14 && p; i++) { if ((p.constructor && p.constructor.name) === 'TownRacingSelectCarPopup') return true; p = p._parent; } return false; };
  const scanPicker = function () {
    const root = window.__ctPlayerState && window.__ctPlayerState.stage;
    if (!root) return null;
    let scroller = null;
    const dots = [];
    const seen = new Set(); let q = [root];
    while (q.length) {
      const n = [];
      for (const o of q) {
        if (!o || seen.has(o)) continue; seen.add(o);
        const cn = (o.constructor && o.constructor.name) || '';
        if (cn === 'AbstractItemScroller' && visChain(o) && inPopup(o) && !scroller) scroller = o;
        if (cn === 'UIRadioButton' && o.buttonMode && visChain(o) && inPopup(o)) {
          const g = sglob(o);
          if (g.y >= 460 && g.y <= 520 && g.x >= 150 && g.x <= 610) dots.push(g);
        }
        const ch = o._children || o.children;
        if (Array.isArray(ch)) n.push.apply(n, ch);
      }
      q = n;
      if (seen.size > 160000) break;
    }
    if (!scroller) return null;
    dots.sort(function (a, b) { return a.x - b.x; });
    const items = [];
    for (const it of (scroller._items || [])) {
      let cardPt = null, hp = null;
      const s2 = new Set(); let q2 = [it];
      while (q2.length) {
        const n2 = [];
        for (const o of q2) {
          if (!o || s2.has(o)) continue; s2.add(o);
          const cn2 = (o.constructor && o.constructor.name) || '';
          if (cn2 === 'IconicPerformanceCard' && cardPt == null) cardPt = sglob(o);
          if (cn2 === 'TextField' && hp == null) {
            const tx = String(o._text || o.text || '').trim();
            if (/^\d+$/.test(tx)) hp = parseInt(tx, 10);
          }
          const ch2 = o._children || o.children;
          if (Array.isArray(ch2)) n2.push.apply(n2, ch2);
        }
        q2 = n2;
        if (s2.size > 6000) break;
      }
      if (cardPt && hp != null) items.push({ hp: hp, cardPt: cardPt });
    }
    return { items: items, perPage: scroller._itemsPerPage || 3, dots: dots };
  };
  const pickerStep = function () {
    // Returns true when the car-picker popup is open (handled here), false otherwise.
    const scan = scanPicker();
    if (!scan || !scan.items.length) return false;
    const hps = scan.items.map(function (i) { return i.hp; }).sort(function (a, b) { return b - a; });
    learnOwnUserID(hps);
    const prevByHp = {};
    (S.carsCache || []).forEach(function (e) { prevByHp[e.hp] = e; });
    let entries = hps.map(function (hp) {
      const p = prevByHp[hp];
      return { hp: hp, carID: p ? p.carID : null, name: p ? p.name : null };
    });
    entries = enrichCarIDs(entries);
    resolveCarNames(entries);
    setCarsCache(entries, 'my cars');
    // Own-car target: explicit overlay car choice wins; else strongest
    // overall. (The HP ≤ limit applies to the OPPONENT parked car in
    // tryStartRace, not to my own car here.)
    let idx = -1, why = '';
    if (S.cfg.carHp != null) {
      idx = scan.items.findIndex(function (i) { return i.hp === S.cfg.carHp; });
      why = 'overlay choice';
      if (idx < 0) {
        if (!S.holdLogged) { S.holdLogged = true; log('chosen car ' + S.cfg.carHp + ' HP not in this popup list — holding (pick Auto or another HP)'); }
        return true;
      }
    } else {
      idx = 0; why = 'strongest';
      for (let i = 0; i < scan.items.length; i++) if (scan.items[i].hp > scan.items[idx].hp) idx = i;
    }
    const it = scan.items[idx];
    const tries = [
      { x: it.cardPt.x + 30, y: it.cardPt.y - 29 },
      { x: it.cardPt.x + 36, y: it.cardPt.y },
      { x: it.cardPt.x + 30, y: it.cardPt.y - 80 }
    ];
    if (tries[0].x >= 30 && tries[0].x <= 730 && tries[0].y >= 0 && tries[0].y <= 700) {
      const pt = tries[(S.cardTryIdx || 0) % tries.length];
      S.cardTryIdx = (S.cardTryIdx || 0) + 1;
      press(pt.x, pt.y, true);
      log('selecting car ' + it.hp + 'hp (' + why + ')…');
    } else {
      const page = Math.floor(idx / scan.perPage);
      const dot = scan.dots[page];
      if (dot) { press(dot.x, dot.y, true); log('picker: flipping to page ' + (page + 1) + ' for ' + it.hp + 'hp…'); }
      else if (!S.holdLogged) { S.holdLogged = true; log('picker: car ' + it.hp + 'hp off-page and no page dots found — holding'); }
    }
    return true;
  };
  const cancelRace = function (why) {
    // Out-of-fuel cancel: stop autoplay entirely (overlay button resets)
    // and close any open car-picker popup so nothing stays stuck.
    S.on = false;
    S.phase = 'cancelled';
    if (S.timer) clearInterval(S.timer);
    if (S.launchTimer) clearTimeout(S.launchTimer);
    try { ctClosePickerPopup(); } catch (e) {}
    log(why);
    emitStatus(true);
  };
  const tryStartRace = function (now) {
    if (now - (S.lastStartTry || 0) < 2500) return;
    S.lastStartTry = now;
    try {
      const fu = fuelOf(S);
      if (fu.amt != null && fu.amt <= 0) { cancelRace('out of fuel — race cancelled (refuel, then press Race)'); return; }
      if (pickerStep()) return; // car-picker popup open: HP-aware selection handles it
      const dlg = findDialogBtn();
      if (dlg) { press(dlg.x, dlg.y, true); log('confirming race (Race! button)…'); return; }
      // Leftover results menu: click OK a few times max, then fail open to
      // challenging a car — an unrelated OK/Next label must never block the
      // starter forever.
      if ((S.okExitTries || 0) < 3 && practicePress(['OK', 'Next'])) { S.okExitTries++; log('exiting results — clicked OK…'); return; }
      const cars = findParkedCars();
      // HP ≤ limit applies to the OPPONENT (parked car's userCar._hp).
      let pool = cars;
      if (S.cfg.maxHp != null) {
        pool = cars.filter(function (c) { return c.hp != null && c.hp <= S.cfg.maxHp; });
        if (!pool.length) {
          if (!S.oppHoldLogged) {
            S.oppHoldLogged = true;
            const known = cars.filter(function (c) { return c.hp != null; }).map(function (c) { return c.hp; });
            log(known.length
              ? ('no opponent ≤ ' + S.cfg.maxHp + ' HP here (weakest opponent is ' + Math.min.apply(null, known) + ' HP) — go to another Hot Spots place or raise the limit')
              : 'no opponent HP data here — cannot apply HP ≤ limit');
          }
          return;
        }
      }
      if (pool.length) {
        const car = pool[(S.carIdx || 0) % pool.length];
        S.carIdx = (S.carIdx || 0) + 1;
        press(car.x, car.y, true);
        log('challenging parked car @' + Math.round(car.x) + ',' + Math.round(car.y) + ' (opponent ' + (car.hp != null ? car.hp + ' HP' : '? HP') + ', ' + pool.length + ' of ' + cars.length + ' cars here) — race starting…');
      }
      else if (!S.carWaitLogged) { S.carWaitLogged = true; log('no parked car found here — go to a place with parked cars (any Hot Spots place)'); }
    } catch (e) {}
  };
  const tick = function () {
    if (!S.on) return;
    try {
      if (S.launchShiftOnly && S.refs && !visChain(S.refs.sc)) {
        // Panel closed while armed (or reopened as a new instance): drop
        // stale refs so findRefs re-detects the live panel.
        S.refs = null; S.launched = false; S.phase = 'waitStart'; S.retries = 0;
        S.prevGear = null; S.prevNorm = null; S.armedGear = false; S.clicked = false; S.blankSince = 0;
        if (S.launchTimer) { clearTimeout(S.launchTimer); S.launchTimer = null; }
      }
      if (!S.refs) {
        const now0 = Date.now();
        if (now0 - S.lastFind > 500) {
          S.lastFind = now0;
          S.refs = findRefs();
          if (S.refs && !visChain(S.refs.sc)) S.refs = null; // stale hidden panel (e.g. in town) — ignore; starter clicks a parked car instead
          if (S.refs && !S.waitedLogged) { log('race panel found — tracking needle sprite'); S.waitedLogged = true; }
        }
        if (!S.refs) { scanCarsAuto(now0); if (!S.launchShiftOnly) tryStartRace(now0); emitStatus(false); return; }
      }
      const sc = S.refs.sc, lbl = S.refs.lbl, diag = S.refs.diag;
      const now = Date.now();
      const lt = lbl._text || '';
      const norm = Math.round(normRot() * 10) / 10;
      if (lt === '') {
        if (!S.blankSince) S.blankSince = now;
        if (now - S.blankSince > 8000 && !S.launched && sc._gear >= 4) {
          S.blankSince = now;
          if (practicePress()) log('reset via Practice button');
        }
      } else S.blankSince = 0;
      if (lt === 'Click!' && (S.phase === 'lights' || S.phase === 'waitStart')) {
        fireLaunch('label flip'); // backup path; scheduled launch normally fires first
      } else if (S.phase === 'waitStart' && lt === 'Start') {
        pressGauge(false);
        S.phase = 'lights';
        scheduleLaunch();
        log('lights started — launch scheduled at +4091ms');
      } else if (S.phase === 'waitStart' && lt === '') {
        S.phase = 'lights';
        scheduleLaunch();
      } else if (S.phase === 'lights' && now - S.phaseT > 7000) {
        if (lt === 'Start') S.phase = 'waitStart';
        else { S.retries++; S.phaseT = now; if (S.retries > 3) { log('lights stuck — stopping'); window.__ctRaceStop(); return; } }
      }
      if (S.phase === 'lights' && !S.launched) {
        // If the game missed the Start press (label still "Start"), press
        // again and re-anchor the fixed-delay timer.
        if (lt === 'Start' && now - (S.lastStartPd || 0) >= 250) { pressGauge(false); scheduleLaunch(); }
        // Primary launch trigger: the 4th light coming on (dimmer4 hides).
        const d4 = bulb4Dimmer();
        if (d4) {
          const on4 = d4._visible === false;
          if (on4 && S.prevDim4 !== false) fireLaunch('4th light');
          S.prevDim4 = on4;
        }
      }
      const g = sc._gear;
      if (S.launchShiftOnly && !S.launched && g >= 1 && g <= 3) S.launched = true; // armed mid-race: already moving, don't fire a launch press
      if (g >= 1 && g <= 3) {
        if (S.prevGear !== g) {
          // Needle resets to ~0deg at every gear start and sweeps up from
          // there. Green readings right now are mid-redraw transients, so
          // start from the calibrated fallback and lock the target only
          // once a green reading has held identical for >=250ms.
          S.armedGear = true; S.clicked = false; S.gearStartNorm = norm; S.prevNorm = norm;
          S.gearStartT = now; S.settledGreen = null; S.settledKey = null; S.greenKey = null; S.greenStableSince = now; S.targetDropped = false;
          S.currentTarget = 241; // fallback for the usual green; live tracking recomputes every tick
          log('gear ' + g + ' — needle ' + norm + '° · tracking green live (fallback ' + S.currentTarget + '°)');
          if (g === 1) setTimeout(function () { S.launchDiag = S.refs && S.refs.diag ? (S.refs.diag._text || '') : ''; log('launch bonus: ' + S.launchDiag); emitStatus(true); }, 250);
        }
        if (!S.clicked && now - S.gearStartT >= 60) {
          // Real-time per-gear tracking: recompute the target from the
          // green window drawn in-game on every tick. If the green window
          // moves mid-gear, the target (and log) follow it immediately.
          const gt = greenTargetDeg();
          if (gt) {
            const nt = gt.target;
            if (nt < S.currentTarget && norm >= nt) S.targetDropped = true;
            if (nt !== S.currentTarget) S.currentTarget = nt;
            const key = gt.min + ',' + gt.max;
            if (key !== S.greenKey) {
              S.greenKey = key;
              log('gear ' + g + ' green ' + gt.min + '..' + gt.max + ' → target ' + (Math.round(S.currentTarget * 10) / 10) + '°');
              emitStatus(true);
            }
          }
        }
        const T = S.currentTarget || 241;
        const crossed = S.prevNorm != null && S.prevNorm < T && norm >= T && norm >= S.prevNorm - 1;
        // atStart recovery: the gear-change tick often shows the STALE
        // pre-reset needle angle (e.g. 254deg from the last gear). Only use
        // it >=120ms in, once this gear's live green is read, and only when
        // the needle is truly within the window — otherwise the normal
        // post-reset sweep crossing clicks this gear.
        const atStart = !!S.greenKey && now - S.gearStartT >= 120 && S.gearStartNorm != null && S.gearStartNorm >= T && norm >= T && Math.abs(norm - T) <= 8;
        const park = norm >= 338 && now - S.gearStartT >= 2000;
        if (S.armedGear && !S.clicked && (crossed || atStart || park || S.targetDropped)) {
          pressGauge(false);
          S.clicked = true;
          const cg = g, nn = norm;
          setTimeout(function () { log('gear ' + cg + ' shift @' + nn + '° = ' + (diag._text || '')); emitStatus(true); }, 180);
        }
      }
      if (g >= 4 && S.launched && S.phase !== 'done') {
        S.phase = 'done';
        S.doneT = now;
        S.doneLogged = false;
        S.okClicks = 0;
        S.lastOkTry = now;
        S.lastOkT = 0;
        S.finished = false;
        if (S.launchShiftOnly) {
          // Launch & shift only: done at gear 4 — stop without touching results.
          S.finished = true;
          log('DONE (launch & shift) — score ' + (S.refs && S.refs.score ? (S.refs.score._text || '') : '?'));
          window.__ctRaceStop();
          return;
        }
        // Let the result tally settle before touching OK — clicking during
        // the tally can exit before the game registers the race.
        const townAtDone = !!(S.refs && S.refs.scCn === 'TownRacingShiftControl');
        S.nextOkT = now + (townAtDone ? 1800 : 1000);
      }
      if (S.phase === 'done') {
        if (!S.doneT) S.doneT = now;
        if (!S.doneLogged && now - S.doneT >= 250) {
          S.doneLogged = true;
          log('DONE — total score ' + (S.refs && S.refs.score ? (S.refs.score._text || '') : '?'));
          emitStatus(true);
        }
        // Exit the results menu slowly: click OK (or Next) at a calm
        // interval until it disappears, then confirm it stayed gone.
        // Only then is the race marked finished (overlay counts only
        // finished races). Town results can take a few seconds to appear;
        // practice panels have no OK, so don't wait as long there.
        const isTownDone = !!(S.refs && S.refs.scCn === 'TownRacingShiftControl');
        const okInterval = isTownDone ? 1800 : 1200;
        const okTimeout = isTownDone ? 15000 : 3000;
        if (!S.nextOkT) S.nextOkT = now + (isTownDone ? 1800 : 1000);
        if (now >= S.nextOkT) {
          S.nextOkT = now + okInterval;
          S.lastOkTry = now;
          if (practicePress(['OK', 'Next'])) {
            S.okClicks++;
            S.lastOkT = now;
            if (S.okClicks === 1) log('race finished — clicking OK to exit results…');
          } else if (S.okClicks > 0 && now - S.lastOkT >= okInterval) {
            S.finished = true;
            log('results menu closed');
            window.__ctRaceStop();
            return;
          }
        }
        if (now - S.doneT >= okTimeout) {
          log(S.okClicks ? 'results OK still open — stopping' : 'no results OK found — stopping');
          window.__ctRaceStop();
          return;
        }
      }
      S.prevNorm = norm; S.prevGear = g;
      emitStatus(false);
    } catch (e) {
      if (!S.errLogged) { S.errLogged = true; log('race error: ' + String((e && e.message) || e)); }
    }
  };
  S.timer = setInterval(tick, 5);
  log(S.launchShiftOnly ? 'launch & shift armed — waiting for race panel' : 'race autoplay armed — tracking shift point live per gear/race');
  emitStatus(true);
};
// --- Standalone car scan (overlay reload button next to the Car dropdown):
// rebuilds my-cars list without arming a race. Learns my userID from an open
// picker popup's HP set if not known yet (same match as the race picker);
// otherwise filters UserCars by the cached userID. Emits {type:'cars'} so
// the overlay dropdown refreshes (status display untouched).
window.__ctScanCars = function () {
  const emit = function (detail) { try { document.dispatchEvent(new CustomEvent('ctRaceEvent', { detail: detail })); } catch (e) {} };
  const log = function (line) { emit({ type: 'log', line: line }); };
  try {
    const root = window.__ctPlayerState && window.__ctPlayerState.stage;
    if (!root) { log('scan: no game stage found'); return false; }
    const vis = function (o) { let p = o; for (let i = 0; i < 16 && p; i++) { if (p._visible === false) return false; p = p._parent; } return true; };
    const collectUserCars = function () {
      const out = []; const seen = new Set(); let q = [root]; let steps = 0;
      while (q.length && steps < 400000 && out.length < 80) {
        const n = [];
        for (const o of q) {
          if (!o || typeof o !== 'object' || seen.has(o)) continue; seen.add(o); steps++;
          if ((o.constructor && o.constructor.name) === 'UserCar') out.push(o);
          for (const k of Object.keys(o)) { const v = o[k]; if (Array.isArray(v) && v.length && typeof v[0] === 'object' && v[0] !== null) n.push.apply(n, v); }
          const ch = o._children || o.children;
          if (Array.isArray(ch)) n.push.apply(n, ch);
        }
        q = n;
      }
      return out;
    };
    let popupHps = null;
    {
      const seen = new Set(); let q = [root];
      while (q.length && !popupHps) {
        const n = [];
        for (const o of q) {
          if (!o || seen.has(o)) continue; seen.add(o);
          if ((o.constructor && o.constructor.name) === 'AbstractItemScroller' && vis(o)) {
            let p = o, inPop = false;
            for (let i = 0; i < 14 && p; i++) { if ((p.constructor && p.constructor.name) === 'TownRacingSelectCarPopup') { inPop = true; break; } p = p._parent; }
            if (inPop) {
              const hps = [];
              for (const it of (o._items || [])) {
                const s2 = new Set(); let q2 = [it]; let hp = null;
                while (q2.length && hp == null) {
                  const n2 = [];
                  for (const oo of q2) {
                    if (!oo || s2.has(oo)) continue; s2.add(oo);
                    if ((oo.constructor && oo.constructor.name) === 'TextField') {
                      const tx = String(oo._text || oo.text || '').trim();
                      if (/^\d+$/.test(tx)) hp = parseInt(tx, 10);
                    }
                    const ch2 = oo._children || oo.children;
                    if (Array.isArray(ch2)) n2.push.apply(n2, ch2);
                  }
                  q2 = n2;
                }
                if (hp != null) hps.push(hp);
              }
              if (hps.length) popupHps = hps;
            }
          }
          const ch = o._children || o.children;
          if (Array.isArray(ch)) n.push.apply(n, ch);
        }
        q = n;
        if (seen.size > 160000) break;
      }
      if (popupHps && window.__ctOwnUserID == null) {
        const want = popupHps.slice().sort(function (a, b) { return b - a; }).join(',');
        const byUser = {};
        for (const c of collectUserCars()) {
          const uid = String(c.userID != null ? c.userID : '');
          if (!uid || uid === '0' || typeof c._hp !== 'number' || c.placeholderCar === true) continue;
          (byUser[uid] = byUser[uid] || []).push(c._hp);
        }
        for (const uid of Object.keys(byUser)) {
          if (byUser[uid].sort(function (a, b) { return b - a; }).join(',') === want) { window.__ctOwnUserID = uid; break; }
        }
      }
    }
    const uid = window.__ctOwnUserID;
    if (uid == null && !popupHps) {
      log('scan: my cars not learned yet — open the car picker once (click a parked car) or run Find Race once, then scan again');
      return false;
    }
    const byHp = {};
    for (const hp of popupHps || []) byHp[hp] = { hp, carID: null, name: null };
    for (const c of uid == null ? [] : collectUserCars()) {
      if (popupHps && !byHp[c._hp]) continue;
      if (String(c.userID) === String(uid) && typeof c._hp === 'number' && c.placeholderCar !== true && c._hideFromStorage !== true) {
        byHp[c._hp] = { hp: c._hp, carID: (typeof c._carID === 'number' ? c._carID : null), name: null };
      }
    }
    const entries = Object.keys(byHp).map(function (k) { return byHp[k]; }).sort(function (a, b) { return b.hp - a.hp; });
    if (!entries.length) { log('scan: no cars found for my account'); return false; }
    // Resolve display names from the Car catalog (cached on window).
    try {
      const cache = window.__ctCarNames || (window.__ctCarNames = {});
      const missing = entries.filter(function (e) { return e.carID != null && !e.name && !cache[e.carID]; }).map(function (e) { return e.carID; });
      for (const e of entries) if (e.carID != null && cache[e.carID]) e.name = cache[e.carID];
      if (missing.length) {
        const want = new Set(missing);
        const seen = new Set(); let q = [root]; let steps = 0;
        while (q.length && steps < 600000 && want.size) {
          const n = [];
          for (const o of q) {
            if (!o || typeof o !== 'object' || seen.has(o)) continue; seen.add(o); steps++;
            if ((o.constructor && o.constructor.name) === 'Car') {
              const id = o.carID != null ? o.carID : (o._carID != null ? o._carID : o._id);
              if (want.has(id)) {
                const nm = [o.modelYear != null ? o.modelYear : '', o.make || '', o.modelPlainText || o.modelFacebookText || ''].join(' ').replace(/\s+/g, ' ').trim();
                if (nm) { cache[id] = nm; want.delete(id); }
              }
            }
            for (const k of Object.keys(o)) {
              const v = o[k];
              if (Array.isArray(v)) { for (const el of v) if (el && typeof el === 'object') n.push(el); }
              else if (v && typeof v === 'object') n.push(v);
            }
          }
          q = n;
        }
        for (const e of entries) if (e.carID != null && cache[e.carID]) e.name = cache[e.carID];
      }
    } catch (e) {}
    if (window.__ctRaceState) window.__ctRaceState.carsCache = entries;
    emit({ type: 'cars', cars: entries });
    log('scan: my cars — ' + entries.map(function (e) { return (e.name ? e.name + ' ' : '') + e.hp + 'hp'; }).join(', '));
    return true;
  } catch (err) {
    log('scan error: ' + String((err && err.message) || err));
    return false;
  }
};
if (!window.__ctRaceCmdBound) {
  window.__ctRaceCmdBound = true;
  document.addEventListener('ctRaceCmd', function (e) {
    const d = e.detail || {};
    try {
      if (d.type === 'arm') window.__ctRaceArm(d.cfg || {});
      else if (d.type === 'stop') window.__ctRaceStop();
      else if (d.type === 'cfg') window.__ctRaceCfg(d.cfg || {});
      else if (d.type === 'scanCars') window.__ctScanCars();
    } catch (err) {}
  });
}
