# Per-Bay Jobs and Jobs/Race Tabs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let each work bay run its own job (with a default fallback) and split the overlay into Jobs and Race tabs.

**Architecture:** The MAIN-world engine keeps a validated per-bay job map and a pending-bay key while opening/using the Service Menu. Background forwards maps on Start and on live changes. The content-script overlay adds tab panels and per-bay selects in the existing status list, persisting both to `localStorage`.

**Tech Stack:** Vanilla JS Chrome MV3 content script + MAIN-world page engine, plain Node assertion scripts for tests, existing shadcn-style dark overlay.

**Spec:** `docs/superpowers/specs/2026-12-27-per-bay-jobs-and-tabs-design.md`

## Global Constraints
- Version must be `3.13.0` in `manifest.json`, `engine.js` (`window.__ctEngineVer`), and `background.js` `ensureEngine`.
- Preserve the existing uncommitted interval/random timing work in `background.js`, `content.js`, `engine.js`; do not revert it.
- Do not change race driving/autoplay logic; only move existing race controls into the Race tab panel.
- Keep existing overlay CSS variables/style and shared log/emergency stop.
- Bay map keys: `h:<h>` when `b.h != null`, otherwise `n:<bay number>`. Only numeric IDs or `fuzzy`/`carwash` are valid values.
- Persist bay map in `localStorage` key `ctBayJobs`; active tab in `ctActiveTab`.

## Review Focus
- Bay override while a different job is already running: next job started in that bay uses the new job; running jobs are untouched.
- Status polling every 4 seconds must not rebuild/destroy bay dropdowns while the user is choosing; only bay icon/label text should update if bays are unchanged.
- Failed/empty bay scan after a successful scan must keep previously displayed rows and saved per-bay choices.
- Locked per-bay job must report locked (with job title/level) instead of clicking Start.
- Manually opened Service Menu (no pending bay) must use the default job; pending bay cleared if bay leaves empty state.

---
### Task 1: Engine per-bay job routing

**Files:**
- Modify: `engine.js` (`__ctAutoStop`/`__ctAutoRun` state reset, add `__ctSetBayJobs`, `__ctAutoTick` target selection and pending bay tracking)
- Create: `tests/engine-bay-jobs.test.js`

**Interfaces:**
- Produces `window.__ctSetBayJobs(map)` — accepts an object keyed by bay key, stores only values matching `/^(?:\d+|fuzzy|carwash)$/` in `window.__ctBayJobs`.
- Produces `window.__ctBayJobs` (object) and `window.__ctPendingBay` (string|null).
- Consumes existing `window.__ctAutoTick(job, workerCount, scanOnly)`.

