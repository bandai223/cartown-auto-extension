// Content script v4: bridges trusted-click requests + injects the in-page
// draggable control panel overlay on the Car Town game page.
// Only active on the game domain (see manifest content_scripts matches).
// The tick loop lives in the page (MAIN world), so it survives extension reloads.
// An orphaned content script degrades click-bridging only; reload the tab
// after updating the extension to restore it.
if (!/cartown\.fbgamesweb\.com/.test(location.hostname)) {
  // Should never load on other origins (manifest restricts it), but belt & suspenders.
  console.debug('[Car Town Auto] Not on game domain, content script exiting.');
} else {
  // --- Trusted-click bridge ---
  // Trusted clicks work from a background game tab (focus is emulated for
  // the click). If one is ever deferred, keep it pending and resend when
  // the game tab becomes visible/focused again.
  let lastT = 0;
  let ctPendingClick = null;
  function forward(d) {
    if (!d || !d.t || d.t <= lastT) return;
    lastT = d.t;
    try {
      chrome.runtime.sendMessage({ type: 'trustedClick', x: d.x, y: d.y }, function (resp) {
        void chrome.runtime.lastError;
        if (resp && !resp.ok && resp.skipped) ctPendingClick = { x: d.x, y: d.y };
      });
    } catch (e) {}
  }
  function flushPendingClick() {
    if (ctPendingClick && !document.hidden) {
      const p = ctPendingClick;
      ctPendingClick = null;
      forward({ x: p.x, y: p.y, t: Date.now() });
    }
  }
  document.addEventListener('visibilitychange', flushPendingClick);
  window.addEventListener('focus', flushPendingClick);
  document.addEventListener('ctAutoClick', function (e) { forward(e.detail); });
  new MutationObserver(function (muts) {
    for (const m of muts) {
      if (m.attributeName === 'data-ct-click') {
        try { forward(JSON.parse(document.documentElement.getAttribute('data-ct-click'))); } catch (e) {}
      }
    }
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-ct-click'] });

  // --- In-page control panel overlay ---
  // Job data extracted live from the game (WorkBayTaskSprite._task):
  // [workerTaskID, title, timeSec, earns, cashCost, xpGains, minLevel]
  const CT_JOBS = [
    [2,'Fuzzy Dice',120,50,0,5,1],[4,'Car Wash',300,90,10,10,1],[46,'Wiper Fluid',300,25,15,10,33],[13,'Oil Change',1800,250,15,20,1],
    [50,'Transmission Flush',1800,3075,20,20,66],[35,'New Tires',7200,335,30,38,7],[19,'New Wheels',14400,500,35,63,1],[55,'Wheel Refinishing',14400,2200,45,63,74],
    [5,'Paint Job',43200,1175,25,120,2],[47,'Paint Restoration',43200,45,30,120,62],[10,'Window Tint',86400,2000,55,160,1],[11,"Wash N' Wax",7200,300,12,35,2],
    [48,'Polish and Shine',7200,2300,15,35,64],[12,'Engine Tune',172800,2675,300,250,2],[49,'Engine Rebuild',172800,2750,345,250,38],[15,'Nav System',3600,200,35,21,2],
    [52,'Radar Detector',3600,980,45,21,70],[14,'Car Detail',28800,850,20,95,3],[51,'Clay Bar Detail',28800,144,25,95,40],[16,'Hydraulics',86400,2100,150,162,3],
    [21,'Wing Install',36000,1700,670,105,6],[57,'Rear Downforce',36000,1750,840,105,76],[23,'Spark Plugs',3600,325,150,22,8],[58,'Ignition Coils',3600,1955,190,22,50],
    [24,'Bullet Proofing',43200,1425,250,130,9],[25,'Biofuel Upgrade',259200,3900,1000,280,10],[59,'Solar Panel',259200,4250,1250,280,52],[18,'Antenna Ball',1800,190,75,22,14],
    [54,'Premium Antenna Ball',1800,5250,95,22,44],[27,'Smog Check',14400,655,75,78,15],[60,'Engine Diagnostic',14400,6500,95,78,54],[29,'Suspension',172800,4000,1050,312,16],
    [62,'Coilovers',172800,3570,1325,312,58],[31,'Neon',3600,1011,800,27,17],[28,'DVD System',43200,2235,800,146,18],[61,'Entertainment Package',43200,1850,1000,146,85],
    [33,'Nitrous Install',86400,4175,1750,200,19],[32,'Body Kit Install',259200,5650,2000,337,20],[63,'Aero Package',259200,6000,2500,337,60],[20,'Monster Truck',28800,1525,500,118,23],
    [56,'Offroad Package',28800,1800,625,118,46],[17,'Car Stereo',86400,4575,2000,204,25],[53,'Subwoofer',86400,6000,2500,204,72],[26,'Jet Engine',86400,5650,3000,217,30]
  ];
  let ctPlayerLevel = 15; // updated live from engine status when known
  function ctJobById(id) { return CT_JOBS.find(function (j) { return String(j[0]) === String(id); }) || null; }
  function ctNet(j) { return j[3] - j[4]; }
  function ctPerMin(j) { return ctNet(j) / (j[2] / 60); }
  function ctXpPerMin(j) { return j[5] / (j[2] / 60); }
  function ctFmtTime(sec) {
    if (sec < 3600) return (sec / 60) + ' min';
    if (sec < 86400) return (sec / 3600) + 'h';
    return (sec / 86400) + 'd';
  }
  function ctIsLocked(j) { return j[6] > ctPlayerLevel; }

  (function () {
    if (document.getElementById('ct-auto-overlay')) return; // already injected

    // Lucide icons (the icon set shadcn/ui pairs with) as inline SVG — no
    // emoji/unicode glyphs in the UI. Paths are Lucide's (ISC license).
    const ctIco = function (paths, labeled) {
      return '<svg class="ct-ico" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"' +
        (labeled ? ' data-icon="inline-start"' : '') + '>' + paths + '</svg>';
    };
    // Filled variants for Start/Stop controls (solid play/stop shapes).
    const ctIcoF = function (paths, labeled) {
      return '<svg class="ct-ico" aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" stroke="none"' +
        (labeled ? ' data-icon="inline-start"' : '') + '>' + paths + '</svg>';
    };
    const ICO = {
      play: ctIcoF('<polygon points="6 3 20 12 6 21"/>'),
      playL: ctIcoF('<polygon points="6 3 20 12 6 21"/>', true),
      square: ctIco('<rect width="18" height="18" x="3" y="3" rx="2"/>'),
      squareF: ctIcoF('<rect width="16" height="16" x="4" y="4" rx="2"/>'),
      squareL: ctIcoF('<rect width="16" height="16" x="4" y="4" rx="2"/>', true),
      minus: ctIco('<path d="M5 12h14"/>'),
      plus: ctIco('<path d="M12 5v14"/><path d="M5 12h14"/>'),
      x: ctIco('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'),
      rotateCw: ctIco('<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>'),
      wrench: ctIco('<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>'),
      lock: ctIco('<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>'),
      coins: ctIco('<circle cx="12" cy="12" r="10"/><path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8"/><path d="M12 18V6"/>'),
      circleCheck: ctIco('<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>'),
      circleX: ctIco('<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/>'),
      circleHelp: ctIco('<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>'),
      chevronDown: ctIco('<path d="m6 9 6 6 6-6"/>'),
      chevronRight: ctIco('<path d="m9 18 6-6-6-6"/>')
    };
    const ctEsc = function (s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
      });
    };

    const host = document.createElement('div');
    host.id = 'ct-auto-overlay';
    host.style.cssText = `
      position: fixed; inset: 0 auto auto 0; margin:0; transition:none!important; z-index: 2147483647;
      font-family: 'Geist', system-ui, -apple-system, sans-serif; font-size: 12px; font-weight: 400; line-height: 1.5;
      pointer-events: auto; user-select: none; color-scheme: dark; text-align: left;
      width: min(clamp(420px, 29vw, 480px), 100vw - 16px);
      box-sizing:border-box; container-type:inline-size;
      /* shadcn/ui dark-neutral theme tokens (ui.shadcn.com/docs/theming), */
      /* translated to vanilla CSS — components below reference these vars. */
      --background: oklch(0.145 0 0); --foreground: oklch(0.985 0 0);
      --card: oklch(0.205 0 0); --card-foreground: oklch(0.985 0 0);
      --primary: oklch(0.922 0 0); --primary-foreground: oklch(0.205 0 0);
      --secondary: oklch(0.269 0 0); --secondary-foreground: oklch(0.985 0 0);
      --muted: oklch(0.269 0 0); --muted-foreground: oklch(0.752 0 0);
      --accent: oklch(0.269 0 0); --accent-foreground: oklch(0.985 0 0);
      --destructive: oklch(0.577 0.245 27.325); /* deeper red (dark-theme default 0.704 0.191 22.216 reads coral) */
      --border: oklch(1 0 0 / 10%); --input: oklch(1 0 0 / 15%); --ring: oklch(0.556 0 0);
      --radius: 10px;
      --radius-sm: calc(var(--radius) * 0.6); --radius-md: calc(var(--radius) * 0.8); --radius-xl: calc(var(--radius) * 1.4);
      --card-spacing: 12px; /* Card size="sm" spacing */
    `;
    host.innerHTML = `
      <div id="ct-auto-bar" data-slot="card-header" style="
        background: var(--card); color: var(--card-foreground); border: 1px solid var(--border);
        border-radius: var(--radius-xl) var(--radius-xl) 0 0; padding: var(--card-spacing); cursor: move;
        display: flex; align-items: center; gap: 8px; width: 100%; box-sizing: border-box;
      ">
        <h2 data-slot="card-title" style="font-size:13px; font-weight: 600; flex:1; margin:0;">Car Town Auto</h2>
        <span id="ct-auto-status" role="status" aria-label="Jobs">Stopped</span>
        <button id="ct-auto-hide" title="Hide panel" style="
          background: transparent; border: none; color: var(--muted-foreground); cursor: pointer;
          padding: 8px; line-height: 1; flex-shrink:0;
        ">${ICO.minus}</button>
        <button id="ct-auto-close" title="Close panel (reopen via extension icon)" style="
          background: transparent; border: none; color: var(--muted-foreground); cursor: pointer;
          padding: 8px; line-height: 1; flex-shrink:0;
        ">${ICO.x}</button>
      </div>
      <div id="ct-auto-panel" data-slot="card-content" style="
        background: var(--card); color: var(--card-foreground); border: 1px solid var(--border);
        border-top: none; border-radius: 0 0 var(--radius-xl) var(--radius-xl); padding: var(--card-spacing);
        display: block; width: 100%; box-shadow: 0 20px 25px -5px rgba(0,0,0,0.45), 0 8px 10px -6px rgba(0,0,0,0.4);
        box-sizing: border-box;
      ">
        <div role="tablist" aria-label="Automation" style="display:flex; padding:3px; background:var(--background); border-radius:var(--radius-md); margin-bottom:12px;">
          <button id="ct-tab-jobs" type="button" role="tab" aria-controls="ct-panel-jobs" aria-selected="true">Jobs</button>
          <button id="ct-tab-race" type="button" role="tab" aria-controls="ct-panel-race" aria-selected="false">Race</button>
          <button id="ct-tab-settings" type="button" role="tab" aria-controls="ct-panel-settings" aria-selected="false">Settings</button>
        </div>
        <div id="ct-panel-jobs" role="tabpanel" aria-labelledby="ct-tab-jobs">
          <div class="ct-field">
            <label for="ct-sort">Sort by</label>
            <select id="ct-sort">
          <option value="bestpay" selected>Best pay per minute</option>
          <option value="xp">Best XP per minute</option>
          <option value="fastest">Fastest job</option>
          <option value="payout">Biggest payout</option>
          <option value="unlock">Unlock level (lowest first)</option>
          <option value="az">Name A–Z</option>
            </select>
          </div>
          <div class="ct-section">
            <h3>Work bays</h3>
            <button id="ct-bays-reload" title="Refresh work bays">${ICO.rotateCw}</button>
            <button id="ct-bays-toggle" aria-controls="ct-bays" title="Hide work bays">${ICO.chevronDown}</button>
          </div>
          <div id="ct-bays">Scanning work bays…</div>
          <div class="ct-field">
            <label for="ct-workers">Workers</label>
            <input type="number" id="ct-workers" min="0" max="9" value="2">
            <span>0 = unlimited</span>
          </div>
          <div class="ct-field">
            <label for="ct-job-interval-min">Job interval</label>
            <input type="number" id="ct-job-interval-min" min="1" max="600" value="8" aria-label="Minimum job interval in seconds">
            <span>–</span>
            <input type="number" id="ct-job-interval-max" min="1" max="600" value="15" aria-label="Maximum job interval in seconds">
            <span>sec</span>
          </div>
          <div class="ct-field ct-backup">
            <label for="ct-backup-clicks">Backup clicks</label>
            <input type="checkbox" id="ct-backup-clicks">
            <span>Use if jobs won’t start. Shows the debugger banner.</span>
          </div>
          <button class="ct-action" id="ct-startstop">${ICO.playL}Start Jobs</button>
        </div>
        <div id="ct-panel-race" role="tabpanel" aria-labelledby="ct-tab-race" hidden>
          <div class="ct-field">
            <label for="ct-race-car">Car</label>
            <select id="ct-race-car"><option value="">Auto — strongest car</option></select>
            <button id="ct-race-scan" title="Scan my cars">${ICO.rotateCw}</button>
          </div>
          <div class="ct-field">
            <label for="ct-race-maxhp">Rival HP limit</label>
            <input type="number" id="ct-race-maxhp" min="0" value="0" placeholder="any">
            <span>0 = no limit</span>
          </div>
          <div class="ct-field">
            <label for="ct-race-repeat">Repeat races</label>
            <input type="number" id="ct-race-repeat" min="1" max="999" step="1" value="1">
            <span>1 = once</span>
          </div>
          <div class="ct-race-actions">
            <button class="ct-action" id="ct-race-btn">${ICO.playL}Find Race</button>
            <button class="ct-action" id="ct-launch-btn">${ICO.playL}Race</button>
          </div>
          <div id="ct-race-status"></div>
        </div>
        <div id="ct-panel-settings" role="tabpanel" aria-labelledby="ct-tab-settings" hidden>
          <div class="ct-section"><h3>Appearance</h3></div>
          <div class="ct-field">
            <label for="ct-theme">Theme</label>
            <select id="ct-theme">
              <option value="modern">Modern Dark</option>
              <option value="aero">Windows 7 Aero — Classic</option>
              <option value="aero-dark">Windows 7 Aero — Dark</option>
            </select>
          </div>
          <div class="ct-field" id="ct-glass-row" hidden>
            <label for="ct-glass">Glass transparency</label>
            <input type="range" id="ct-glass" min="0" max="100" value="65">
            <output id="ct-glass-value" for="ct-glass"></output>
          </div>
        </div>
        <div class="ct-section ct-activity">
          <h3>Activity log</h3>
          <span id="ct-next"></span>
          <button id="ct-clear-log">Clear</button>
          <button id="ct-emergency-all" title="Emergency stop — stop jobs and races">${ICO.squareF}Stop all</button>
        </div>
        <div id="ct-log" role="log" aria-label="Activity log"></div>
      </div>
      <button type="button" id="ct-resize" aria-label="Resize panel with arrow keys, Enter for automatic size" title="Drag to resize · Double-click to reset">
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 14 14 2M7 14 14 7M12 14 14 12" stroke="currentColor" stroke-width="1.6"/></svg>
      </button>
    `;
    // Bundled Geist variable font (fonts/Geist-Variable.woff2, web-accessible).
    try {
      const fontStyle = document.createElement('style');
      fontStyle.id = 'ct-fonts';
      const fUrl = function (f) { return chrome.runtime.getURL('fonts/' + f); };
      fontStyle.textContent =
        "@font-face { font-family:'Geist'; src:url('" + fUrl('Geist-Variable.woff2') + "') format('woff2'); font-weight:100 900; font-style:normal; font-display:swap; }\n" +
        "#ct-auto-overlay, #ct-auto-overlay * { font-family:'Geist', system-ui, sans-serif; }\n" +
        "#ct-auto-overlay { font-variant-numeric: tabular-nums; }\n" +
        "#ct-auto-overlay * { text-align: left; }\n" +
        "#ct-auto-overlay label, #ct-auto-overlay h2, #ct-auto-overlay h3 { line-height: 1; }\n" +
        "#ct-auto-overlay button { font-weight: 500; line-height: 1.5; display: flex; align-items: center; justify-content: center; gap: 8px; }\n" +
        "#ct-startstop, #ct-race-btn, #ct-launch-btn { height: 36px; }\n" +
        "#ct-auto-overlay select, #ct-auto-overlay input, #ct-auto-overlay pre { font-weight: 400; line-height: 1.5; }\n" +
        "#ct-auto-overlay select, #ct-auto-overlay input { height: 36px; }\n" +
        "#ct-auto-overlay button:focus-visible, #ct-auto-overlay select:focus-visible, #ct-auto-overlay input:focus-visible { outline: none; box-shadow: 0 0 0 3px color-mix(in oklch, var(--ring) 45%, transparent); border-color: var(--ring); }\n" +
        "#ct-auto-overlay button { transition: background-color .15s ease, opacity .15s ease, filter .15s ease, color .15s ease; }\n" +
        "#ct-auto-overlay button:hover { opacity: .9; }\n" +
        "#ct-auto-overlay button:active { filter: brightness(0.97); }\n" +
        "#ct-auto-hide, #ct-auto-close, #ct-bays-toggle { border-radius: var(--radius-md); }\n" +
        "#ct-auto-hide:hover, #ct-auto-close:hover, #ct-bays-reload:hover, #ct-race-scan:hover, #ct-bays-toggle:hover { background: var(--accent) !important; color: var(--accent-foreground) !important; }\n" +
        "#ct-auto-overlay select { appearance: none; -webkit-appearance: none; padding-right: 30px !important; background-image: url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%23a1a1aa' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><path d='m6 9 6 6 6-6'/></svg>\") !important; background-repeat: no-repeat !important; background-position: right 8px center !important; background-size: 14px !important; }\n" +
        `
        #ct-auto-panel { max-height:var(--panel-height); overflow:auto; scrollbar-width:thin; overscroll-behavior:contain; }
        #ct-auto-status { font-size:12px; color:var(--muted-foreground); }
        #ct-auto-status::before { content:"Jobs: "; }
        #ct-auto-status[data-running=true] { color:#86dfb5; }
        #ct-auto-panel .ct-field, #ct-auto-panel .ct-section, #ct-auto-panel .ct-race-actions {
          display:flex; gap:8px; align-items:center; margin-bottom:10px;
        }
        #ct-auto-panel .ct-field label { flex:0 0 104px; font-weight:500; line-height:1.4; }
        #ct-auto-panel .ct-field span { color:var(--muted-foreground); }
        #ct-auto-panel .ct-field input, #ct-auto-panel select, #ct-bays input[type=search] {
          box-sizing:border-box; background-color:var(--background); border:1px solid var(--input);
          color:var(--foreground); border-radius:var(--radius-md); padding:0 9px; height:34px; font-size:12px; min-width:0;
        }
        #ct-auto-panel .ct-field input { width:66px; }
        #ct-auto-panel #ct-backup-clicks { width:16px; height:16px; flex-shrink:0; accent-color:var(--primary); }
        #ct-auto-panel select { flex:1; }
        #ct-auto-panel .ct-section { gap:4px; margin-bottom:6px; }
        #ct-auto-panel .ct-section h3 { color:var(--muted-foreground); font-size:11px; letter-spacing:.07em; text-transform:uppercase; margin:0 auto 0 0; font-weight:600; }
        #ct-auto-panel .ct-section button, #ct-race-scan {
          border:0; padding:0 7px; cursor:pointer; color:var(--muted-foreground); font-size:12px;
          height:28px; background:transparent; border-radius:var(--radius-sm);
        }
        #ct-auto-panel #ct-race-scan { height:34px; width:34px; background:var(--secondary); color:var(--foreground); }
        #ct-auto-panel .ct-action { width:100%; border:0; border-radius:var(--radius-md); cursor:pointer; background:var(--primary); color:var(--primary-foreground); font-size:13px; font-weight:600; }
        #ct-auto-panel .ct-activity { margin-top:14px; padding-top:10px; border-top:1px solid var(--border); }
        #ct-auto-panel #ct-emergency-all { background:#482529; color:#ffb5b5; padding:0 10px; gap:5px; }
        #ct-auto-panel #ct-emergency-all:hover { background:#642c32; }
        #ct-auto-panel #ct-clear-log:hover { color:var(--foreground); background:var(--secondary); }
        #ct-race-status, #ct-log { padding:10px; background:var(--background); border:1px solid var(--border); border-radius:var(--radius-md); overflow-wrap:anywhere; white-space:pre-wrap; }
        #ct-race-status:empty { display:none; }
        #ct-log { overflow:auto; max-height:132px; padding:4px 10px; scrollbar-width:thin; font-size:12px; line-height:1.45; }
        #ct-next { font-size:11px; color:var(--muted-foreground); margin-right:4px; }
        #ct-log:empty::before { content:"No activity yet"; line-height:28px; color:var(--muted-foreground); }
        @media(max-width:390px) {
          #ct-auto-panel .ct-field { flex-wrap:wrap; gap:6px; }
          #ct-auto-panel .ct-field label { flex-basis:100%; }
          #ct-auto-panel .ct-section h3 { font-size:10px; letter-spacing:.02em; }
        }
        ` +
        "#ct-log::-webkit-scrollbar { width: 8px; height: 8px; }\n" +
        "#ct-log::-webkit-scrollbar-thumb { background: var(--secondary); border-radius: var(--radius-md); }\n" +
        "#ct-auto-overlay .ct-ico { width: 14px; height: 14px; flex-shrink: 0; vertical-align: -2px; }\n" +
        "#ct-auto-overlay button .ct-ico { width: 16px; height: 16px; }\n" +
        "#ct-auto-overlay button .ct-ico { vertical-align: middle; }\n" +
        "#ct-auto-panel [role=tab] { flex:1; padding:6px; font-size:12px; cursor:pointer; border:none; border-radius:var(--radius-sm); background:transparent; color:var(--muted-foreground); }\n" +
        "#ct-auto-panel [aria-selected=true] { background:var(--secondary); color:var(--secondary-foreground); }\n" +
        "#ct-bays { --bay-w1:54px; --bay-w2:72px; max-height:clamp(200px,45vh,420px); overflow:auto; scrollbar-width:thin; margin-bottom:14px; background:var(--background); border:1px solid var(--border); border-radius:var(--radius-md); }\n" +
        "@media(max-width:360px) { #ct-bays { --bay-w1:44px; --bay-w2:58px; } }\n" +
        "#ct-bays details { grid-area:1/1/auto/-1; min-width:0; }\n" +
        "#ct-bays summary { position:relative; list-style:none; cursor:pointer; box-sizing:border-box; height:34px; line-height:34px; padding:0 10px 0 calc(var(--bay-w1) + var(--bay-w2) + 10px); overflow:hidden; text-overflow:ellipsis; font-size:12px; }\n" +
        "#ct-bays summary:hover, #ct-bays details[open] summary { background:var(--secondary); }\n" +
        "#ct-bays details:not([open]) summary::after { content:''; position:absolute; left:calc(var(--bay-w1) + var(--bay-w2) + 10px); right:30px; bottom:3px; height:2px; border-radius:1px; background:var(--split,none); }\n" +
        "#ct-bays summary::before { content:''; float:right; width:6px; height:6px; border:solid var(--muted-foreground); border-width:0 1.5px 1.5px 0; transform:rotate(45deg); margin:12px 3px 0 10px; }\n" +
        "#ct-bays details[open] summary::before { transform:rotate(225deg); margin-top:15px; }\n" +
        "#ct-bays summary:focus-visible { outline:2px solid var(--ring); outline-offset:-2px; }\n" +
        "#ct-bays details label { display:flex; align-items:center; gap:5px; min-height:28px; cursor:pointer; white-space:normal; }\n" +
        "#ct-bays label:has(:disabled:not(:checked)) { color:var(--muted-foreground); cursor:default; }\n" +
        "#ct-auto-overlay #ct-bays input[type=checkbox] { height:16px; width:16px; flex-shrink:0; accent-color:var(--primary); }\n" +
        "#ct-bays input[type=search] { width:calc(100% - 20px); margin:8px 10px 4px; }\n" +
        "#ct-bays details > span { padding:0 10px; }\n" +
        "#ct-bays .ct-shares { grid-column:1/-1; min-width:0; padding:6px 10px 10px; }\n" +
        "#ct-bays details:not([open]) + .ct-shares { display:none; }\n" +
        "#ct-bays .ct-shares:empty { display:none; }\n" +
        "#ct-bays .ct-share { display:flex; justify-content:space-between; padding-left:6px; margin:4px 0; white-space:normal; }\n" +
        "#ct-bays .ct-equal { background:var(--secondary); color:var(--foreground); border:0; border-radius:var(--radius-sm); cursor:pointer; height:24px; padding:0 9px; font-size:11px; margin-left:auto; }\n" +
        "#ct-bays .ct-split { position:relative; display:flex; align-items:center; height:28px; margin:3px 12px; background:var(--split) center/100% 8px no-repeat; }\n" +
        "#ct-bays .ct-dot { position:absolute; transform:translateX(-50%); width:24px; height:26px; display:grid; place-items:center; cursor:ew-resize; touch-action:none; border-radius:6px; }\n" +
        "#ct-bays .ct-dot::after { content:''; width:15px; height:15px; background:white; border:2px solid #222; border-radius:50%; }\n" +
        "#ct-bays .ct-dot:focus-visible { outline:2px solid white; z-index:2; }\n" +
        "#ct-bays .ct-choices { display:block; max-height:140px; overflow:auto; scrollbar-width:thin; padding:0 10px; }\n" +
        "#ct-bays .ct-bay { display:grid; grid-template-columns:var(--bay-w1) var(--bay-w2) 1fr; white-space:nowrap; }\n" +
        "#ct-bays .ct-bay + .ct-bay { border-top:1px solid var(--border); }\n" +
        "#ct-bays .ct-bay-label, #ct-bays .ct-state { grid-row:1; align-self:start; height:34px; line-height:34px; z-index:1; pointer-events:none; }\n" +
        "#ct-bays .ct-bay-label { grid-column:1; padding-left:10px; font-weight:600; font-size:12px; }\n" +
        "#ct-bays .ct-state { grid-column:2; display:flex; align-items:center; gap:6px; font-size:11px; color:var(--muted-foreground); }\n" +
        "#ct-bays .ct-state::before { content:''; width:6px; height:6px; border-radius:50%; background:currentColor; }\n" +
        "#ct-bays [data-state='1'] { color:#86dfb5; } #ct-bays [data-state='2'] { color:#fcd083; } #ct-bays [data-state='3'] { color:#98caff; } #ct-bays [data-state='4'] { color:#ff9999; }\n" +
        "#ct-log .ct-log-line { display:flex; align-items:baseline; gap:8px; padding:4px 0; }\n" +
        "#ct-log .ct-log-line + .ct-log-line { border-top:1px solid var(--border); }\n" +
        "#ct-log [data-kind=good] { color:#86dfb5; } #ct-log [data-kind=warn] { color:#fcd083; }\n" +
        "#ct-log .ct-log-time { color:var(--muted-foreground); flex-shrink:0; font-size:11px; }\n" +
        "#ct-auto-overlay ::selection { background: var(--primary); color: var(--primary-foreground); }";
      fontStyle.textContent += `
        #ct-glass-value { color:var(--muted-foreground); min-width:34px; text-align:right; flex-shrink:0; }
        #ct-auto-overlay #ct-glass { flex:1; min-width:0; margin:0; height:24px; cursor:pointer; accent-color:var(--ring); }
        #ct-auto-overlay[data-theme^="aero"] {
          box-sizing:border-box; padding:0 6px 6px; border:1px solid #22384e; border-radius:8px;
          box-shadow:inset 0 0 0 1px #ffffffa6, 0 6px 20px #0008;
          backdrop-filter:blur(14px) saturate(145%);
          background:
            linear-gradient(117deg,transparent 9%,#ffffff35 9.3%,#ffffff09 19%,transparent 19.3% 55%,#ffffff29 55.3%,transparent 65%),
            linear-gradient(#ffffff60,transparent 36px),rgb(var(--glass-tint) / var(--glass-alpha));
          --glass-tint:135 191 239; --title-color:#071929; --halo:#fff;
        }
        #ct-auto-overlay[data-theme="aero-dark"] { --glass-tint:12 24 42; --title-color:#fff; --halo:#001023; }
        #ct-auto-overlay[data-theme^="aero"] * { font-family:"Segoe UI",Tahoma,sans-serif; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-bar {
          padding:0 2px 0 5px!important; height:35px; gap:0!important;
          background:transparent!important; border:none!important; color:var(--title-color)!important;
          text-shadow:0 0 3px var(--halo),0 0 6px var(--halo),0 0 10px var(--halo);
        }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-status { color:inherit; margin-right:10px; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-bar button {
          align-self:flex-start; width:30px; height:21px; padding:0!important;
          color:white!important; border:1px solid #0007!important; border-top:0!important;
          border-radius:0 0 0 5px; box-shadow:inset 0 0 0 1px #ffffff70,0 1px #fff6;
          background:linear-gradient(#c1def399,#84b3d599 49%,#34659199 51%,#73b1dc99)!important;
        }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-bar svg { filter:drop-shadow(0 1px 1px #000); stroke-width:3; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-bar #ct-auto-close {
          width:44px; border-radius:0 0 5px 0; background:linear-gradient(#f3aa98,#d77260 49%,#ac321c 51%,#d75a36)!important;
        }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-bar button:hover { filter:brightness(1.25); opacity:1; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel {
          --radius:5px; --radius-md:4px; --radius-sm:3px; --ring:#0079c5;
          --face:linear-gradient(#fff,#f1f1f1 48%,#e4e4e4 52%,#d6d6d6);
          --shine:inset 0 0 0 1px #ffffffa6; --edge:#8a949f;
          border:1px solid #20364d!important; border-radius:2px!important; box-shadow:0 0 0 1px #ffffff65!important;
        }
        #ct-auto-overlay[data-theme="aero"] #ct-auto-panel {
          color-scheme:light; --card:#f2f4f7; --background:#fff; --foreground:#152234; --card-foreground:#152234;
          --secondary:#e3f2ff; --secondary-foreground:#003966; --muted-foreground:#455970;
          --primary:#0069ad; --primary-foreground:#fff; --border:#becbd7; --input:#8597a8; --accent:#d8efff;
          --split1:#00659f; --split2:#985400; --split3:#007050; --split4:#ad304f; --split5:#6c42ac;
        }
        #ct-auto-overlay[data-theme="aero-dark"] #ct-auto-panel {
          --card:#192431; --background:#101a25; --secondary:#30475c; --border:#42566a; --input:#61768d;
          --primary:#97d9ff; --ring:#60bdff; --muted-foreground:#b3c6d9; --edge:#607993;
          --face:linear-gradient(#536679,#405469 48%,#2c4056 52%,#26384a); --shine:inset 0 1px #ffffff42;
        }
        #ct-auto-overlay[data-theme^="aero"] [role=tablist] {
          background:transparent!important; border-bottom:1px solid var(--edge); padding:0 0 0 3px!important; gap:2px;
        }
        #ct-auto-overlay[data-theme^="aero"] :is([role=tab],.ct-equal,#ct-race-scan,#ct-clear-log) {
          border:1px solid var(--edge); background:var(--face); color:var(--foreground); box-shadow:var(--shine);
        }
        #ct-auto-overlay[data-theme^="aero"] [role=tab] { margin-bottom:-1px; border-radius:4px 4px 0 0; }
        #ct-auto-overlay[data-theme^="aero"] [role=tab][aria-selected=true] {
          background:var(--card); border-top:3px solid var(--ring); border-bottom-color:var(--card); font-weight:600;
        }
        #ct-auto-overlay[data-theme^="aero"] :is(input[type=number],input[type=search],select,#ct-log,#ct-bays) {
          box-shadow:inset 0 1px 3px #0002,0 1px #ffffff30;
        }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel .ct-action {
          background:linear-gradient(#55afe6,#2385be 48%,#00629e 52%,#087ab6)!important;
          border:1px solid #004975; box-shadow:var(--shine); color:white!important; text-shadow:0 1px 2px #002a55;
        }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel :is(#ct-emergency-all,.ct-action[data-stop=true]) {
          background:linear-gradient(#d36a5a,#ba4031 48%,#96271b 52%,#a73525)!important;
          color:white; border:1px solid #812018; box-shadow:var(--shine);
        }
        #ct-auto-overlay[data-theme^="aero"] .ct-dot::after { background:var(--face); border-color:var(--edge); box-shadow:var(--shine); }
        #ct-auto-overlay[data-theme^="aero"] .ct-dot:focus-visible { outline-color:var(--ring); }
        #ct-auto-overlay[data-theme="aero"] :is([data-state="1"],[data-kind=good]) { color:#006535; }
        #ct-auto-overlay[data-theme="aero"] :is([data-state="2"],[data-kind=warn]) { color:#834400; }
        #ct-auto-overlay[data-theme="aero"] [data-state="3"] { color:#005796; }
        #ct-auto-overlay[data-theme="aero"] [data-state="4"] { color:#a32216; }
        /* Windows 7 common controls */
        #ct-auto-overlay[data-theme="aero"] #ct-auto-panel { --hot:linear-gradient(#eaf6fd,#d9f0fc 48%,#bee6fd 52%,#a7d9f5); --hot-edge:#3c7fb1; --row:linear-gradient(#f3f9ff,#dcebfd); --row-edge:#a9cdf3; --heading:#003399; --well:#fff; --arrow:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='7' height='4'><path d='M0 0h7L3.5 4z' fill='%23222'/></svg>"); --tick:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='13' height='13'><path d='M3 6l2.5 3L10 3' fill='none' stroke='%2321409a' stroke-width='2'/></svg>"); --bar:linear-gradient(90deg,#e3e3e3,#f3f3f3 40%,#ececec); --thumb:linear-gradient(90deg,#f5f5f5,#e6e6e6 48%,#d3d3d3 52%,#c5c5c5); }
        #ct-auto-overlay[data-theme="aero-dark"] #ct-auto-panel { --hot:linear-gradient(#7fa9c9,#5c8bb0 48%,#37698f 52%,#2f618a); --hot-edge:#8fd0ff; --row:linear-gradient(#2b4a66,#213b54); --row-edge:#4f7da3; --heading:#a5d6ff; --well:#0c141d; --arrow:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='7' height='4'><path d='M0 0h7L3.5 4z' fill='%23dfefff'/></svg>"); --tick:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='13' height='13'><path d='M3 6l2.5 3L10 3' fill='none' stroke='%239fdcff' stroke-width='2'/></svg>"); --bar:linear-gradient(90deg,#14202c,#1e2d3c 40%,#192633); --thumb:linear-gradient(90deg,#5d7389,#4a6178 48%,#354b61 52%,#2c4157); }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel { font-size:12px; border-radius:0!important; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel :is(label,.ct-bay-label) { font-weight:400; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel .ct-section h3 { color:var(--heading); font-size:13px; font-weight:400; letter-spacing:0; text-transform:none; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel [role=tab] { padding:4px 6px; font-weight:400; border-radius:2px 2px 0 0; margin-top:2px; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel [role=tab]:not([aria-selected=true]):hover { background:var(--hot); border-color:var(--hot-edge); opacity:1; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel [role=tab][aria-selected=true] { background:var(--card); border-top:3px solid var(--ring); border-bottom-color:var(--card); margin-top:0; box-shadow:none; font-weight:600; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel :is(input[type=number],input[type=search]) { height:24px; padding:0 5px; border-radius:0; background:var(--well); border-color:var(--input); }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel :is(input[type=number],input[type=search]):is(:hover,:focus) { border-color:var(--hot-edge); box-shadow:none; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel select { height:24px; padding:0 24px 0 7px!important; border-radius:3px; border-color:var(--edge); box-shadow:var(--shine); background:var(--arrow) right 8px center/7px 4px no-repeat,var(--face)!important; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel select:hover { border-color:var(--hot-edge); background:var(--arrow) right 8px center/7px 4px no-repeat,var(--hot)!important; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel select option { background:var(--well); color:var(--foreground); }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel .ct-field input[type=checkbox], #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel #ct-bays input[type=checkbox] { appearance:none; width:13px; height:13px; margin:0; padding:0; border:1px solid var(--input); border-radius:0; background:linear-gradient(135deg,var(--border),var(--well) 75%); box-shadow:inset 0 0 0 1px var(--well); }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel .ct-field #ct-backup-clicks { width:13px; height:13px; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel .ct-field input[type=checkbox]:checked, #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel #ct-bays input[type=checkbox]:checked { background:var(--tick) center/13px no-repeat,linear-gradient(135deg,var(--border),var(--well) 75%); }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel input[type=checkbox]:not(:disabled):hover { border-color:var(--hot-edge)!important; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel input[type=checkbox]:disabled { opacity:.5; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel #ct-glass { appearance:none; background:transparent; height:24px; padding:0; border:0; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel #ct-glass::-webkit-slider-runnable-track { height:4px; border:1px solid var(--edge); background:var(--well); box-shadow:inset 0 1px 1px #0003; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel #ct-glass::-webkit-slider-thumb { appearance:none; box-sizing:border-box; width:11px; height:20px; margin-top:-9px; border:1px solid var(--edge); border-radius:2px 2px 5px 5px; background:var(--face); box-shadow:var(--shine); }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel #ct-glass:hover::-webkit-slider-thumb { background:var(--hot); border-color:var(--hot-edge); }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel .ct-split { background:linear-gradient(#ffffffb0,#ffffff45 48%,transparent 52%) center/100% 12px no-repeat,var(--split) center/100% 12px no-repeat; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel .ct-dot::after { width:9px; height:20px; border:1px solid var(--edge); border-radius:2px 2px 5px 5px; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel .ct-dot:hover::after { background:var(--hot); border-color:var(--hot-edge); }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel :is(#ct-bays,#ct-log,#ct-race-status) { border-radius:0; border-color:var(--input); background:var(--well); }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel #ct-bays summary { border:1px solid transparent; border-radius:3px; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel #ct-bays .ct-bay + .ct-bay { border-top:0; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel #ct-bays summary:hover, #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel #ct-bays details[open] summary { background:var(--row); border-color:var(--row-edge); box-shadow:inset 0 0 0 1px #ffffff40; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel #ct-bays summary::before { width:7px; height:4px; border:0; transform:none; margin:0; background:var(--arrow) no-repeat; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel #ct-bays details[open] summary::before { transform:rotate(180deg); }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel .ct-log-line { padding:2px 0!important; border-top:0!important; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel button { border-radius:3px; font-weight:400; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel :is(#ct-clear-log,#ct-emergency-all,.ct-equal) { height:23px; padding:0 10px; font-size:12px; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel #ct-race-scan { width:26px; height:24px; padding:0; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel :is(#ct-bays-reload,#ct-bays-toggle) { width:24px; height:22px; padding:0; border:1px solid transparent; color:var(--heading); }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel :is(#ct-bays-reload,#ct-bays-toggle,#ct-race-scan,#ct-clear-log,.ct-equal):hover { background:var(--hot)!important; border-color:var(--hot-edge); color:var(--foreground)!important; box-shadow:var(--shine); opacity:1; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel .ct-action { height:28px; border-radius:3px; font-size:12px; font-weight:400; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel .ct-race-actions .ct-action, #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel #ct-startstop { height:28px; }
        #ct-auto-overlay[data-theme="aero"] #ct-auto-panel .ct-action:not([data-stop=true]) { background:var(--face)!important; border-color:var(--hot-edge); color:#000!important; text-shadow:none; box-shadow:inset 0 0 0 1px #4fd0f8b0,inset 0 0 0 2px #ffffffa0; }
        #ct-auto-overlay[data-theme="aero"] #ct-auto-panel .ct-action:not([data-stop=true]):hover { background:var(--hot)!important; opacity:1; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel button:active { filter:brightness(.92); }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel button:focus-visible { outline:1px dotted var(--foreground); outline-offset:-4px; box-shadow:var(--shine); }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel, #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel * { scrollbar-width:auto!important; scrollbar-color:auto!important; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel::-webkit-scrollbar, #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel ::-webkit-scrollbar { width:15px; height:15px; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel::-webkit-scrollbar-track, #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel ::-webkit-scrollbar-track { background:var(--bar); }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel::-webkit-scrollbar-thumb, #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel ::-webkit-scrollbar-thumb { background:var(--thumb); border:1px solid var(--edge); border-radius:2px; min-height:24px; }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel::-webkit-scrollbar-thumb:hover, #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel ::-webkit-scrollbar-thumb:hover { border-color:var(--hot-edge); }
        #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel::-webkit-scrollbar-button:single-button, #ct-auto-overlay[data-theme^="aero"] #ct-auto-panel ::-webkit-scrollbar-button:single-button { display:block; height:15px; background:var(--bar); }
        #ct-auto-overlay[data-theme="aero"] #ct-auto-panel::-webkit-scrollbar-button:single-button:vertical:decrement, #ct-auto-overlay[data-theme="aero"] #ct-auto-panel ::-webkit-scrollbar-button:single-button:vertical:decrement { background:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='9' height='9'><path d='M1 6h7L4.5 2z' fill='%23444'/></svg>") center no-repeat,var(--bar); }
        #ct-auto-overlay[data-theme="aero"] #ct-auto-panel::-webkit-scrollbar-button:single-button:vertical:increment, #ct-auto-overlay[data-theme="aero"] #ct-auto-panel ::-webkit-scrollbar-button:single-button:vertical:increment { background:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='9' height='9'><path d='M1 3h7L4.5 7z' fill='%23444'/></svg>") center no-repeat,var(--bar); }
        #ct-auto-overlay[data-theme="aero-dark"] #ct-auto-panel::-webkit-scrollbar-button:single-button:vertical:decrement, #ct-auto-overlay[data-theme="aero-dark"] #ct-auto-panel ::-webkit-scrollbar-button:single-button:vertical:decrement { background:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='9' height='9'><path d='M1 6h7L4.5 2z' fill='%23cfe4f7'/></svg>") center no-repeat,var(--bar); }
        #ct-auto-overlay[data-theme="aero-dark"] #ct-auto-panel::-webkit-scrollbar-button:single-button:vertical:increment, #ct-auto-overlay[data-theme="aero-dark"] #ct-auto-panel ::-webkit-scrollbar-button:single-button:vertical:increment { background:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='9' height='9'><path d='M1 3h7L4.5 7z' fill='%23cfe4f7'/></svg>") center no-repeat,var(--bar); }
      `;
      // Size from the overlay itself, including the Aero frame and the space left after dragging.
      fontStyle.textContent += `
        #ct-auto-overlay [hidden] { display:none!important; }
        #ct-auto-overlay #ct-auto-bar { box-sizing:border-box; }
        #ct-auto-overlay #ct-auto-bar h2 { white-space:nowrap; }
        #ct-auto-overlay #ct-auto-status { min-width:0; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
        #ct-auto-overlay #ct-auto-panel {
          display:flex!important; flex-direction:column; overflow:hidden;
          font-size:13px; line-height:1.45; padding:12px!important;
        }
        #ct-auto-overlay #ct-auto-panel[hidden] { display:none!important; }
        #ct-auto-panel > [role=tablist], #ct-auto-panel > .ct-activity { flex:none; }
        #ct-auto-panel > [role=tabpanel] {
          overflow:auto; min-height:0; overscroll-behavior:contain; scrollbar-width:thin;
          padding:2px; margin:-2px;
        }
        #ct-auto-overlay #ct-auto-panel #ct-log {
          flex:none; max-height:clamp(32px,calc(var(--panel-height) * .14),112px);
          font-size:13px; box-sizing:border-box;
        }
        #ct-auto-overlay #ct-auto-panel :is(.ct-log-time,#ct-next,.ct-state) { font-size:12px; }
        #ct-auto-overlay #ct-auto-panel .ct-activity { flex-wrap:wrap; margin:8px 0 4px; padding-top:8px; }
        #ct-auto-overlay #ct-auto-panel .ct-section h3 {
          text-transform:none; letter-spacing:normal; font-size:13px; line-height:1.4;
        }
        #ct-auto-overlay #ct-auto-panel .ct-field { margin-bottom:8px; }
        #ct-auto-overlay #ct-auto-panel .ct-field label { flex-basis:112px; }
        #ct-auto-overlay #ct-auto-panel .ct-field span { min-width:0; font-size:12px; }
        #ct-auto-overlay #ct-auto-panel :is(select, input, button) { font-size:13px; }
        #ct-auto-overlay #ct-auto-panel :is(select, input[type=number], input[type=search]) { height:32px; }
        #ct-auto-overlay #ct-auto-panel .ct-field input[type=number] { width:68px; }
        #ct-auto-overlay #ct-auto-panel .ct-race-actions button { min-width:0; height:auto; min-height:32px; padding:4px; }
        #ct-auto-overlay #ct-auto-panel #ct-bays {
          --bay-w1:60px; --bay-w2:80px; margin-bottom:12px;
          max-height:clamp(112px,calc(var(--panel-height) - 426px),420px);
        }
        #ct-auto-overlay #ct-auto-panel #ct-bays:has(details[open]) { max-height:none; overflow:visible; }
        #ct-auto-overlay #ct-auto-panel #ct-bays .ct-bay { grid-template-columns:var(--bay-w1) var(--bay-w2) minmax(0,1fr); }
        #ct-auto-overlay #ct-auto-panel #ct-bays :is(.ct-bay-label,.ct-state) {
          height:auto; min-height:32px; line-height:32px;
        }
        #ct-auto-overlay #ct-auto-panel #ct-bays :is(.ct-bay-label,summary) { font-size:13px; }
        #ct-auto-overlay #ct-auto-panel #ct-bays summary {
          display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center; min-height:32px; height:auto;
          gap:8px; white-space:normal; line-height:18px; padding:6px 28px 6px calc(var(--bay-w1) + var(--bay-w2));
        }
        #ct-auto-overlay #ct-auto-panel #ct-bays details summary::before { position:absolute; right:10px; top:44%; margin:0; }
        #ct-auto-overlay #ct-auto-panel #ct-bays summary::after { left:calc(var(--bay-w1) + var(--bay-w2)); }
        #ct-bays .ct-job-name { overflow-wrap:anywhere; }
        #ct-bays .ct-metric { font-variant-numeric:tabular-nums; color:var(--muted-foreground); font-size:12px; text-align:right; }
        #ct-auto-overlay #ct-bays details label { line-height:1.4; padding:2px 0; overflow-wrap:anywhere; gap:8px; }
        #ct-auto-overlay #ct-bays .ct-share { gap:8px; overflow-wrap:anywhere; }
        #ct-auto-overlay #ct-bays .ct-share strong { flex:none; }
        #ct-auto-overlay #ct-bays .ct-choices { max-height:clamp(88px,22vh,168px); }
        #ct-auto-overlay #ct-auto-panel :focus-visible { outline:2px solid var(--ring); outline-offset:-2px; }
        #ct-auto-overlay[data-theme=modern] {
          --card:#1b1e21!important; --card-foreground:#f3f5f6!important; --background:#15181b!important;
          --secondary:#292e33!important; --muted-foreground:#bdc4cb!important; --ring:#ffbf55!important;
          --primary:#ffbf55!important; --primary-foreground:#211b10!important; --input:#515960!important;
          --radius-md:4px!important; --radius-xl:8px!important; --radius-sm:4px!important;
          box-shadow:0 6px 24px #0004; border-radius:8px;
        }
        #ct-auto-overlay[data-theme=modern] #ct-auto-bar {
          padding:6px 8px 4px 14px!important; border-bottom:0!important; gap:4px!important;
        }
        #ct-auto-overlay[data-theme=modern] #ct-auto-bar h2 { font-size:14px!important; }
        #ct-auto-overlay[data-theme=modern] #ct-auto-panel { padding-top:0!important; box-shadow:none!important; }
        #ct-auto-overlay[data-theme=modern] [role=tablist] {
          background:transparent!important; border-radius:0!important; padding:0!important; border-bottom:1px solid var(--input);
        }
        #ct-auto-overlay[data-theme=modern] [role=tab] { background:transparent; border-radius:0; padding:8px 4px; }
        #ct-auto-overlay[data-theme=modern] [role=tab]:hover { color:white; }
        #ct-auto-overlay[data-theme=modern] [aria-selected=true] { color:var(--primary); box-shadow:0 2px var(--primary); }
        #ct-auto-overlay[data-theme=modern] #ct-auto-panel .ct-section h3 { font-weight:500; color:var(--foreground); }
        #ct-auto-overlay[data-theme=modern] #ct-bays, #ct-auto-overlay[data-theme=modern] #ct-log {
          background:transparent; border:0; border-radius:0; padding:0;
        }
        #ct-auto-overlay[data-theme=modern] #ct-bays .ct-bay-label { padding-left:2px; font-weight:500; }
        #ct-auto-overlay[data-theme=modern] #ct-bays .ct-bay { border-bottom:1px solid var(--border); border-top:0; }
        #ct-auto-overlay[data-theme=modern] #ct-bays summary { color:var(--foreground); }
        #ct-auto-overlay[data-theme=modern] #ct-bays .ct-state { color:var(--muted-foreground); }
        #ct-auto-overlay[data-theme=modern] #ct-bays [data-state="1"]::before { background:#81d8ab; }
        #ct-auto-overlay[data-theme=modern] #ct-bays [data-state="3"]::before { background:var(--primary); }
        #ct-auto-overlay[data-theme=modern] #ct-bays [data-state="4"]::before { background:#ff9090; }
        #ct-auto-overlay[data-theme=modern] #ct-launch-btn:not([data-stop=true]) { background:var(--secondary)!important; color:var(--foreground)!important; }
        #ct-auto-overlay[data-theme^=aero] #ct-auto-bar { background:linear-gradient(#ffffff91,#d8edff73)!important; }
        #ct-auto-overlay[data-theme=aero-dark] #ct-auto-bar { background:linear-gradient(#26374c9c,#102136c9)!important; }
        #ct-auto-overlay[data-theme^=aero] #ct-auto-panel { font-size:13px; }
        #ct-auto-overlay[data-theme^=aero] #ct-auto-panel #ct-bays summary { padding-block:5px; height:auto; line-height:18px; }
        #ct-auto-overlay[data-theme^=aero] #ct-auto-panel :is(#ct-race-scan,#ct-clear-log,#ct-emergency-all,.ct-equal,#ct-startstop) { min-height:28px; }
        #ct-auto-overlay[data-theme^=aero] #ct-auto-panel .ct-action { min-height:32px; }
        #ct-auto-overlay[data-theme^=aero] #ct-auto-panel input::placeholder { color:var(--muted-foreground); opacity:1; }
        #ct-auto-overlay[data-theme=aero-dark] #ct-auto-panel { --muted-foreground:#c7d8e8; --input:#7991a9; }
        #ct-auto-overlay[data-theme=aero-dark] #ct-auto-panel .ct-action:not([data-stop=true]) {
          background:linear-gradient(#276d9c,#1e567e 48%,#10436b 52%,#17567e)!important;
        }
        @container (max-width:399px) {
          #ct-auto-overlay #ct-auto-panel .ct-field { flex-wrap:wrap; gap:6px; }
          #ct-auto-overlay #ct-auto-panel .ct-field label { flex-basis:100%; }
          #ct-auto-overlay #ct-auto-panel .ct-backup { display:grid; grid-template-columns:20px 1fr; }
          #ct-auto-panel .ct-backup input { grid-area:1/1; }
          #ct-auto-panel .ct-backup span { grid-column:2; }
          #ct-auto-overlay #ct-auto-panel #ct-bays .ct-bay { grid-template-columns:1fr auto; }
          #ct-auto-overlay #ct-auto-panel #ct-bays :is(.ct-bay-label,.ct-state) { height:24px; min-height:24px; line-height:24px; padding:0 8px; }
          #ct-auto-overlay[data-theme] #ct-auto-panel #ct-bays summary { padding:24px 24px 6px 8px; }
          #ct-auto-overlay[data-theme] #ct-auto-panel #ct-bays details summary::before { top:auto; bottom:12px; margin:0; }
          #ct-auto-overlay #ct-auto-panel #ct-bays summary::after { left:8px; }
          #ct-auto-panel .ct-activity #ct-next:not(:empty) { order:1; flex-basis:100%; }
        }
        @container (max-width:340px) {
          #ct-auto-overlay #ct-auto-panel { padding:8px!important; }
          #ct-auto-overlay #ct-auto-bar { gap:0!important; padding-inline:4px!important; }
          #ct-auto-status::before { content:none; }
          #ct-auto-overlay #ct-auto-bar #ct-auto-status { margin-right:4px; }
          #ct-auto-overlay #ct-auto-panel .ct-section button { padding-inline:6px; }
          #ct-auto-panel .ct-race-actions { flex-wrap:wrap; }
          #ct-auto-overlay #ct-auto-panel [role=tab] { padding-inline:2px; min-width:0; }
        }
        @media (max-height:480px) {
          #ct-auto-overlay #ct-auto-panel { padding-block:4px!important; }
          #ct-auto-overlay #ct-auto-panel .ct-activity { margin:4px 0; padding-top:4px; }
          #ct-auto-overlay #ct-auto-panel [role=tablist] { margin-bottom:6px!important; }
        }
      `;
      fontStyle.textContent += `
        #ct-auto-overlay #ct-auto-bar { touch-action:none; cursor:grab!important; }
        #ct-auto-overlay[data-gesture] { backdrop-filter:none; }
        #ct-auto-overlay[data-gesture="move"] { will-change:transform; }
        #ct-auto-overlay[data-gesture="move"] #ct-auto-bar { cursor:grabbing!important; }
        #ct-auto-overlay #ct-resize {
          position:absolute; bottom:0; right:0; width:22px; height:22px; padding:0 3px 3px 0;
          border:none; background:transparent; color:var(--muted-foreground); cursor:nwse-resize;
          touch-action:none; align-items:end; justify-content:end; z-index:3;
        }
        #ct-auto-overlay[data-theme=aero] #ct-resize { color:#214669; }
        #ct-auto-overlay[data-theme=aero-dark] #ct-resize { color:#def; }
        #ct-auto-overlay #ct-resize:hover { color:var(--ring); }
        #ct-auto-overlay #ct-auto-panel[hidden] + #ct-resize { display:none; }
        #ct-auto-overlay #ct-auto-panel #ct-log { padding-right:16px; }
        #ct-auto-overlay[data-sized] #ct-auto-panel { height:var(--panel-height); }
        #ct-auto-overlay[data-sized] #ct-auto-panel > [role=tabpanel] { flex:1 1 auto; }
        #ct-auto-overlay[data-sized] #ct-auto-panel #ct-bays:not(:has(details[open])) {
          max-height:max(112px,calc(var(--panel-height) - 420px));
        }
        #ct-auto-overlay #ct-auto-panel #ct-bays summary.ct-multi {
          grid-template-columns:auto minmax(0,1fr);
        }
        #ct-auto-overlay #ct-bays .ct-multi .ct-metric { white-space:normal; word-spacing:2px; }
        #ct-auto-overlay[data-theme^=aero] #ct-auto-panel #ct-bays details:not([open]) summary.ct-multi {
          padding-bottom:14px;
        }
        #ct-auto-overlay[data-theme^=aero] #ct-auto-panel #ct-bays details:not([open]) summary.ct-multi::after {
          height:8px; bottom:3px; border-radius:2px;
          box-shadow:0 0 0 1px var(--edge),inset 0 1px #ffffff60;
        }
        #ct-auto-overlay[data-theme^=aero] #ct-bays .ct-multi .ct-metric { color:var(--foreground); font-weight:600; }
        @container (max-width:399px) {
          #ct-auto-overlay[data-theme^=aero] #ct-auto-panel #ct-bays details:not([open]) summary.ct-multi::before { bottom:20px; }
        }
      `;
      document.head.appendChild(fontStyle);
    } catch (e) {}
    document.body.appendChild(host);

    // Available workers: remember the last used number. Saved on change
    // and on Start; restored instantly from localStorage on tab reload,
    // then synced from chrome.storage.
    const workersEl = host.querySelector('#ct-workers');
    const intervalMinEl = host.querySelector('#ct-job-interval-min');
    const intervalMaxEl = host.querySelector('#ct-job-interval-max');
    const ctIntervalMs = function () {
      let mn = parseInt(intervalMinEl.value, 10) || 8;
      let mx = parseInt(intervalMaxEl.value, 10) || mn;
      if (mn > mx) { const t = mn; mn = mx; mx = t; }
      return { min: Math.max(1, mn) * 1000, max: Math.max(1, mx) * 1000 };
    };
    try {
      intervalMinEl.value = localStorage.getItem('ctJobIntervalMin') || '8';
      intervalMaxEl.value = localStorage.getItem('ctJobIntervalMax') || '15';
      // Migrate the old single-value ctJobInterval setting to the new min/max pair.
      const oldIv = localStorage.getItem('ctJobInterval');
      if (oldIv && !localStorage.getItem('ctJobIntervalMin')) {
        const s = String(Math.round(Number(oldIv) / 1000) || 8);
        intervalMinEl.value = s; intervalMaxEl.value = s;
      }
    } catch (e) {}
    const applyInterval = async function () {
      const iv = ctIntervalMs();
      try { localStorage.setItem('ctJobIntervalMin', String(iv.min / 1000)); localStorage.setItem('ctJobIntervalMax', String(iv.max / 1000)); } catch (e) {}
      try {
        const res = await chrome.runtime.sendMessage({ type: 'jobInterval', intervalMs: iv.min, maxIntervalMs: iv.max });
        if (!res || !res.ok) log('Restart jobs to apply the interval.');
      } catch (e) { log('Reload the game tab to apply the interval.'); }
    };
    intervalMinEl.addEventListener('change', applyInterval);
    intervalMaxEl.addEventListener('change', applyInterval);
    // Off: clicks go straight to the game canvas. On: chrome.debugger clicks.
    // The page engine reads this from the root element's dataset.
    const backupEl = host.querySelector('#ct-backup-clicks');
    const applyBackup = function () { document.documentElement.dataset.ctBackup = backupEl.checked ? '1' : '0'; };
    try { backupEl.checked = localStorage.getItem('ctBackupClicks') === '1'; } catch (e) {}
    applyBackup();
    backupEl.addEventListener('change', function () {
      applyBackup();
      try { localStorage.setItem('ctBackupClicks', backupEl.checked ? '1' : '0'); } catch (e) {}
    });
    const saveWorkers = function () {
      const v = Math.max(0, parseInt(workersEl.value, 10) || 0);
      try { localStorage.setItem('ctWorkers', String(v)); } catch (e) {}
      try { chrome.storage.local.set({ workerCount: v }, function () { void chrome.runtime.lastError; }); } catch (e) {}
    };
    try {
      const savedW = localStorage.getItem('ctWorkers');
      if (savedW != null && savedW !== '') workersEl.value = savedW;
    } catch (e) {}
    try {
      chrome.storage.local.get(['workerCount'], function (r) {
        if (!chrome.runtime.lastError && r && r.workerCount != null) workersEl.value = r.workerCount;
      });
    } catch (e) {}
    workersEl.addEventListener('change', saveWorkers);

    // Restore saved position (panel collapsed-state is restored further below,
    // after panel/hideBtn/panelHidden are declared)
    let savedCollapsed = false;
    let panelX = 20, panelY = 60;
    function placePanel(x, y) {
      panelX = Math.round(x);
      panelY = Math.round(y);
      host.style.transform = `translate3d(${panelX}px,${panelY}px,0)`;
    }
    try {
      const saved = JSON.parse(localStorage.getItem('ctAutoOverlayV2') || '{}');
      if (Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
        panelX = saved.x;
        panelY = saved.y;
      }
      savedCollapsed = !!saved.collapsed;
      host.querySelector('#ct-auto-panel').hidden = savedCollapsed;
    } catch (e) {}

    const bar = host.querySelector('#ct-auto-bar');
    const panel = host.querySelector('#ct-auto-panel');
    const statusEl = host.querySelector('#ct-auto-status');
    const logEl = host.querySelector('#ct-log');
    host.querySelector('#ct-clear-log').addEventListener('click', () => logEl.replaceChildren());
    const autoWidth = host.style.width;
    let preferredSize = null;
    try {
      const size = JSON.parse(localStorage.getItem('ctPanelSize'));
      if (size && Number.isFinite(size.width) && Number.isFinite(size.height)) preferredSize = size;
    } catch (e) {}
    function fitPanel() {
      if (host.style.display === 'none') return;
      host.toggleAttribute('data-sized', !!preferredSize);
      host.style.width = preferredSize ? Math.min(Math.max(300,preferredSize.width), window.innerWidth - 16) + 'px' : autoWidth;
      const frame = bar.offsetHeight + (host.dataset.theme === 'modern' ? 0 : 8);
      const minimum = panel.hidden ? frame : Math.min(320,frame + 260);
      const top = Math.max(0, Math.min(panelY, window.innerHeight - minimum - 8));
      const available = window.innerHeight - top - 8;
      const height = preferredSize ? Math.min(Math.max(320,preferredSize.height),available) : available;
      placePanel(Math.max(0, Math.min(panelX, window.innerWidth - host.offsetWidth)), top);
      host.style.setProperty('--panel-height', Math.max(0, height - frame) + 'px');
    }
    const grip = host.querySelector('#ct-resize');
    function bounds() {
      const left = panelX, top = panelY;
      const frame = bar.offsetHeight + (host.dataset.theme === 'modern' ? 0 : 8);
      return {left, top, frame, width:host.offsetWidth, height:host.offsetHeight,
        viewportWidth:window.innerWidth, viewportHeight:window.innerHeight};
    }
    function resizeTo(width,height,box = bounds()) {
      const maxWidth = Math.min(box.viewportWidth - 16, box.viewportWidth - box.left);
      const maxHeight = box.viewportHeight - box.top - 8;
      preferredSize = {
        width: Math.min(maxWidth, Math.max(300, Math.round(width))),
        height: Math.min(maxHeight, Math.max(320, Math.round(height)))
      };
      host.toggleAttribute('data-sized', true);
      host.style.width = preferredSize.width + 'px';
      host.style.setProperty('--panel-height', Math.max(0,preferredSize.height - box.frame) + 'px');
    }
    function saveSize() {
      try {
        if (preferredSize) localStorage.setItem('ctPanelSize', JSON.stringify(preferredSize));
        else localStorage.removeItem('ctPanelSize');
      } catch (e) {}
    }
    function savePosition() {
      try {
        localStorage.setItem('ctAutoOverlayV2', JSON.stringify({
          x:panelX, y:panelY, collapsed:panel.hidden
        }));
      } catch (e) {}
    }
    // Measure once at pointer-down. Coalesce movement without forcing layout
    // between writes, and commit the final position before releasing capture.
    function beginGesture(e) {
      const handle = e.currentTarget;
      const moving = handle === bar;
      if (!e.isPrimary || e.button !== 0 || host.dataset.gesture || (moving && e.target.closest('button'))) return;
      e.preventDefault();
      e.stopPropagation();
      handle.setPointerCapture(e.pointerId);
      const box = bounds();
      const minHeight = panel.hidden ? box.frame : Math.min(320,box.frame + 260);
      host.dataset.gesture = moving ? 'move' : 'resize';
      let dx = 0, dy = 0, nextFrame = 0;
      function paint() {
        nextFrame = 0;
        if (moving) placePanel(box.left + dx, box.top + dy);
        else resizeTo(box.width + dx, box.height + dy, box);
      }
      function update(event) {
        if (event.pointerId !== e.pointerId) return;
        event.stopPropagation();
        dx = event.clientX - e.clientX;
        dy = event.clientY - e.clientY;
        if (moving) {
          dx = Math.max(-box.left,Math.min(dx,box.viewportWidth - box.width - box.left));
          dy = Math.max(-box.top,Math.min(dy,box.viewportHeight - minHeight - box.top - 8));
        }
        if (!nextFrame) nextFrame = requestAnimationFrame(paint);
      }
      function finish(event) {
        if (event.pointerId !== e.pointerId) return;
        if (event.type === 'pointerup' && (dx || dy || event.clientX !== e.clientX || event.clientY !== e.clientY)) update(event);
        handle.removeEventListener('pointermove',update);
        for (const type of endings) handle.removeEventListener(type,finish);
        if (nextFrame) {
          cancelAnimationFrame(nextFrame);
          paint();
        }
        delete host.dataset.gesture;
        if (moving) {
          fitPanel();
          savePosition();
        } else saveSize();
      }
      const endings = ['pointerup','pointercancel','lostpointercapture'];
      handle.addEventListener('pointermove',update);
      for (const type of endings) handle.addEventListener(type,finish);
    }
    grip.addEventListener('pointerdown',beginGesture);
    bar.addEventListener('pointerdown',beginGesture);
    grip.addEventListener('dblclick', () => { preferredSize = null; fitPanel(); saveSize(); });
    grip.addEventListener('keydown', e => {
      const steps = {ArrowLeft:[-16,0],ArrowRight:[16,0],ArrowUp:[0,-16],ArrowDown:[0,16]};
      if (e.key === 'Enter' || e.key === ' ') { preferredSize = null; fitPanel(); }
      else if (Object.hasOwn(steps,e.key)) {
        const [x,y] = steps[e.key];
        resizeTo(host.offsetWidth + x, host.offsetHeight + y);
      } else return;
      e.preventDefault();
      saveSize();
    });
    const theme = host.querySelector('#ct-theme');
    const glass = host.querySelector('#ct-glass');
    function applyAppearance() {
      host.dataset.theme = theme.value;
      host.style.setProperty('--glass-alpha', String(1 - Number(glass.value) / 100));
      host.querySelector('#ct-glass-row').hidden = theme.value === 'modern';
      host.querySelector('#ct-glass-value').textContent = glass.value + '%';
      fitPanel();
    }
    try {
      const prefs = JSON.parse(localStorage.getItem('ctAppearance') || '{}');
      if ([...theme.options].some(opt => opt.value === prefs.theme)) theme.value = prefs.theme;
      if (Number.isFinite(prefs.glass)) glass.value = prefs.glass;
    } catch (e) {}
    applyAppearance();
    function saveAppearance() {
      applyAppearance();
      try {
        localStorage.setItem('ctAppearance', JSON.stringify({theme:theme.value, glass:Number(glass.value)}));
      } catch (e) { log('Could not save appearance settings.'); }
    }
    theme.addEventListener('change', saveAppearance);
    glass.addEventListener('input', applyAppearance);
    glass.addEventListener('change', saveAppearance);
    window.addEventListener('resize', fitPanel);
    const tabs = [...host.querySelectorAll('[role=tab]')];
    function setActiveTab(name, persist) {
      for (const tab of tabs) {
        const selected = tab.id === 'ct-tab-' + name;
        tab.setAttribute('aria-selected', String(selected));
        tab.tabIndex = selected ? 0 : -1;
        host.querySelector('#' + tab.getAttribute('aria-controls')).hidden = !selected;
      }
      if (persist) try { localStorage.setItem('ctActiveTab', name); } catch (e) {}
    }
    for (const tab of tabs) {
      tab.addEventListener('click', () => setActiveTab(tab.id.slice(7), true));
      tab.addEventListener('keydown', e => {
        if (!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return;
        e.preventDefault();
        const step = e.key === 'ArrowLeft' ? -1 : 1;
        const next = e.key === 'Home' ? tabs[0] : e.key === 'End' ? tabs.at(-1) : tabs[(tabs.indexOf(tab) + step + tabs.length) % tabs.length];
        next.click();
        next.focus();
      });
    }
    let activeTab = 'jobs';
    try {
      const savedTab = localStorage.getItem('ctActiveTab');
      if (tabs.some(tab => tab.id === 'ct-tab-' + savedTab)) activeTab = savedTab;
    } catch (e) {}
    setActiveTab(activeTab, false);

    // Hide / show panel
    const hideBtn = host.querySelector('#ct-auto-hide');
    let panelHidden = false; // starts expanded
    if (savedCollapsed) {
      panelHidden = true;
      panel.hidden = true;
      hideBtn.innerHTML = ICO.plus;
    }
    hideBtn.addEventListener('click', function () {
      panelHidden = !panelHidden;
      panel.hidden = panelHidden;
      hideBtn.innerHTML = panelHidden ? ICO.plus : ICO.minus;
      fitPanel();
      savePosition();
    });

    // Close overlay entirely (hide only — the toolbar icon toggles it back)
    const closeBtn = host.querySelector('#ct-auto-close');
    closeBtn.addEventListener('click', function () {
      host.style.display = 'none';
    });

    // Toolbar icon toggles the overlay (there is no popup anymore — the
    // overlay is the only UI). Background injects this script into tabs
    // opened before install/update, then sends this message.
    try {
      chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
        if (msg && msg.type === 'ctToggleOverlay') {
          const showing = host.style.display === 'none';
          host.style.display = showing ? '' : 'none';
          if (showing) fitPanel();
          sendResponse({ ok: true, shown: showing });
        }
      });
    } catch (e) {}

    // --- Panel button handlers ---
    // Engine messages are technical; show a plain sentence and keep the
    // original as the row's tooltip. Kinds: good, warn, info; null hides it.
    const bayNums = Object.create(null);
    const LOG_RULES = [
      [/^(Trusted click:|(Start|Stop) message sent|Stopping\.\.\.|Emergency stop|menu already open|idle$)/, null],
      // Routine waiting and menu steps: nothing for the user to act on.
      [/^((finished|expired) job on bay|opened Service Menu|switching Service Menu|waiting: worker limit|all bays busy|open bay menu shows|Waiting for (assigned job|work bays))/, null],
      [/^requesting trusted click on (.+?) Start.*? at \S+(?: for bay (\S+))?/, 'good', m => bayText(m[2]) + 'Starting ' + m[1]],
      [/^collected finished job on bay h=(\S+)/, 'good', m => bayText('h:' + m[1]) + 'Job collected'],
      [/^collected expired job on bay h=(\S+)/, 'warn', m => bayText('h:' + m[1]) + 'Expired job cleared'],
      [/^selected job "(.+)" is locked \(unlock Lv (.+?)\)/, 'warn', m => m[1] + ' is locked until level ' + m[2]],
      [/^No selected jobs available/, 'warn', () => 'None of this bay\'s jobs are available. Choose others.'],
      [/^closing Max Workers/, 'warn', () => 'No free workers in the game, closing the popup'],
      [/^(.+) Start is off-screen/, 'warn', m => 'Could not find ' + m[1] + ' in the menu'],
      [/^no game stage found/, 'warn', () => 'Game not ready yet'],
      [/^Starting work bay jobs \(workers=(\d+)\)/, 'info', m => 'Jobs started (' + (m[1] === '0' ? 'unlimited workers' : m[1] + (m[1] === '1' ? ' worker' : ' workers')) + ')'],
      [/^Stopped \(emergency\)/, 'warn', () => 'Everything stopped'],
      [/error|stuck|not (found|learned)|no (parked|engine|cars|page|results)|cancelled|could not|reload|restart|holding/i, 'warn'],
      [/^(DONE|race finished|Race \d+\/\d+ done)/i, 'good']
    ];
    function bayText(key) { return key ? 'Bay ' + (bayNums[key] || key.slice(2)) + ': ' : ''; }
    function logEntry(raw) {
      for (const [re, kind, text] of LOG_RULES) {
        const m = raw.match(re);
        if (!m) continue;
        if (!kind) return null;
        return { kind, text: text ? text(m) : raw.charAt(0).toUpperCase() + raw.slice(1) };
      }
      return { kind: 'info', text: raw.charAt(0).toUpperCase() + raw.slice(1) };
    }
    function log(msg) {
      const raw = String(msg);
      const entry = logEntry(raw);
      if (!entry) return;
      const top = logEl.firstChild;
      // Repeats become a count.
      const repeat = top && top.dataset.text === entry.text;
      const count = repeat ? Number(top.dataset.count) + 1 : 1;
      if (repeat) top.remove();
      const line = document.createElement('div');
      line.className = 'ct-log-line';
      line.dataset.kind = entry.kind;
      line.dataset.text = entry.text;
      line.dataset.count = count;
      line.title = raw;
      const tm = document.createElement('span');
      tm.className = 'ct-log-time';
      tm.textContent = new Date().toLocaleTimeString('en-GB');
      const tx = document.createElement('span');
      tx.textContent = entry.text + (count > 1 ? ' \u00d7' + count : '');
      line.append(tm, tx);
      logEl.prepend(line);
      while (logEl.children.length > 60) logEl.lastChild.remove();
    }

    // --- Job dropdown: sort + payout info ---
    function sortedJobs(mode) {
      const arr = CT_JOBS.slice();
      if (mode === 'fastest') arr.sort(function (a, b) { return a[2] - b[2] || ctPerMin(b) - ctPerMin(a); });
      else if (mode === 'payout') arr.sort(function (a, b) { return ctNet(b) - ctNet(a); });
      else if (mode === 'xp') arr.sort(function (a, b) { return ctXpPerMin(b) - ctXpPerMin(a) || ctPerMin(b) - ctPerMin(a); });
      else if (mode === 'unlock') arr.sort(function (a, b) { return a[6] - b[6] || ctPerMin(b) - ctPerMin(a); });
      else if (mode === 'az') arr.sort(function (a, b) { return a[1].localeCompare(b[1]); });
      else arr.sort(function (a, b) { return ctPerMin(b) - ctPerMin(a); }); // bestpay default
      return arr;
    }
    function jobLabel(j, mode) {
      let metric = '';
      if (mode === 'bestpay') metric = '$' + ctPerMin(j).toFixed(2) + '/min';
      if (mode === 'xp') metric = ctXpPerMin(j).toFixed(2) + ' XP/min';
      if (mode === 'fastest') metric = ctFmtTime(j[2]);
      if (mode === 'payout') metric = '$' + ctNet(j).toLocaleString() + ' net';
      if (mode === 'unlock') metric = 'Lv ' + j[6];
      const lock = mode === 'unlock' ? ' · Locked' : ' · Lv' + j[6];
      return j[1] + (metric ? ' — ' + metric : '') + (ctIsLocked(j) ? lock : '');
    }
    const splitColors = ['#7dd3fc', '#fbbf24', '#6ee7b7', '#fda4af', '#c4b5fd'].map((color,i) => `var(--split${i+1},${color})`);
    function equalShares(n) {
      return Array.from({length:n}, (_,i) => Math.floor(100/n) + Number(i < 100%n));
    }
    function splitControl(panel, ids, shares, outputs, summary, metric) {
      const track = document.createElement('div');
      track.className = 'ct-split';
      panel.append(track);
      const boundaries = [];
      function paint() {
        metric.textContent = shares.map(n => n + '%').join(' ');
        summary.title = ids.map((id,i) => ctJobById(id)[1] + ': ' + shares[i] + '%').join('\n');
        let end = 0;
        const stops = shares.map((share, i) => {
          const start = end;
          end += share;
          outputs[i].textContent = share + '%';
          if (i < shares.length - 1) {
            boundaries[i] = end;
            const dot = track.children[i];
            dot.style.left = end + '%';
            dot.setAttribute('aria-valuemin', start + 1);
            dot.setAttribute('aria-valuemax', end + shares[i+1] - 1);
            dot.setAttribute('aria-valuenow', end);
            dot.setAttribute('aria-valuetext', share + '% / ' + shares[i+1] + '%');
          }
          return splitColors[i] + ' ' + start + '% ' + end + '%';
        });
        panel.parentElement.style.setProperty('--split', 'linear-gradient(to right,' + stops.join(',') + ')');
      }
      ids.slice(0,-1).forEach((id,i) => {
        const dot = document.createElement('span');
        dot.className = 'ct-dot';
        dot.tabIndex = 0;
        dot.setAttribute('role','slider');
        dot.setAttribute('aria-label', ctJobById(id)[1] + ' / ' + ctJobById(ids[i+1])[1]);
        function move(value) {
          const delta = Math.max(1 - shares[i], Math.min(shares[i+1] - 1, value - boundaries[i]));
          shares[i] += delta;
          shares[i+1] -= delta;
          paint();
        }
        dot.onpointerdown = e => {
          if (e.button !== 0) return;
          dot.setPointerCapture(e.pointerId);
          dot.focus({preventScroll:true});
        };
        dot.onpointermove = e => {
          if (!dot.hasPointerCapture(e.pointerId)) return;
          const rect = track.getBoundingClientRect();
          if (rect.width) move(Math.round((e.clientX - rect.left) * 100 / rect.width));
        };
        dot.onlostpointercapture = saveBayJobs;
        dot.onkeydown = e => {
          const steps = {ArrowLeft:-1, ArrowDown:-1, ArrowRight:1, ArrowUp:1, Home:-100, End:100};
          if (!Object.hasOwn(steps,e.key)) return;
          e.preventDefault();
          move(boundaries[i] + steps[e.key]);
          saveBayJobs();
        };
        track.append(dot);
      });
      paint();
      if (ids.length < 2) return;
      const reset = document.createElement('button');
      reset.type = 'button';
      reset.className = 'ct-equal';
      reset.textContent = 'Equal split';
      reset.onclick = () => {
        shares.splice(0, shares.length, ...equalShares(ids.length));
        paint();
        saveBayJobs();
      };
      panel.append(reset);
    }
    function renderPool(sel) {
      const panel = sel.nextElementSibling;
      const key = sel.dataset.bayKey;
      const mode = host.querySelector('#ct-sort').value;
      const {ids, shares} = poolFor(key);
      const summary = document.createElement('summary');
      const choices = document.createElement('div');
      choices.className = 'ct-choices';
      const search = document.createElement('input');
      search.type = 'search';
      search.placeholder = 'Search jobs';
      search.setAttribute('aria-label', 'Search jobs for Bay ' + sel.dataset.number);
      const empty = document.createElement('span');
      empty.textContent = 'No matching jobs';
      empty.hidden = true;
      search.oninput = () => {
        const query = search.value.trim().toLowerCase();
        let found = false;
        for (const label of choices.children) {
          const match = label.textContent.toLowerCase().includes(query);
          label.style.display = match ? '' : 'none';
          if (match) found = true;
        }
        empty.hidden = found;
        choices.scrollTop = 0;
      };
      sel.replaceChildren(summary, search, choices, empty);
      const jobs = sortedJobs(mode);
      function refresh() {
        const names = ids.map(id => ctJobById(id)[1]);
        const job = ctJobById(ids[0]);
        const name = document.createElement('span');
        name.className = 'ct-job-name';
        name.textContent = ids.length === 1 ? names[0] : ids.length + ' jobs';
        const metric = document.createElement('span');
        metric.className = 'ct-metric';
        metric.textContent = ids.length === 1 ? jobLabel(job,mode).slice(names[0].length).replace(/^ [—·] /,'') : 'Split';
        summary.replaceChildren(name, metric);
        summary.classList.toggle('ct-multi', ids.length > 1);
        summary.title = ids.length === 1 ? jobLabel(job,mode) : names.join(', ');
        for (const cb of choices.querySelectorAll('input')) {
          cb.checked = ids.includes(cb.value);
          cb.disabled = cb.checked ? ids.length === 1 : ids.length >= 5 || ctIsLocked(ctJobById(cb.value));
          cb.parentElement.title = cb.checked && cb.disabled ? 'Select another job before removing this one' : '';
        }
        panel.replaceChildren();
        panel.parentElement.style.removeProperty('--split');
        if (ids.length < 2) return;
        const outputs = ids.map((id,i) => {
          const row = document.createElement('div');
          row.className = 'ct-share';
          row.style.borderLeft = '4px solid ' + splitColors[i];
          const output = document.createElement('strong');
          output.style.color = splitColors[i];
          row.append(ctJobById(id)[1], output);
          panel.append(row);
          return output;
        });
        splitControl(panel, ids, shares, outputs, summary, metric);
      }
      for (const job of jobs) {
        const label = document.createElement('label');
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.value = String(job[0]);
        cb.onchange = () => {
          if (cb.checked) ids.push(cb.value);
          else ids.splice(ids.indexOf(cb.value), 1);
          shares.splice(0, shares.length, ...equalShares(ids.length));
          ctBayJobs[key] = ids.length === 1 ? ids[0] : 'random';
          refresh();
          saveBayJobs();
        };
        label.append(cb, jobLabel(job, mode));
        choices.append(label);
      }
      refresh();
    }
    function saveJobPrefs() {
      try {
        localStorage.setItem('ctAutoJobPrefs', JSON.stringify({
          jobId: initialJobId,
          sort: host.querySelector('#ct-sort').value,
          initialPool
        }));
      } catch (e) {}
    }
    // Previously unassigned bays retain the saved job.
    let initialJobId = '2';
    let savedPrefs = {};
    try {
      savedPrefs = JSON.parse(localStorage.getItem('ctAutoJobPrefs') || '{}');
      if (savedPrefs.sort) host.querySelector('#ct-sort').value = savedPrefs.sort;
      if (savedPrefs.jobId && ctJobById(savedPrefs.jobId)) initialJobId = String(savedPrefs.jobId);
    } catch (e) {}
    // Use the old shared selection only to seed new Random lists.
    const cleanPool = list => Array.isArray(list) ? [...new Set(list.map(String).filter(ctJobById))].slice(0,5) : [];
    const initialPool = cleanPool(savedPrefs?.initialPool || savedPrefs?.randomJobs);
    const bayPools = Object.create(null);
    function restorePool(saved) {
      const ids = cleanPool(Array.isArray(saved) ? saved : saved?.ids);
      const shares = saved?.shares;
      if (Array.isArray(shares) && shares.length === ids.length && shares.every(n => Number.isInteger(n) && n > 0)
          && shares.reduce((a,b) => a+b,0) === 100) return {ids,shares};
      return {ids, shares:equalShares(ids.length)};
    }
    function poolFor(key) {
      const mode = ctBayJobs[key] || initialJobId;
      if (mode !== 'random') return bayPools[key] = restorePool([mode]);
      if (!bayPools[key]) bayPools[key] = restorePool(initialPool);
      if (!bayPools[key].ids.length) bayPools[key] = restorePool([initialJobId]);
      return bayPools[key];
    }
    const baysEl = host.querySelector('#ct-bays');
    const ctBayJobs = Object.create(null);
    try {
      for (const [key, id] of Object.entries(JSON.parse(localStorage.getItem('ctBayJobs') || '{}'))) {
        if (/^(h:.+|n:\d+)$/.test(key) && (id === 'random' || ctJobById(id))) ctBayJobs[key] = String(id);
      }
      for (const [key, list] of Object.entries(JSON.parse(localStorage.getItem('ctBayPools') || '{}'))) {
        bayPools[key] = restorePool(list);
      }
    } catch (e) {}
    const ctBayKey = b => b.h != null ? 'h:' + b.h : 'n:' + b.bay;
    const ctBayJobsPayload = () => Object.fromEntries(Object.entries(ctBayJobs).map(
      ([key, mode]) => [key, mode === 'random' ? poolFor(key) : mode]
    ));
    function saveBayJobs() {
      try {
        localStorage.setItem('ctBayJobs', JSON.stringify(ctBayJobs));
        localStorage.setItem('ctBayPools', JSON.stringify(bayPools));
      } catch (e) { log('Could not save bay preferences.'); }
      syncJobs();
    }
    async function syncJobs() {
      try {
        const res = await chrome.runtime.sendMessage({
          type: 'bayJobs', job: initialJobId, bayJobs: ctBayJobsPayload()
        });
        if (!res || !res.ok) log('Restart jobs to apply your choices.');
      } catch (e) { log('Reload the game tab to apply your choices.'); }
    }
    // One bay is open at a time (shared details name); keep it in view.
    baysEl.addEventListener('toggle', e => {
      if (e.target.open) e.target.parentElement.scrollIntoView({ block: 'nearest' });
    }, true);
    function updateBayOptions(sel) {
      const mode = host.querySelector('#ct-sort').value;
      const revision = mode + ':' + ctPlayerLevel;
      if (sel.dataset.options === revision || sel === document.activeElement) return;
      sel.dataset.options = revision;
      renderPool(sel);
    }
    host.querySelector('#ct-sort').addEventListener('change', () => {
      saveJobPrefs();
      baysEl.querySelectorAll('.ct-bay-job').forEach(updateBayOptions);
    });
    function renderBays(list) {
      if (!list || !list.length) return;
      list.forEach(b => { bayNums[ctBayKey(b)] = b.bay; });
      const rows = baysEl.children;
      if (rows.length !== list.length || list.some((b,i) => rows[i].dataset.bayKey !== ctBayKey(b))) {
        // Defer structural changes until the user finishes choosing a job.
        if (baysEl.contains(document.activeElement)) return;
        baysEl.innerHTML = list.map(b => {
          const key = ctEsc(ctBayKey(b));
          const num = ctEsc(b.bay);
          return `<div class="ct-bay" data-bay-key="${key}"><span class="ct-bay-label">Bay ${num}</span><span class="ct-state"></span><details name="ct-bay-jobs" class="ct-bay-job" data-number="${num}" data-bay-key="${key}" aria-label="Jobs for Bay ${num}"></details><div class="ct-shares"></div></div>`;
        }).join('');
      }
      list.forEach((b,i) => {
        const [,label,sel] = rows[i].children;
        label.dataset.state = b.state;
        label.textContent = b.label;
        updateBayOptions(sel);
      });
    }

    // --- Race autoplay (engine tracks the shift point live per gear in MAIN world) ---
    const raceBtn = host.querySelector('#ct-race-btn');
    const launchBtn = host.querySelector('#ct-launch-btn');
    const raceCarEl = host.querySelector('#ct-race-car');
    const raceMaxEl = host.querySelector('#ct-race-maxhp');
    const raceRepeatEl = host.querySelector('#ct-race-repeat');
    const raceStatusEl = host.querySelector('#ct-race-status');
    let raceOn = false;
    let launchOn = false; // "Race" button: launch + shift only (panel already open)
    let raceHeard = false;
    // Repeat-races session: after each finished race the overlay re-arms
    // until raceRepeatDone reaches raceRepeatTotal. raceRepeatToken is
    // bumped on manual stop/emergency/new arm to cancel a pending repeat.
    let raceRepeatTotal = 1;
    let raceRepeatDone = 0;
    let raceRepeatTimer = null;
    let raceRepeatToken = 0;
    function raceRepeatCount() {
      const n = parseInt(raceRepeatEl.value, 10);
      return isNaN(n) ? 1 : Math.min(999, Math.max(1, n));
    }
    try {
      const savedRep = parseInt(localStorage.getItem('ctRaceRepeat'), 10);
      if (!isNaN(savedRep)) raceRepeatEl.value = String(Math.min(999, Math.max(1, savedRep)));
    } catch (e) {}
    raceRepeatEl.addEventListener('change', function () {
      raceRepeatEl.value = String(raceRepeatCount());
      try { localStorage.setItem('ctRaceRepeat', raceRepeatEl.value); } catch (e) {}
    });
    // My-cars dropdown: populated from the engine's live picker scan
    // (status.cars = HP list desc). A specific pick wins; "Auto" uses the
    // HP ≤ limit (strongest at/below it), else the strongest car overall.
    let raceCarsSig = '';
    function populateRaceCars(list) {
      // Entries: {hp, name} from the engine (name from the game's Car
      // catalog, may be null until resolved); plain numbers = legacy cache.
      const norm = (list || []).map(function (it) {
        return (it && typeof it === 'object') ? { hp: it.hp, name: it.name || null } : { hp: it, name: null };
      }).filter(function (x) { return x.hp != null; });
      const sig = norm.map(function (x) { return x.hp + ':' + (x.name || ''); }).join(',');
      if (sig === raceCarsSig) return;
      raceCarsSig = sig;
      const prev = raceCarEl.value;
      raceCarEl.innerHTML = '<option value="">Auto — strongest car</option>';
      norm.forEach(function (x) {
        const opt = document.createElement('option');
        opt.value = String(x.hp);
        opt.textContent = x.name ? (x.name + ' — ' + x.hp + ' HP') : (x.hp + ' HP');
        raceCarEl.appendChild(opt);
      });
      if (prev && norm.some(function (x) { return x.hp === parseInt(prev, 10); })) raceCarEl.value = prev;
      else if (prev) {
        // Selected car was removed/sold: fall back to Auto and tell the engine.
        raceCarEl.value = '';
        raceCfg();
        if (raceOn) raceCmd('raceCfg', raceCfg());
      }
      try { localStorage.setItem('ctRaceCars', JSON.stringify(norm)); } catch (e) {}
    }
    try {
      const rcfg = JSON.parse(localStorage.getItem('ctRaceCfg2') || '{}');
      raceMaxEl.value = '0'; // rival HP limit auto-resets to 0 (= any opponent) on refresh
      const savedCars = JSON.parse(localStorage.getItem('ctRaceCars') || '[]');
      if (savedCars.length) populateRaceCars(savedCars);
      if (rcfg.carHp != null) {
        raceCarEl.value = String(rcfg.carHp);
        if (!raceCarEl.value) raceCarEl.value = '';
      }
    } catch (e) {}
    function raceCfg() {
      const mv = parseInt(raceMaxEl.value, 10);
      const cfg = {
        carHp: raceCarEl.value ? parseInt(raceCarEl.value, 10) : null,
        maxHp: (isNaN(mv) || mv <= 0) ? null : mv // 0 = any opponent
      };
      try { localStorage.setItem('ctRaceCfg2', JSON.stringify(cfg)); } catch (e) {}
      return cfg;
    }
    raceCarEl.addEventListener('change', function () { if (raceOn) raceCmd('raceCfg', raceCfg()); else raceCfg(); });
    raceMaxEl.addEventListener('change', function () { if (raceOn) raceCmd('raceCfg', raceCfg()); else raceCfg(); });
    function raceCmd(type, cfg) {
      try { chrome.runtime.sendMessage({ type: type, cfg: cfg || {} }, function () {}); } catch (e) {}
    }
    // (raceCarEl/raceMaxEl change listeners above call raceCmd after its definition via closure at click time)
    function raceStopSession(statusText) {
      raceRepeatToken++;
      if (raceRepeatTimer) { clearTimeout(raceRepeatTimer); raceRepeatTimer = null; }
      raceOn = false;
      raceBtn.innerHTML = ICO.playL + 'Find Race';
      raceBtn.dataset.stop = 'false';
      raceBtn.style.background = 'var(--primary)'; raceBtn.style.color = 'var(--primary-foreground)';
      if (statusText) raceStatusEl.textContent = statusText;
    }
    function startRaceOnce() {
      const cfg = raceCfg();
      raceOn = true;
      raceBtn.innerHTML = ICO.squareL + 'Stop find race';
      raceBtn.dataset.stop = 'true';
      raceBtn.style.background = 'var(--destructive)'; raceBtn.style.color = '#fff';
      raceCmd('raceArm', cfg);
      raceStatusEl.textContent = raceRepeatTotal > 1
        ? 'Race ' + (raceRepeatDone + 1) + '/' + raceRepeatTotal + ' — arming…'
        : 'Arming… (open the Practice race if needed)';
      raceHeard = false;
      setTimeout(function () { if (raceOn && !raceHeard) log('No engine reply yet — reload the extension + game tab, then try Find Race again.'); }, 4000);
    }
    // --- "Race" button: launch + gear shifts only (practice panel open) ---
    function launchStopSession(statusText) {
      launchOn = false;
      launchBtn.innerHTML = ICO.playL + 'Race';
      launchBtn.dataset.stop = 'false';
      launchBtn.style.background = 'var(--primary)'; launchBtn.style.color = 'var(--primary-foreground)';
      if (statusText) raceStatusEl.textContent = statusText;
    }
    function startLaunchOnce() {
      const cfg = raceCfg();
      cfg.launchShiftOnly = true; // engine skips car finding/picking + results exit
      launchOn = true;
      launchBtn.innerHTML = ICO.squareL + 'Stop race';
      launchBtn.dataset.stop = 'true';
      launchBtn.style.background = 'var(--destructive)'; launchBtn.style.color = '#fff';
      raceCmd('raceArm', cfg);
      raceStatusEl.textContent = 'Race armed — launch & shift only (open the Practice race panel)';
      raceHeard = false;
      setTimeout(function () { if (launchOn && !raceHeard) log('No engine reply yet — open the Practice race panel, then press Race.'); }, 4000);
    }
    raceBtn.addEventListener('click', function () {
      if (raceOn || raceRepeatTimer) {
        raceCmd('raceStop');
        raceStopSession('Find race stopped');
        log('Find race stopped');
      } else {
        if (launchOn) launchStopSession(''); // engine arm below replaces launch state
        raceRepeatToken++;
        raceRepeatTotal = raceRepeatCount();
        raceRepeatDone = 0;
        startRaceOnce();
        log('Find race armed — finds opponent, picks car, launch+shift (live per gear)' + (raceRepeatTotal > 1 ? ' — repeat x' + raceRepeatTotal : ''));
      }
    });
    launchBtn.addEventListener('click', function () {
      if (launchOn) {
        raceCmd('raceStop');
        launchStopSession('Race stopped');
        log('Race (launch & shift) stopped');
      } else {
        if (raceOn || raceRepeatTimer) raceStopSession(''); // engine arm below replaces find state
        startLaunchOnce();
        log('Race armed — launch & shift only (no car finding)');
      }
    });
    // Scan my cars into the dropdown without arming a race.
    host.querySelector('#ct-race-scan').addEventListener('click', function () {
      raceCmd('raceScanCars');
      log('Scanning my cars…');
    });
    document.addEventListener('ctRaceEvent', function (e) {
      const d = e.detail || {};
      raceHeard = true;
      if (d.type === 'log') { log('' + d.line); return; }
      if (d.type === 'cars' && d.cars) { populateRaceCars(d.cars); return; } // standalone scan button
      if (d.type === 'status' && d.status) {
        const s = d.status;
        if (s.cars && s.cars.length) populateRaceCars(s.cars);
        if (!s.on && raceOn) {
          if (s.finished) { // engine confirmed: results OK clicked and menu closed
            raceRepeatDone++;
            if (raceRepeatDone < raceRepeatTotal) {
              // Repeat pending: pause so the game settles back in town,
              // then re-arm for the next race.
              raceOn = false;
              const token = raceRepeatToken;
              log('Race ' + raceRepeatDone + '/' + raceRepeatTotal + ' done — starting next race…');
              if (raceStatusEl) raceStatusEl.textContent = 'Race ' + raceRepeatDone + '/' + raceRepeatTotal + ' done — next race starting…';
              if (raceRepeatTimer) clearTimeout(raceRepeatTimer);
              raceRepeatTimer = setTimeout(function () {
                raceRepeatTimer = null;
                if (token === raceRepeatToken) startRaceOnce();
              }, 3000);
            } else {
              raceStopSession('');
              log('Race finished' + (raceRepeatTotal > 1 ? ' (' + raceRepeatDone + '/' + raceRepeatTotal + ' races)' : ''));
            }
          } else {
            // Manual stop / fuel cancel / timeout: not a finished race —
            // never count it toward the repeat total.
            raceStopSession('');
            log(s.phase === 'cancelled' ? 'Race cancelled — repeat stopped' : 'Race stopped');
          }
        }
        if (!s.on && launchOn) {
          // Launch & shift finished (gear 4 reached) or stopped — no repeat logic.
          launchStopSession('');
          log(s.finished ? 'Race finished (launch & shift)' : 'Race stopped');
        }
        if (raceStatusEl && !raceRepeatTimer) {
          raceStatusEl.textContent =
            (s.on ? 'Running' : 'Stopped') + '\n' +
            'Needle: ' + (s.norm != null ? s.norm + '°' : '—') + ' → target ' + s.target + '°\n' +
            'Gear: ' + (s.gear != null ? s.gear : '—');
        }
      }
    });

    // Single Start/Stop toggle: Start when stopped, Stop when running.
    // Synced from engine status in refreshStatus (covers runs started elsewhere too).
    const runBtn = host.querySelector('#ct-startstop');
    let autoRunning = false;
    function setRunBtn(running) {
      autoRunning = !!running;
      statusEl.dataset.running = String(autoRunning);
      runBtn.innerHTML = running ? ICO.squareL + 'Stop Jobs' : ICO.playL + 'Start Jobs';
      runBtn.dataset.stop = String(autoRunning);
      runBtn.style.background = running ? 'var(--destructive)' : 'var(--primary)';
      runBtn.style.color = running ? '#fff' : 'var(--primary-foreground)';
    }
    runBtn.addEventListener('click', async function () {
      if (autoRunning) {
        log('Stopping...');
        try {
          await chrome.runtime.sendMessage({ type: 'stopRun' });
          setRunBtn(false);
          log('Stop message sent');
          refreshStatus();
        } catch (e) { log('Stop error: ' + e); }
        return;
      }
      const workers = parseInt(host.querySelector('#ct-workers').value, 10) || 0;
      saveWorkers();
      log('Starting work bay jobs (workers=' + workers + ')');
      try {
        const iv = ctIntervalMs();
        await chrome.runtime.sendMessage({ type: 'run', job: initialJobId, workerCount: workers, intervalMs: iv.min, maxIntervalMs: iv.max, bayJobs: ctBayJobsPayload() });
        setRunBtn(true);
        log('Start message sent');
        refreshStatus(); // auto-scan work bays right away (engine ticks immediately at start)
        setTimeout(refreshStatus, 800);
      } catch (e) { log('Start error: ' + e); }
    });

    // Shared emergency stop in the activity header stops
    // BOTH job automation and race autoplay (race stop also closes the
    // car-picker popup and cancels any pending race repeat).
    function emergencyStopAll() {
      log('Emergency stop — stopping job automation and race autoplay…');
      setRunBtn(false);
      try { chrome.runtime.sendMessage({ type: 'stopRun' }, function () { void chrome.runtime.lastError; }); } catch (e) {}
      try { raceCmd('raceStop'); } catch (e) {}
      raceStopSession('Race autoplay stopped (emergency)');
      launchStopSession('Race stopped (emergency)');
      log('Stopped (emergency)');
      refreshStatus();
    }
    host.querySelector('#ct-emergency-all').addEventListener('click', emergencyStopAll);

    // Status polling (auto-scans at overlay start, on Start/Stop, then every 4s)
    let statusTimer = null;
    host.querySelector('#ct-bays-reload').addEventListener('click', refreshStatus);
    // Collapsible Job-info / Work-bays boxes (chevron toggles, state saved).
    function wireCollapsible(btnSel, boxEl, storeKey, labelName) {
      const btn = host.querySelector(btnSel);
      if (!btn || !boxEl) return;
      let collapsed = false;
      try { collapsed = localStorage.getItem(storeKey) === '1'; } catch (e) {}
      const apply = function () {
        boxEl.style.display = collapsed ? 'none' : '';
        btn.setAttribute('aria-expanded', String(!collapsed));
        btn.innerHTML = collapsed ? ICO.chevronRight : ICO.chevronDown;
        btn.title = (collapsed ? 'Show ' : 'Hide ') + labelName;
      };
      apply();
      btn.addEventListener('click', function () {
        collapsed = !collapsed;
        apply();
        try { localStorage.setItem(storeKey, collapsed ? '1' : '0'); } catch (e) {}
      });
    }
    wireCollapsible('#ct-bays-toggle', host.querySelector('#ct-bays'), 'ctBaysCollapsed', 'work bays');
    function refreshStatus() {
      try {
        chrome.runtime.sendMessage({ type: 'status' }, function (res) {
          if (chrome.runtime.lastError || !res || !res.ok || !res.status) {
            setRunBtn(false);
            statusEl.textContent = 'No engine in this tab';
            const baysEl0 = host.querySelector('#ct-bays');
            if (!baysEl.children.length) baysEl0.textContent = 'No engine in this tab —\nreload the extension + game tab.';
            return;
          }
          const s = res.status;
          statusEl.textContent = s.running ? 'Running' : 'Stopped';
          setRunBtn(s.running);
          // Live player level (from engine menu scan) -> refresh lock markers/info
          if (s.playerLevel && s.playerLevel !== ctPlayerLevel) {
            ctPlayerLevel = s.playerLevel;
          }
          // Work bay status section
          renderBays(s.baysDetailed);
          if (s.action && s.action !== (statusEl.dataset.lastAction || '')) {
            log(s.action);
            statusEl.dataset.lastAction = s.action;
          }
          // Current random interval, shown beside the log title.
          host.querySelector('#ct-next').textContent = s.running && s.nextDelayMs ? 'Interval ' + (s.nextDelayMs / 1000).toFixed(1) + ' sec' : '';
        });
      } catch (e) {}
    }
    refreshStatus();
    statusTimer = setInterval(refreshStatus, 4000);

    // Listen for bridge clicks (for debugging)
    document.addEventListener('ctAutoClick', function (e) {
      log('Trusted click: ' + e.detail.x + ',' + e.detail.y);
    });

    // Cleanup on page unload
    window.addEventListener('beforeunload', function () {
      if (statusTimer) clearInterval(statusTimer);
    });

    // Expose reopen function for background script
    window.__ctAutoReopenOverlay = function () {
      if (!document.getElementById('ct-auto-overlay')) {
        // Re-inject by re-running this IIFE logic (simplified: reload tab is easier)
        console.log('[Car Town Auto] Overlay closed; reload tab to reopen, or click extension icon');
      }
    };
  })();
}
