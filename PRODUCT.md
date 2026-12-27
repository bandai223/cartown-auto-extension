# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

The primary user is an individual Car Town consumer playing the desktop web game in Chrome or Edge. They use Car Town Auto so routine service work and race actions can continue without repeated manual input while they are away or multitasking.

## Product Purpose

Car Town Auto is a browser extension that collects completed service jobs, starts a selected service job in an available work bay, and automates race sequences for the same consumer.

The product succeeds when it provides reliable hands-off idle progression: routine game actions occur without manual clicking, the automation adapts to the game's current state, and the consumer can start, configure, or stop each mode.

## Positioning

Car Town Auto combines service-job automation and race autoplay in one extension. Unlike fixed-coordinate or single-purpose automation scripts, its core race timing and target selection are derived from live game state and recalibrated as the game changes.

## Operating Context

- The product runs in a desktop Chrome or Edge browser alongside the Car Town web game at `cartown.fbgamesweb.com`.
- The consumer starts and stops the extension from its browser toolbar popup.
- A draggable in-page overlay provides detailed controls, live work-bay state, job economics, race telemetry, and a recent-action log while the game is visible.
- Service-job and race modes are independently controllable. The consumer can select a work job, concurrent-worker limit, race car, or opponent HP ceiling.
- The current implementation inspects the game's live object graph and canvas state rather than relying only on memorized coordinates.
- The game tab must remain open and visible; browser background-tab throttling can slow or disrupt automation.

## Capabilities and Constraints

### Service-work automation

- Collects finished or expired jobs from work bays.
- Opens an empty work bay and starts the consumer-selected service job.
- Supports the 44-job catalog, job sorting, payout/cost/net/time/XP estimates, unlock levels, and live bay status.
- Respects a consumer-selected concurrent-job limit and the game's worker cap. A limit of zero means unlimited within the game's cap.
- Does not start locked jobs and reports why it is waiting.

### Race automation

- Starts or arms race autoplay independently from service-work automation.
- Tracks the live race needle and green target window, recalibrating the trigger for each gear.
- Handles the launch sequence, gear presses, and race reset behavior.
- Can select a specific owned car or automatically use the strongest car, and can limit eligible opponents by HP.
- Cancels safely when fuel reaches zero and reports race state through the overlay.

### Durable technical constraints

- **Debugger input is opt-in:** job clicks are sent to the game canvas like race clicks, so the browser's debugging banner does not appear. The Backup clicks setting restores the debugger's trusted input if the game ignores canvas clicks.
- The extension is restricted to the Car Town game origin and requires permissions for scripting, active-tab access, local storage, and the browser debugger.
- Game internals may change between releases. The engine therefore favors structural and positional identification over volatile instance names.
- No additional accessibility standard or broader future task coverage has been established.

## Brand Commitments

- The product name is **Car Town Auto**.
- The current experience presents the product as a focused utility for Car Town rather than as a general-purpose browser assistant.

## Evidence on Hand

- `README.md` documents installation, live-verified behavior, calibration details, operating requirements, and known constraints.
- `manifest.json` defines the supported browser permissions, game origin, and current extension identity.
- `content.js`, `engine.js`, `background.js`, and `popup.js` provide the implemented service-work and race behaviors.
- `preview.html` is an offline UI fixture for reviewing the in-page overlay.
- `fonts/` contains the bundled Geist variable font (`Geist-Variable.woff2`) used by the current popup and overlay.
- The separate `C:\Users\Administrator\cartown-extract` tree contains extracted Car Town site files that can be consulted as a behavior and UI reference.
- No testimonials, case studies, user research, or formal reliability benchmark are on hand.

## Product Principles

1. **Trust live state.** Observe the game before acting, and recalibrate rather than rely on stale assumptions.
2. **Make idle progress reliable.** Routine work should continue without requiring the consumer to watch and click each action.
3. **Use faithful game input.** When the game requires trusted input, do not weaken the interaction with unreliable synthetic events.
4. **Keep control explicit.** Each mode, limit, and stop action should be understandable and adjustable by the consumer.
5. **Respect game constraints.** Worker caps, unlock levels, fuel, and other limits must shape behavior rather than be bypassed.
