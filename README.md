# Car Town Auto — Edge/Chrome extension (v2)

Collects finished jobs and starts **Car Wash** (default) or **Fuzzy Dice** on empty work bays.

## Install / update (Microsoft Edge)

1. Open `edge://extensions`
2. Turn on **Developer mode** (left sidebar)
3. **Load unpacked** → select `C:\Users\Administrator\cartown-auto-extension`
   (for an update, click the extension's **Reload** button there)
4. **Reload the Car Town game tab** (required after installing/updating — the content script must inject)
5. Click the extension icon → choose job → **Start**

## How it works (verified live in-game)

Each tick (every 8 s, driven by `content.js`):

1. Reads work bays: `0` empty, `1` Car Wash running, `2` other long job, `3` ready to collect (coin icon), `4` expired job (left uncollected too long — click collects it and the bay becomes empty)
2. Ready (`3`) or expired (`4`) bay → collects it (game-object click — verified) after a one-tick stability delay, so a too-early click doesn't open the Service Menu instead. If the open menu shows a positive "Done in:" countdown and no bay is empty, that job is still running, so the engine waits instead of clicking Start early (countdown labels floating over bays don't block selection).
3. Empty bay → clicks it to open the Service Menu (game-object click — verified)
4. Service Menu open → clicks Start with **trusted CDP input** (`chrome.debugger`),
   at coordinates computed from the button's stage position
   (Car Wash Start stage (292,458) → client ~(1035,900) at 2344×1301)
5. "Max Workers Hired" popup → trusted click on its X, then waits for a free worker

**Overlay job dropdown (v3.1.0):** the in-page panel now has a job dropdown with all 44 jobs,
a **Sort by** selector (best pay/min default, best XP/min, fastest, biggest payout, unlock level, A–Z),
a payout info box (payout / cost / net / time / XP + XP/min / $ per min & hour / unlock level),
and a live **Work bays** status section (bay status + job name only).
The title tab shows only the name text; the running status and the single ▶ Start / ■ Stop toggle button are in the panel. A small red ■ next to Start emergency-stops job automation only, and one next to Race emergency-stops race autoplay only (picker closed). The overlay chrome had an unslop polish pass (4px spacing grid, uniform 6px control radii, 11px minimum text, tabular figures, no emoji decorations); layout, sections and behavior are unchanged. v3.7.0 restyles the overlay + popup with shadcn/ui (ui.shadcn.com) dark/light-neutral tokens and component variants — Card shell, primary/destructive/secondary Buttons, ring-focus Selects/Inputs, Badge status, Separator, themed ScrollArea log (see DESIGN.md) — translated to vanilla CSS; type limited to the bundled 400/700 weights at 12/13px; layout, sections, font and behavior are unchanged. v3.7.4 unslop pass: popup + overlay use only the true 400/700 faces (no synthesized 500/600, set explicitly on all controls), 4px spacing grid with uniform control heights/padding, Lucide plus/minus for the hide toggle, plain status words instead of glyph markers, bay label `Expired` (no exclamation). v3.7.5: Start/Stop/Race/emergency icons are filled solid shapes; the log terminal uses foreground text, 1.6 line-height, 12px padding and anywhere-wrapping so entries are easy to scan. v3.7.6 applies the shadcn skill's rules in vanilla form (manual project, no `components.json`): correct dark destructive token, token-derived radii/card-spacing, `data-icon` button icons at 16px, `htmlFor` field labels, semantic separator/headings and `data-slot` composition. v3.7.7: running-status bubble removed (plain text line), Expired bay icon is circle-x, all bay icons share one muted color, log terminal uses aligned timestamp/message columns. v3.7.8: overlay + popup switch to the bundled Geist variable font (shadcn's default) with its weight pattern — 400 body/inputs/log, 500 medium labels/buttons, 600 semibold headings; Stop/emergency buttons use the deeper, more saturated destructive red `oklch(0.577 0.245 27.325)`. v3.7.9: the job status line shows only `Running`/`Stopped` (no job name, counts or age after it), and a running bay's label is now `Working`. v3.7.10 shadcn alignment pass: explicit `text-align: left` on overlay/popup (no inherit from the game page), buttons flex-centered with `gap-2` icon spacing (no vertical-align/margin hacks), labels/headings `leading-none`, all selects/inputs/buttons uniform 36px (`h-9`) height, log rows baseline-aligned. v3.7.11: the old extension popup tab is removed — the in-page overlay is the only UI now. Clicking the toolbar icon toggles the overlay (the panel × button hides it the same way, and the icon brings it back; in a tab opened before install/update the icon injects the overlay). v3.7.12: the toolbar icon is icon-only with no badge text — hovering it shows just the coins and XP added by collected auto jobs since Start (no Running/Stopped status text) (XP tallied from each collected job's task; if a build doesn't expose it, money falls back to the net coin-balance change since Start). Clicking the icon toggles the overlay. v3.7.16: car icon set (16/32/48/128px) for the toolbar and extensions page — v3.7.18 replaces the flat side-profile car with an isometric red sports car (top/front/side faces, glass cabin, elliptical side wheels) on the same dark rounded square; v3.7.19 simplifies the extension name to just "Car Town Auto" and the icon to white "CTA" block letters on the dark rounded square (same 16/32/48/128px set); v3.7.20 sets the extension description to "Car Town Service menu". v3.7.21 adds a **Repeat races** number box to Race autoplay (default 1 = once, remembered across reloads): after each finished race the overlay re-arms automatically (1.5s pause, status shows `Race x/N`) until the count is reached; Stop race or the race emergency stop cancels any pending repeat. Changing the number only applies to the next Race press. v3.7.22: the two side emergency buttons are removed — one small red emergency stop at the terminal's bottom-right now stops both job automation and race autoplay (and cancels pending repeats); the race status box no longer shows phase/Last/Score/Launch (Running/Stopped, Needle and Gear only). v3.7.23: the race section heading is just “Race” (autoplay removed) and the Race button now sits below the Repeat races setting, above the race status box. v3.7.24 fixes the race-finish flow: when gear 4 completes, the engine now clicks **OK** (or Next) to exit the results menu — retrying every 500ms until the button disappears (town results get up to 15s to appear; practice panels without OK stop after 3s) — and the race starter also clicks OK first if a re-armed repeat race finds a leftover results dialog. Previously it stopped tracking after 250ms without clicking OK, leaving the results menu open. v3.7.25 slows the results exit down and fixes repeat counting (overlay could count 5 done while the game only registered 3): OK is now clicked calmly (town: first click ~1.8s after gear 4 so the tally settles, then every ~1.8s until the button is gone, confirmed gone before stopping; practice: ~1s/~1.2s), the engine only reports `finished` after OK was clicked and the menu closed, and the overlay counts only `finished` races — manual stops, fuel cancels, timeouts and re-arm teardowns never increment the repeat counter (re-arm teardown no longer emits a stop status at all). The repeat re-arm pause is now 3s. v3.7.26 fixes auto-race not starting: the leftover-results OK step is moved after the car picker/dialog handling and capped at 3 tries per arm (fail-open to challenging a parked car), and OK/Next clicks now aim at the label centre (measured text size, scale-aware; button ancestor only when near the label) instead of blindly using the ancestor origin.
Selecting any job makes the engine navigate the Service Menu to that job's page and click
its Start button; locked jobs are marked `· Lv<n>` and skipped with a status message.

