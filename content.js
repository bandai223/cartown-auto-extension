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
      position: fixed; top: 60px; left: 20px; z-index: 2147483647;
      font-family: 'Geist', system-ui, -apple-system, sans-serif; font-size: 12px; font-weight: 400; line-height: 1.5;
      pointer-events: auto; user-select: none; color-scheme: dark; text-align: left;
      width: 260px; /* fixed width */
      /* shadcn/ui dark-neutral theme tokens (ui.shadcn.com/docs/theming), */
      /* translated to vanilla CSS — components below reference these vars. */
      --background: oklch(0.145 0 0); --foreground: oklch(0.985 0 0);
      --card: oklch(0.205 0 0); --card-foreground: oklch(0.985 0 0);
      --primary: oklch(0.922 0 0); --primary-foreground: oklch(0.205 0 0);
      --secondary: oklch(0.269 0 0); --secondary-foreground: oklch(0.985 0 0);
      --muted: oklch(0.269 0 0); --muted-foreground: oklch(0.708 0 0);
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
        <label for="ct-sort" data-slot="field-label" style="display:block; font-size:12px; font-weight:500; color:var(--foreground); margin-bottom:4px;">Sort jobs by:</label>
        <select id="ct-sort" style="width:100%; min-width:0; box-sizing:border-box; padding:8px; margin-bottom:8px; background:var(--background); border:1px solid var(--input); border-radius:var(--radius-md); color:var(--foreground); font-size:12px;">
          <option value="bestpay" selected>Best pay per minute</option>
          <option value="xp">Best XP per minute</option>
          <option value="fastest">Fastest job</option>
          <option value="payout">Biggest payout</option>
          <option value="unlock">Unlock level (lowest first)</option>
          <option value="az">Name A–Z</option>
        </select>
        <div style="display:flex; align-items:center; gap:8px; margin-bottom:4px;">
          <label for="ct-job" data-slot="field-label" style="font-size:12px; font-weight:500; color:var(--foreground); flex:1;">Job:</label>
          <button id="ct-jobinfo-toggle" title="Hide job info" style="background:transparent; border:none; color:var(--muted-foreground); cursor:pointer; padding:4px; line-height:1; flex-shrink:0;">${ICO.chevronDown}</button>
        </div>
        <select id="ct-job" style="width:100%; min-width:0; box-sizing:border-box; padding:8px; margin-bottom:8px; background:var(--background); border:1px solid var(--input); border-radius:var(--radius-md); color:var(--foreground); font-size:12px;"></select>
        <div id="ct-jobinfo" style="padding:8px; background:var(--background); border-radius:var(--radius-md); font-size:12px; color:var(--foreground); white-space:pre-line; margin-bottom:8px;">Select a job…</div>
        <div style="display:flex; align-items:center; gap:8px; font-size:12px; font-weight:500; color:var(--foreground); margin-bottom:4px;">Work bays: <button id="ct-bays-reload" title="Reload work bay status" style="background:var(--secondary); border:none; border-radius:var(--radius-md); color:var(--secondary-foreground); cursor:pointer; font-size:12px; line-height:1; padding:4px 8px;">${ICO.rotateCw}</button><button id="ct-bays-toggle" title="Hide work bays" style="background:transparent; border:none; color:var(--muted-foreground); cursor:pointer; padding:4px; line-height:1; flex-shrink:0; margin-left:auto;">${ICO.chevronDown}</button></div>
        <div id="ct-bays" style="padding:8px; background:var(--background); border-radius:var(--radius-md); font-size:12px; color:var(--foreground); white-space:pre-line; margin-bottom:8px;">Auto-scanning work bays…</div>
        <div style="display:flex; align-items:center; gap:8px; margin-bottom:8px;">
          <label for="ct-workers" data-slot="field-label" style="font-size:12px; font-weight:500; color:var(--foreground);">Available workers:</label>
          <input type="number" id="ct-workers" min="0" max="9" value="2"
            style="width:50px; box-sizing:border-box; padding:8px; background:var(--background); border:1px solid var(--input);
                   border-radius:var(--radius-md); color:var(--foreground); font-size:12px;">
          <span style="font-size:12px; color:var(--muted-foreground);">0=unlimited</span>
        </div>
        <div style="display:flex; align-items:center; gap:8px; margin-bottom:8px;">
          <label for="ct-job-interval-min" style="font-weight:500;">Job interval (s):</label>
          <input type="number" id="ct-job-interval-min" min="1" max="600" value="8" title="Minimum seconds between job ticks"
            style="width:60px; box-sizing:border-box; padding:8px; background:var(--background); border:1px solid var(--input); border-radius:var(--radius-md); color:var(--foreground); font-size:12px;">
          <span style="font-size:12px; color:var(--muted-foreground);">–</span>
          <input type="number" id="ct-job-interval-max" min="1" max="600" value="15" title="Maximum seconds between job ticks"
            style="width:60px; box-sizing:border-box; padding:8px; background:var(--background); border:1px solid var(--input); border-radius:var(--radius-md); color:var(--foreground); font-size:12px;">
        </div>
        <div id="ct-auto-status" style="font-size:12px; color:var(--foreground); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; margin-bottom:8px;">Stopped</div>
        <div style="display:flex; gap:8px; margin-bottom:8px;">
          <button id="ct-startstop" style="flex:1; padding:8px 12px; background:var(--primary); border:none; border-radius:var(--radius-md); color:var(--primary-foreground); cursor:pointer; font-size:12px; font-weight:500;">${ICO.playL}Start</button>
        </div>
        <hr data-slot="separator" style="border:none; height:1px; background:var(--border); margin:12px 0;">
        <h3 style="font-size:13px; font-weight:600; color:var(--foreground); margin:0 0 8px;">Race</h3>
        <div style="display:flex; align-items:center; gap:8px; margin-bottom:8px; min-width:0;">
          <label for="ct-race-car" data-slot="field-label" style="font-size:12px; font-weight:500; color:var(--foreground); flex-shrink:0;">Car:</label>
          <select id="ct-race-car" style="flex:1 1 0; min-width:0; max-width:100%; box-sizing:border-box; padding:8px; background:var(--background); border:1px solid var(--input); border-radius:var(--radius-md); color:var(--foreground); font-size:12px;">
            <option value="">Auto — strongest car</option>
          </select>
          <button id="ct-race-scan" title="Scan my cars" style="background:var(--secondary); border:none; border-radius:var(--radius-md); color:var(--secondary-foreground); cursor:pointer; font-size:12px; line-height:1; padding:8px 10px; height:36px; flex-shrink:0;">${ICO.rotateCw}</button>
        </div>
        <div style="display:flex; align-items:center; gap:8px; margin-bottom:8px; min-width:0;">
          <label for="ct-race-maxhp" data-slot="field-label" style="font-size:12px; font-weight:500; color:var(--foreground); flex-shrink:0;">Rival HP limit</label>
          <input type="number" id="ct-race-maxhp" min="0" value="0" placeholder="any"
            style="width:64px; box-sizing:border-box; padding:8px; background:var(--background); border:1px solid var(--input); border-radius:var(--radius-md); color:var(--foreground); font-size:12px;">
          <span style="font-size:12px; color:var(--muted-foreground);">0 = no limit</span>
        </div>
        <div style="display:flex; align-items:center; gap:8px; margin-bottom:8px; min-width:0;">
          <label for="ct-race-repeat" data-slot="field-label" style="font-size:12px; font-weight:500; color:var(--foreground); flex-shrink:0;">Repeat races:</label>
          <input type="number" id="ct-race-repeat" min="1" max="999" step="1" value="1"
            style="width:64px; box-sizing:border-box; padding:8px; background:var(--background); border:1px solid var(--input); border-radius:var(--radius-md); color:var(--foreground); font-size:12px;">
          <span style="font-size:12px; color:var(--muted-foreground);">1 = once</span>
        </div>
        <div style="display:flex; gap:8px; margin-bottom:8px;">
          <button id="ct-race-btn" style="flex:1; padding:8px 12px; background:var(--primary); border:none; border-radius:var(--radius-md); color:var(--primary-foreground); cursor:pointer; font-size:12px; font-weight:500;">${ICO.playL}Find Race</button>
        </div>
        <div style="display:flex; gap:8px; margin-bottom:8px;">
          <button id="ct-launch-btn" style="flex:1; padding:8px 12px; background:var(--primary); border:none; border-radius:var(--radius-md); color:var(--primary-foreground); cursor:pointer; font-size:12px; font-weight:500;">${ICO.playL}Race</button>
        </div>
        <div id="ct-race-status" style="padding:8px; background:var(--background); border-radius:var(--radius-md); font-size:12px; color:var(--foreground); white-space:pre-line; margin-bottom:8px;"></div>
        <div style="position:relative; margin-top:8px;">
          <pre id="ct-log" data-slot="scroll-area" style="margin:0; padding:12px; background:var(--background);
             border-radius:var(--radius-md); font-size:12px; line-height:1.6; color:var(--foreground); max-height:176px; overflow:auto;
             white-space:pre-wrap; overflow-wrap:anywhere; text-align:left; font-family:inherit;"></pre>
          <button id="ct-emergency-all" title="Emergency stop — stop job automation and race autoplay now" style="position:absolute; right:6px; bottom:6px; padding:4px 8px; background:var(--destructive); border:none; border-radius:var(--radius-md); color:#fff; cursor:pointer; line-height:1;">${ICO.squareF}</button>
        </div>
      </div>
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
        "#ct-auto-hide, #ct-auto-close, #ct-jobinfo-toggle, #ct-bays-toggle { border-radius: var(--radius-md); }\n" +
        "#ct-auto-hide:hover, #ct-auto-close:hover, #ct-bays-reload:hover, #ct-race-scan:hover, #ct-jobinfo-toggle:hover, #ct-bays-toggle:hover { background: var(--accent) !important; color: var(--accent-foreground) !important; }\n" +
        "#ct-auto-overlay select { appearance: none; -webkit-appearance: none; padding-right: 30px !important; background-image: url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%23a1a1aa' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><path d='m6 9 6 6 6-6'/></svg>\") !important; background-repeat: no-repeat !important; background-position: right 8px center !important; background-size: 14px !important; }\n" +
        "#ct-jobinfo, #ct-bays, #ct-race-status, #ct-log { border: 1px solid var(--border); }\n" +
        "#ct-race-status:empty { display: none; }\n" +
        "#ct-log { scrollbar-width: thin; scrollbar-color: var(--secondary) transparent; }\n" +
        "#ct-log::-webkit-scrollbar { width: 8px; height: 8px; }\n" +
        "#ct-log::-webkit-scrollbar-thumb { background: var(--secondary); border-radius: var(--radius-md); }\n" +
        "#ct-auto-overlay .ct-ico { width: 14px; height: 14px; flex-shrink: 0; vertical-align: -2px; }\n" +
        "#ct-auto-overlay button .ct-ico { width: 16px; height: 16px; }\n" +
        "#ct-auto-overlay button .ct-ico { vertical-align: middle; }\n" +
        "#ct-bays .ct-bay { display: flex; align-items: center; gap: 8px; }\n" +
        "#ct-log .ct-log-line { display: flex; align-items: baseline; gap: 8px; text-align: left; }\n" +
        "#ct-log .ct-log-time { color: var(--muted-foreground); flex-shrink: 0; }\n" +
        "#ct-auto-overlay ::selection { background: var(--primary); color: var(--primary-foreground); }";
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
    try {
      const saved = JSON.parse(localStorage.getItem('ctAutoOverlayV2') || '{}');
      if (saved.x != null && saved.y != null) {
        host.style.left = saved.x + 'px';
        host.style.top = saved.y + 'px';
        host.style.right = 'auto';
      }
      savedCollapsed = !!saved.collapsed;
    } catch (e) {}

    const bar = host.querySelector('#ct-auto-bar');
    const panel = host.querySelector('#ct-auto-panel');
    const statusEl = host.querySelector('#ct-auto-status');
    const logEl = host.querySelector('#ct-log');

    // Drag to relocate (header bar only)
    let dragging = false, dx = 0, dy = 0;
    bar.addEventListener('mousedown', function (e) {
      if (e.target.closest('button')) return;
      dragging = true;
      dx = e.clientX - host.offsetLeft;
      dy = e.clientY - host.offsetTop;
      bar.style.cursor = 'grabbing';
      e.preventDefault();
    });
    document.addEventListener('mousemove', function (e) {
      if (!dragging) return;
      host.style.left = (e.clientX - dx) + 'px';
      host.style.top = (e.clientY - dy) + 'px';
      host.style.right = 'auto';
    });
    document.addEventListener('mouseup', function () {
      if (dragging) {
        dragging = false;
        bar.style.cursor = 'move';
        // Save position
        try { localStorage.setItem('ctAutoOverlayV2', JSON.stringify({ x: host.offsetLeft, y: host.offsetTop, collapsed: panelHidden })); } catch (e) {}
      }
    });

    // Hide / show panel
    const hideBtn = host.querySelector('#ct-auto-hide');
    let panelHidden = false; // starts expanded
    if (savedCollapsed) {
      panelHidden = true;
      panel.style.display = 'none';
      hideBtn.innerHTML = ICO.plus;
    }
    hideBtn.addEventListener('click', function () {
      panelHidden = !panelHidden;
      panel.style.display = panelHidden ? 'none' : 'block';
      hideBtn.innerHTML = panelHidden ? ICO.plus : ICO.minus;
      try { localStorage.setItem('ctAutoOverlayV2', JSON.stringify({ x: host.offsetLeft, y: host.offsetTop, collapsed: panelHidden })); } catch (e) {}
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
          sendResponse({ ok: true, shown: showing });
        }
      });
    } catch (e) {}

    // --- Panel button handlers ---
    function log(msg) {
      // One aligned row per entry: fixed-width 24h timestamp column (muted),
      // message column left-aligned; wrapped lines stay under the message.
      const d = new Date();
      const p2 = function (n) { return String(n).padStart(2, '0'); };
      const line = document.createElement('div');
      line.className = 'ct-log-line';
      const tm = document.createElement('span');
      tm.className = 'ct-log-time';
      tm.textContent = '[' + p2(d.getHours()) + ':' + p2(d.getMinutes()) + ':' + p2(d.getSeconds()) + ']';
      const tx = document.createElement('span');
      tx.textContent = msg;
      line.appendChild(tm);
      line.appendChild(tx);
      logEl.insertBefore(line, logEl.firstChild);
      while (logEl.children.length && logEl.textContent.length > 2000) logEl.removeChild(logEl.lastChild);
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
    function updateJobInfo() {
      const el = host.querySelector('#ct-jobinfo');
      const j = ctJobById(host.querySelector('#ct-job').value);
      if (!j || !el) return;
      const net = ctNet(j), perMin = ctPerMin(j);
      el.textContent =
        j[1] + (ctIsLocked(j) ? '  Locked' : '  Available') + '\n' +
        'Payout $' + j[3].toLocaleString() + ' • Cost $' + j[4].toLocaleString() + ' • Net $' + net.toLocaleString() + '\n' +
        'Time ' + ctFmtTime(j[2]) + ' • XP ' + j[5] + ' (' + ctXpPerMin(j).toFixed(2) + '/min)\n' +
        '$' + perMin.toFixed(2) + '/min • $' + Math.round(perMin * 60).toLocaleString() + '/hour\n' +
        'Unlocks at player Lv ' + j[6] + ' (you: Lv ' + ctPlayerLevel + ')';
    }
    function populateJobs(keepId) {
      const sel = host.querySelector('#ct-job');
      const mode = host.querySelector('#ct-sort').value;
      const prev = keepId || sel.value;
      sel.innerHTML = '';
      sortedJobs(mode).forEach(function (j) {
        const opt = document.createElement('option');
        opt.value = String(j[0]);
        opt.textContent = j[1] + (mode === 'xp' ? ' — ' + ctXpPerMin(j).toFixed(2) + ' XP/min' : ' — $' + ctPerMin(j).toFixed(2) + '/min') + (ctIsLocked(j) ? ' · Lv' + j[6] : '');
        sel.appendChild(opt);
      });
      if (prev && ctJobById(prev)) sel.value = String(prev);
      updateJobInfo();
    }
    function saveJobPrefs() {
      try { localStorage.setItem('ctAutoJobPrefs', JSON.stringify({ jobId: host.querySelector('#ct-job').value, sort: host.querySelector('#ct-sort').value })); } catch (e) {}
    }
    host.querySelector('#ct-job').addEventListener('change', function () { updateJobInfo(); saveJobPrefs(); });
    host.querySelector('#ct-sort').addEventListener('change', function () { populateJobs(); saveJobPrefs(); log('Jobs sorted by: ' + host.querySelector('#ct-sort').selectedOptions[0].textContent); });
    // Restore saved job/sort (default: Fuzzy Dice — best pay/min unlocked)
    let initialJobId = '2';
    try {
      const prefs = JSON.parse(localStorage.getItem('ctAutoJobPrefs') || '{}');
      if (prefs.sort) host.querySelector('#ct-sort').value = prefs.sort;
      if (prefs.jobId && ctJobById(prefs.jobId)) initialJobId = String(prefs.jobId);
    } catch (e) {}
    populateJobs(initialJobId);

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
      raceBtn.style.background = 'var(--primary)'; raceBtn.style.color = 'var(--primary-foreground)';
      if (statusText) raceStatusEl.textContent = statusText;
    }
    function startRaceOnce() {
      const cfg = raceCfg();
      raceOn = true;
      raceBtn.innerHTML = ICO.squareL + 'Stop find race';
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
      launchBtn.style.background = 'var(--primary)'; launchBtn.style.color = 'var(--primary-foreground)';
      if (statusText) raceStatusEl.textContent = statusText;
    }
    function startLaunchOnce() {
      const cfg = raceCfg();
      cfg.launchShiftOnly = true; // engine skips car finding/picking + results exit
      launchOn = true;
      launchBtn.innerHTML = ICO.squareL + 'Stop race';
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
      runBtn.innerHTML = running ? ICO.squareL + 'Stop' : ICO.playL + 'Start';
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
      const job = host.querySelector('#ct-job').value;
      const workers = parseInt(host.querySelector('#ct-workers').value, 10) || 0;
      saveWorkers();
      const selJob = ctJobById(job);
      log('Starting: ' + (selJob ? selJob[1] + ' (id ' + job + ')' : job) + ' (workers=' + workers + ')');
      try {
        const iv = ctIntervalMs();
        await chrome.runtime.sendMessage({ type: 'run', job: job, workerCount: workers, intervalMs: iv.min, maxIntervalMs: iv.max });
        setRunBtn(true);
        log('Start message sent');
        refreshStatus(); // auto-scan work bays right away (engine ticks immediately at start)
        setTimeout(refreshStatus, 800);
      } catch (e) { log('Start error: ' + e); }
    });

    // Single small emergency stop (bottom-right of the terminal box): kills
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
    wireCollapsible('#ct-jobinfo-toggle', host.querySelector('#ct-jobinfo'), 'ctJobInfoCollapsed', 'job info');
    wireCollapsible('#ct-bays-toggle', host.querySelector('#ct-bays'), 'ctBaysCollapsed', 'work bays');
    function refreshStatus() {
      try {
        chrome.runtime.sendMessage({ type: 'status' }, function (res) {
          if (chrome.runtime.lastError || !res || !res.ok || !res.status) {
            setRunBtn(false);
            statusEl.textContent = 'No engine in this tab';
            const baysEl0 = host.querySelector('#ct-bays');
            if (baysEl0) baysEl0.textContent = 'No engine in this tab —\nreload the extension + game tab.';
            return;
          }
          const s = res.status;
          statusEl.textContent = s.running ? 'Running' : 'Stopped';
          setRunBtn(s.running);
          // Live player level (from engine menu scan) -> refresh lock markers/info
          if (s.playerLevel && s.playerLevel !== ctPlayerLevel) {
            ctPlayerLevel = s.playerLevel;
            populateJobs();
          }
          // Work bay status section
          const baysEl = host.querySelector('#ct-bays');
          if (baysEl) {
            if (s.baysDetailed && s.baysDetailed.length) {
              const bayIcons = { 0: ICO.square, 1: ICO.wrench, 2: ICO.lock, 3: ICO.circleCheck, 4: ICO.circleX };
              baysEl.innerHTML = s.baysDetailed.map(function (b) {
                return '<div class="ct-bay"><span style="color:var(--muted-foreground);display:inline-flex">' + (bayIcons[b.state] || ICO.circleHelp) + '</span><span>Bay ' + b.bay + ': ' + ctEsc(b.label) + '</span></div>';
              }).join('');
            } else if (s.bays && s.bays.length) {
              baysEl.textContent = s.bays.map(function (st, i) { return 'Bay ' + (i + 1) + ': state ' + st; }).join('\n');
            }
          }
          if (s.action && s.action !== (statusEl.dataset.lastAction || '')) {
            log(s.action);
            statusEl.dataset.lastAction = s.action;
          }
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
