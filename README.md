# Car Town Auto

**Version 3.7.26** · Microsoft Edge / Google Chrome extension

Car Town Auto is an unofficial browser extension for Car Town. It adds an in-page overlay for managing service jobs and racing from the game page.

## Features

### Service jobs

- Collects completed jobs from work bays.
- Starts selected jobs on empty work bays.
- Supports all 44 service jobs.
- Sort jobs by:
  - Best pay per minute
  - Best XP per minute
  - Fastest completion
  - Biggest payout
  - Unlock level
  - Name (A–Z)
- Shows payout, cost, net earnings, duration, XP, and unlock level.
- Displays the status of all five work bays.
- Includes an available-workers setting, which is remembered across page reloads.

### Racing

- Starts practice and street races from the overlay.
- Automatically times the launch and gear shifts.
- Lets you choose a specific car by year, name, and HP, or automatically use your strongest car.
- Includes an optional **Rival HP limit**.
- Supports repeated races with a saved repeat count.
- Stops racing when the car runs out of fuel.
- Includes an emergency stop for job automation and racing.

### Interface

- The overlay appears only on the Car Town page.
- The overlay can be moved and hidden.
- The toolbar icon toggles the overlay.
- Hovering over the toolbar icon shows the coins and XP earned by automated jobs during the current session.
- A built-in log displays recent activity and race results.
- The interface uses a dark-neutral design, the Geist font, and Lucide icons.

## Project information

| Item | Details |
| --- | --- |
| Extension name | Car Town Auto |
| Current version | 3.7.26 |
| Description | Car Town Service menu |
| Extension format | Chromium Manifest V3 |
| Supported browsers | Microsoft Edge and Google Chrome |
| Main background file | `background.js` |
| Main overlay file | `content.js` |
| Main game-page engine | `engine.js` |
| Design notes | `DESIGN.md` |
| Product notes | `PRODUCT.md` |

## Disclaimer

Car Town Auto is an unofficial, user-created extension and is not affiliated with or endorsed by Car Town or its developers.