**Race autoplay (v3.2.1):** the overlay's Race section tracks the gauge needle
sprite (`_rotationX`) in-page and times the presses itself — no babysitting.
Launch: click when the 4th light comes on (its dimmer hides — the "Click!"
label flips on the same tick), up ~40ms later ("Bonus!~1533" calibrated).
The fixed-delay timer (+4091ms) and label flip are guarded backups that
only fire if the 4th light/green is actually on.
Shifts: the needle resets to ~0° at every gear start and sweeps up, so it
clicks each gear as the sweep crosses the target. The target is tracked
live per gear: every tick the green window is re-read from the gauge
graphics and the trigger recomputed from it (tip angle = 90° + needle
angle, screenshot-calibrated; usual window −29…−23 → trigger 241°, landing
~244° → "Perfect!" 1552/shift (sharp window: 241–247°)). If the green window moves mid-gear the target
follows immediately. There is no manual angle setting — the shift point is
tracked live from the game for every race/gear. (Guard: the gear-change tick
often shows the previous gear's needle angle; clicks are suppressed until
120ms into the gear with a live green reading, so gear 3 can't be wasted on
a stale reading.)
Fields are located by sprite position/structure — their instance names
change when the panel reopens. Perfect practice run ≈ 6,187 pts.
Press ▶ Race anywhere: if no gauge panel is open, the engine clicks a
parked car (CarFloorObj) at any Hot Spots place, confirms the Street
Challenge dialog via its "Race!" button, picks a car in the "Choose your
car!" popup, then tracks whichever panel appears (practice ShiftControl
or town TownRacingShiftControl).
**Car choice:** the popup scan reads your cars' HP (UserCar._hp, unique per
car) and fills the overlay Car dropdown, labeled "Year Name — HP" from
the game's Car catalog (e.g. "2007 Cadillac Escalade — 598 HP"; plain
"598 HP" until the name resolves). Pick a specific HP to always use
that car, or leave it on Auto to always use your strongest car. Cars on
later picker pages are reached by clicking the popup's page dots first.
After the first popup scan the engine auto-scans your UserCar records
every 5s while armed, so the dropdown tracks cars you add/remove without
needing another race.
**Rival HP limit:** the overlay **Rival HP limit** box limits the *opponent*,
not your car — the starter only challenges parked cars whose
`userCar._hp` is at or below the number (no such car here → it holds and
logs the weakest opponent instead of challenging a stronger one). The box
auto-resets to 0 (= any opponent) on every refresh.
**Out of fuel:** if fuel reaches 0 while race autoplay is armed, it
cancels itself — stops the loop, closes any open car-picker popup, and
resets the overlay button (refuel, then press ▶ Race again).

**Available workers option:** set the number of workers you want the automation to use
(default 2, `0` = unlimited). The engine counts jobs occupying workers (bay states `1` running, `3` ready, `4` expired — freed only by collecting)
and will not start a new job — or even open an empty bay's menu — once that limit is
reached, so it won't trip the in-game "Max Workers Hired" cap. Changing the number
while running applies on the next tick.

> v1 used in-page dispatch for the Start button too; that does **not** reliably
> trigger the menu button in-game, which is why v2 uses trusted input for menu buttons.

## Notes

- The debugger banner ("extension started debugging…") appears briefly on menu clicks — that's the trusted-input channel.
- **Stop** from the popup, toggle off, or close/reload the game tab.
- Car Wash: $10 cost, 5 min, pays $90 + 10 XP. Fuzzy Dice: free, 2 min, $50 + 5 XP.
- Keep the game tab open and visible; background-tab throttling may slow ticks.
- Coordinates scale with the canvas/window size by formula; they were calibrated at 2344×1301 maximized.
