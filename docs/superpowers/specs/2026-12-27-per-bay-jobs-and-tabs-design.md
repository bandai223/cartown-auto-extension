# Per-Bay Jobs and Jobs/Race Tabs — Design

## Intent
Let each work bay use its own job while keeping a default job for unconfigured bays, and split the overlay controls into separate **Jobs** and **Race** tabs so the panel stays compact and readable.

## Goals
- Keep the existing default job selector; any bay can override it with its own job.
- Use the per-bay job when automation opens that bay's Service Menu and starts a job.
- Changing a bay job while automation is running affects that bay's next job; jobs already running are not interrupted.
- Split the overlay menu into **Jobs** and **Race** tabs without changing race autoplay behavior.
- Preserve existing overlay styling, log, emergency stop, worker limit, and interval behavior.
- Bump extension/engine version to **3.13.0**.

## Non-Goals
- No change to race driving/autoplay logic.
- No changes to random interval behavior introduced in the working tree.
- No changes to worker-limit semantics or job payout data.
- No randomized anti-detection timing work.

## Approaches
1. **Default with per-bay overrides (chosen):** new bays or bays on "Default" follow the default job; bays with an explicit selection run that job. Easiest to use and preserves current behavior.
2. **Require a job for every bay:** forces setup before Start and makes adding/renaming bays brittle.
3. **Separate job-order queue per bay:** more complex than needed and duplicates the game's own bay selection.

## Behavior
### Jobs tab
- Tab bar: `Jobs` | `Race`.
- Jobs tab contains:
  - Sort jobs by selector.
  - Default job selector + job info.
  - Work bays list. Each bay row shows its icon, status label, and a job dropdown containing `Default` plus all known jobs (locked jobs marked with `· LvN`). Selecting a job stores an override for that bay; selecting `Default` removes the override.
  - Available workers.
  - Job interval minimum and maximum inputs.
  - Running/stopped status and Start/Stop button.
- Bay selections are keyed by the bay identifier (`h:<h>` when the engine reports `h`, else `n:<bay number>`) and saved in `localStorage` under `ctBayJobs`. Invalid/unknown job IDs are ignored.
- The default job selector remains the fallback. Changing the default changes the job used by bays left on `Default`.
- A per-bay change updates the page immediately via a `bayJobs` message and is also included when Start sends the `run` message.
- Status polling updates bay icons/status without resetting the user's open dropdown or selection.
- If status scanning fails or returns no bay list, the previous bay rows/dropdowns remain visible.

### Engine behavior
- The page engine stores a validated job map via `window.__ctSetBayJobs(map)`.
- When automation clicks an empty bay to open the Service Menu, it records that bay as pending.
- While the Service Menu is open for an empty pending bay, the engine picks the Start button for that bay's override job; if the bay has no override, it uses the default job.
- The pending bay is retained while waiting for the Start click and cleared once the bay is no longer empty or no longer exists.
- If the menu was opened manually (no pending bay), the default job is used.
- Locked-job and worker-limit checks use the active bay's selected job.
- Stop/Start resets pending-bay state; changing bay jobs does not interrupt a running job.

### Race tab
- Contains existing car selector, scan button, rival HP limit, repeat count, Find Race button, Race button, and race status. No behavior changes.
- Both tabs share the header, activity log, and emergency stop below the tab content.
- Switching tabs does not stop jobs or races.
- Last active tab is saved in `localStorage` under `ctActiveTab` (defaults to Jobs).

## Version
Bump `manifest.json` version, `engine.js` `window.__ctEngineVer`, and `background.js` `ensureEngine` expected version to `3.13.0`.

## Layout Sketch
```text
[ Jobs ] [ Race ]

Default job: [Car Wash ▼]
Work bays:
Bay 1  ● Empty    [Car Wash ▼]
Bay 2  ● Working  [Fuzzy Dice ▼]
Bay 3  ● Empty    [Default ▼]
Available workers: [3]
Job interval: [8] – [15] seconds
Stopped
[ Start ]

(log + emergency stop, shared)
```