- [ ] **Step 1: Write failing engine tests** in `tests/engine-bay-jobs.test.js` using plain Node `assert`. Mock `window`, `document`, `CustomEvent`, `MouseEvent`, define `WorkBayFloorObj`, `WorkBayTaskSprite`, `TextField`, `UIServiceMenuHead`, load `../engine.js`, and assert:
  - `__ctSetBayJobs({ 'h:1':'4', 'h:2':'bogus', 'n:3':'2' })` filters out `h:2`.
  - With bay `h=1` empty, `__ctAutoTick('2', 0)` opens that bay and sets `__ctPendingBay === 'h:1'`.
  - With a visible Service Menu and cards for Fuzzy Dice (id 2, Start x=10) and Car Wash (id 4, Start x=145), the next tick with map `{'h:1':'4'}` selects Car Wash (`status.action` includes `Car Wash`, `status.click.x` is Car Wash's client x).
  - With an empty map, the same sequence selects the default job Fuzzy Dice.
  - After the pending bay becomes state 1 and no empty bay remains, `__ctPendingBay` is `null`.
- [ ] **Step 2: Run test to verify failure.** Run `node tests/engine-bay-jobs.test.js`; expect failure because `__ctSetBayJobs`/per-bay routing is missing.
- [ ] **Step 3: Implement engine changes.**
  - Add near the top of `engine.js`:
    ```js
    window.__ctBayJobs = window.__ctBayJobs || {};
    window.__ctSetBayJobs = function (map) { /* validate/filter into new out object and assign */ };
    window.__ctAutoStop = function () { /* existing cleanup; do NOT remove __ctSetBayJobs */ };
    ```
  - In `__ctAutoRun`, after clearing `__ctCollectSince`, set `window.__ctPendingBay = null;`.
  - In `__ctAutoTick`, after scanning has built sorted `bays` and after the `scanOnly` early return, add helpers:
    - `bayKeyOf(b)` returns `'h:' + b.h` if `b.h != null`, else `'n:' + (bays.indexOf(b) + 1)`.
    - Validate pending key: find pending bay; clear `window.__ctPendingBay` if missing or `state !== 0`. Use `activeKey = menuOpen ? pendingKey : null`.
  - Resolve `activeJob = (activeKey && (window.__ctBayJobs || {})[activeKey]) || job`; compute `targetId` and `card` from `activeJob` instead of `job`. Use `activeJob` in the fallback Start selection and locked-job checks. Keep `job` as default.
  - In step 5 when clicking an empty bay, set `window.__ctPendingBay = bayKeyOf(emptyBay)` before `clickObj(emptyBay.obj)`.
  - Keep pending bay during Start click; clear only when bay is no longer empty/missing as above.
- [ ] **Step 4: Run test to verify pass.** `node tests/engine-bay-jobs.test.js` exits 0 with all assertions passing. Also `node --check engine.js`.
- [ ] **Step 5: Commit (if user asked for commits).** `git add engine.js tests/engine-bay-jobs.test.js && git commit -m "Add per-bay job routing in engine"` — otherwise leave uncommitted.

---
### Task 2: Background forwarding for bay jobs

**Files:**
- Modify: `background.js` (`run` injection call and new `bayJobs` message branch)
- Test: `tests/wiring.test.js` (create in this task; expand in later tasks)

**Interfaces:**
- Consumes `window.__ctSetBayJobs(map)` from Task 1.
- Produces message `{ type: 'bayJobs', bayJobs: map }` → sender game tab executes `window.__ctSetBayJobs(map)` and responds `{ ok: true }`.
- `run` passes `msg.bayJobs || {}` as 5th arg and calls `window.__ctSetBayJobs(bayJobs || {})` before `window.__ctAutoRun(j, w, ms, maxMs)`.

- [ ] **Step 1: Write failing wiring test** asserting `background.js` contains a `msg.type === 'bayJobs'` branch, invokes `__ctSetBayJobs`, and `run` forwarding passes `msg.bayJobs`.
- [ ] **Step 2: Run test to verify it fails.** `node tests/wiring.test.js` (fails on missing branch).
- [ ] **Step 3: Implement background changes.**
  - Change `run` executeScript `func` to `function (j, w, ms, maxMs, bayJobs) { if (window.__ctSetBayJobs) window.__ctSetBayJobs(bayJobs || {}); return window.__ctAutoRun(j, w, ms, maxMs); }` and append `msg.bayJobs || {}` to `args`.
  - Add `else if (msg.type === 'bayJobs' && senderTabId)` branch executing in `senderTabId`, MAIN world, `func: function (map) { if (window.__ctSetBayJobs) window.__ctSetBayJobs(map); }, args: [msg.bayJobs || {}]`, then `sendResponse({ ok: true })`.
- [ ] **Step 4: Run tests + syntax.** `node tests/wiring.test.js && node --check background.js`.
- [ ] **Step 5: Commit (if requested).**

---
### Task 3: Overlay tab split (Jobs / Race)

**Files:**
- Modify: `content.js` (panel markup inside `host.innerHTML`, tab wiring after panel/log declarations)
- Test: `tests/content-wiring.test.js` (create in this task; expand in next task)

**Interfaces:**
- Produces DOM ids: `#ct-tab-jobs`, `#ct-tab-race`, `#ct-panel-jobs`, `#ct-panel-race` with `role="tab"`/`role="tabpanel"`, `aria-selected`, `aria-controls`.
- Persists active tab to `localStorage` key `ctActiveTab` (`'jobs'` default).
- Existing element ids (`ct-sort`, `ct-job`, `ct-jobinfo`, `ct-bays`, `ct-bays-reload`, `ct-bays-toggle`, `ct-workers`, `ct-job-interval-min`, `ct-job-interval-max`, `ct-auto-status`, `ct-startstop`, `ct-race-car`, `ct-race-scan`, `ct-race-maxhp`, `ct-race-repeat`, `ct-race-btn`, `ct-launch-btn`, `ct-race-status`, `ct-log`, `ct-emergency-all`) must remain and keep working.

- [ ] **Step 1: Write failing static test** `tests/content-wiring.test.js` reading `content.js` and asserting the two tab buttons, two tab panels, `ctActiveTab`, and that race controls (`ct-race-car`, `ct-race-btn`, `ct-launch-btn`) appear inside the Race panel block while job controls appear inside Jobs panel.
- [ ] **Step 2: Run test to verify it fails.** `node tests/content-wiring.test.js`.
- [ ] **Step 3: Implement markup split.**
  - Insert a tablist row at top of `#ct-auto-panel` before sort selector:
    - Jobs button: `id="ct-tab-jobs" type="button" role="tab" aria-controls="ct-panel-jobs" aria-selected="true"`.
    - Race button: `id="ct-tab-race" type="button" role="tab" aria-controls="ct-panel-race" aria-selected="false"`.
    - Style active tab with `background:var(--secondary); color:var(--secondary-foreground);`; inactive with transparent background + `color:var(--muted-foreground)`; flex:1, padding 6px 8px, border:none, border-radius var(--radius-sm), font-size 12px, font-weight 500.
  - Wrap sort/job info/bays/workers/interval/status/Start in `<div id="ct-panel-jobs" role="tabpanel" aria-labelledby="ct-tab-jobs">…</div>`.
  - Wrap race controls (car row through race status, removing standalone `<h3>Race</h3>`) in `<div id="ct-panel-race" role="tabpanel" aria-labelledby="ct-tab-race" style="display:none;">…</div>`.
  - Keep `<hr>` + log + emergency stop outside both panels.
  - After `host.querySelector` declarations / log setup, define `setActiveTab(name, persist)`: toggles panel `style.display` (`''` vs `'none'`), `aria-selected`, and button colors; when persist, writes `ctActiveTab`. Click listeners call `setActiveTab('jobs', true)` / `setActiveTab('race', true)`. Restore saved tab on load in try/catch defaulting to `jobs`; do not auto-switch tabs when Start/Race is clicked or when status changes.
- [ ] **Step 4: Run test + syntax.** `node tests/content-wiring.test.js && node --check content.js`.
- [ ] **Step 5: Commit (if requested).**

---
### Task 4: Per-bay job dropdowns in Work bays

**Files:**
- Modify: `content.js` (bay map state, rendering in `refreshStatus`, bay change handler, Start payload)
- Modify: `tests/content-wiring.test.js`

**Interfaces:**
- Consumes job list helpers `sortedJobs(mode)`, `ctJobById(id)`, `ctIsLocked(j)`, `ctPlayerLevel`.
- Produces `ctBayJobs` object loaded/saved at `localStorage.ctBayJobs`, helper `ctBayKey(b)` returning `'h:' + b.h` if `b.h != null` else `'n:' + b.bay`, and `ctBayJobsPayload()` returning only valid IDs.
- Start sends `{ type:'run', job, workerCount, intervalMs: iv.min, maxIntervalMs: iv.max, bayJobs: ctBayJobsPayload() }` (preserve existing min/max interval fields).
- Change handler sends `{ type:'bayJobs', bayJobs: ctBayJobsPayload() }` and logs the change.

- [ ] **Step 1: Expand failing static test** asserting `content.js` contains `ctBayJobs`, `ct-bay-job`, `ctBayJobsPayload`, a `bayJobs: ctBayJobsPayload()` field in the `run` message, and `type: 'bayJobs'` live message.
- [ ] **Step 2: Run test to verify it fails.**
- [ ] **Step 3: Implement bay controls and payload.**
  - After job selector setup (after `populateJobs(initialJobId)`), add `let ctBayJobs = {};` loaded from `localStorage.getItem('ctBayJobs')`; keep only valid `ctJobById(v)` values. Add `ctBayKey(b)`, `ctBayJobsPayload()`, `saveBayJobs()`.
  - Keep a `lastBays` variable. Add `renderBays(list)`:
    - If `list` is empty/missing, return without changing existing `#ct-bays` content (preserve previous rows).
    - Build rows `<div class="ct-bay" data-bay-key="…"><span class="ct-bay-ico">…</span><span class="ct-bay-label">Bay N: Label</span><select class="ct-bay-job" data-bay-key="…" aria-label="Job for Bay N" title="Job for Bay N"><option value="">Default</option>…job options…</select></div>`.
    - Job options from `sortedJobs(host.querySelector('#ct-sort').value)` with title + locked marker ` · LvN`; select current `ctBayJobs[key] || ''`.
    - If `#ct-bays` already has `.ct-bay[data-bay-key]` rows with the same key order, update only `.ct-bay-ico` icon and `.ct-bay-label` text in place; do not touch selects. Otherwise rebuild `innerHTML`.
    - Use existing `bayIcons` mapping `{0: ICO.square, 1: ICO.wrench, 2: ICO.lock, 3: ICO.circleCheck, 4: ICO.circleX}` and escaped labels.
    - Add CSS in overlay style: `.ct-bay select` height 28px, padding-right 24px, font-size 11px, width 92px; `.ct-bay` align-items center, gap 6px; `.ct-bay-label` flex:1, min-width:0, overflow:hidden, text-overflow:ellipsis, white-space:nowrap. Keep icon color muted.
  - Add one delegated `change` listener on `#ct-bays` for `.ct-bay-job`: set/delete `ctBayJobs[key]`, save, send `bayJobs` message with try/catch log fallback, and log `Bay N job set to <job title|Default>`.
  - Update `refreshStatus`: on every status with `baysDetailed`, set `lastBays = s.baysDetailed` and call `renderBays(lastBays)`; if `s.baysDetailed` absent, leave existing bay UI unchanged except preserve current "no engine" message behavior when no engine reply. When player level changes and bay rows exist, re-run `renderBays(lastBays)` after `populateJobs()` to refresh lock labels (existing rows update labels/options; ensure selected values preserved).
  - On sort change, after `populateJobs()` also refresh bay option lists while preserving `ctBayJobs` selections (re-render rows or update options; selections remain).
  - Update Start message to include `bayJobs: ctBayJobsPayload()`.
- [ ] **Step 4: Run tests + syntax.** `node tests/content-wiring.test.js && node --check content.js`.
- [ ] **Step 5: Commit (if requested).**

---
### Task 5: Version sync and regression verification

**Files:**
- Modify: `manifest.json`, `engine.js`, `background.js`
- Modify: `tests/wiring.test.js`

**Interfaces:**
- All three version declarations equal `3.13.0`.

- [ ] **Step 1: Add failing version test** reading `manifest.json` `version`, engine regex for `window.__ctEngineVer = '…'`, background regex for `window.__ctEngineVer === '…'`, asserting all match `3.13.0`.
- [ ] **Step 2: Update versions** in `manifest.json` (`"version": "3.13.0"`), `engine.js` (`window.__ctEngineVer = '3.13.0';`), `background.js` (`window.__ctEngineVer === '3.13.0'`).
- [ ] **Step 3: Run all automated tests.**
  - `node tests/engine-bay-jobs.test.js`
  - `node tests/wiring.test.js`
  - `node tests/content-wiring.test.js`
  - `node --check content.js`
  - `node --check engine.js`
  - `node --check background.js`
  - `node -e "JSON.parse(require('fs').readFileSync('manifest.json','utf8')); console.log('manifest ok')"`
  - `git diff --check`
- [ ] **Step 4: Verify prior behavior still works with a Node smoke check** covering intervals/session/stop/car-scan fallback (`window.__ctAutoRun`, `__ctSetJobInterval`, `__ctAutoStop`, `__ctScanCars`) plus existing race syntax; leave no game-code changes outside plan.
- [ ] **Step 5: Commit (if requested).** Otherwise report local update and that live game validation is still required.
