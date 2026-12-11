# Design — Car Town Auto

Visual system adapted from **shadcn/ui** (https://ui.shadcn.com — theming
docs; MIT-licensed). The extension is vanilla JS/CSS (no React/Tailwind
runtime), so shadcn's token + component patterns are translated 1:1 into
scoped CSS under `#ct-auto-overlay`. Behavior,
layout order, and controls are unchanged.

## Tokens (dark-neutral, overlay)

```
--background: oklch(0.145 0 0)    --foreground: oklch(0.985 0 0)
--card:      oklch(0.205 0 0)     --card-foreground: oklch(0.985 0 0)
--primary:   oklch(0.922 0 0)     --primary-foreground: oklch(0.205 0 0)
--secondary: oklch(0.269 0 0)     --secondary-foreground: oklch(0.985 0 0)
--muted:     oklch(0.269 0 0)     --muted-foreground: oklch(0.708 0 0)
--accent:    oklch(0.269 0 0)     --accent-foreground: oklch(0.985 0 0)
--destructive: oklch(0.577 0.245 27.325)  (light-theme value used for a deeper/more saturated red; dark default 0.704 0.191 22.216 reads coral)
--border: oklch(1 0 0 / 10%)      --input: oklch(1 0 0 / 15%)    --ring: oklch(0.556 0 0)
--radius: 10px; derived scale --radius-md: calc(var(--radius) * 0.8) = 8px controls,
--radius-xl: calc(var(--radius) * 1.4) = 14px shell; --card-spacing: 12px (Card size=sm)
```

There is no popup anymore (removed v3.7.11): the in-page overlay is the only
UI, and the toolbar icon toggles its visibility.

## Component mapping

| shadcn component | Here |
| --- | --- |
| Card (+header) | Overlay shell + title bar, `radius 12px`, soft `shadow-lg` |
| Button `default` | Start and Race (primary / primary-foreground, identical) |
| Button `destructive` | Stop toggle states; single small emergency stop (filled square) at the log terminal's bottom-right stops jobs + race |
| Action tooltip | Toolbar icon only (white "CTA" block letters on dark rounded square, `icons/icon16/32/48/128.png` set, no badge text, never hidden); hover title shows session coins/XP since Start (no Running/Stopped text). Clicking the icon toggles the overlay |
| Button `ghost` | minus/plus/x header buttons, rotate-cw bays reload (accent hover) |
| Select / Input | Native controls restyled: `--input` border, `--background` fill, chevron, ring focus (`0 0 0 3px ring/45%`) |
| status text (plain) | `Running`/`Stopped` only, above Start/Stop — no bubble/box, no job/count/age suffix |
| Separator | Divider between Jobs section and Race |
| ScrollArea | Log terminal: thin themed scrollbar, `--background` fill, `--foreground` text at 1.6 line-height / 12px padding for readability |
| Icons (Lucide) | Inline Lucide SVGs (`.ct-ico`): filled play/square on Start/Stop/Race/emergency buttons with `data-icon="inline-start"` at 16px (shadcn Button icon size); outline minus/plus/x/rotate-cw on header/reload; square/wrench/lock/circle-check/circle-x for bay states, all in `--muted-foreground` — no emoji. Markup carries shadcn `data-slot` names (card-header/content/title, field-label, separator, scroll-area) |
| Label / muted text | Foreground labels (500 medium); `--muted-foreground` hints/log |

States: buttons ease to `opacity .9` on hover (shadcn `hover:bg-primary/90`
equivalent) with a brightness press on active; all controls get the shadcn
ring on `:focus-visible` (derived via `color-mix` from `--ring`);
`color-scheme: dark` themes native widgets and scrollbars; tabular numerals
retained for coins/XP/workers. Labels are `FieldLabel`-style with `htmlFor`
associations. Alignment (v3.7.10): `text-align: left` set explicitly on the
overlay root and every descendant so the game page's typography can't leak
in; Buttons are flex-centered (`align-items/justify-content: center`,
`gap: 8px` = `gap-2`) with icons sized by the component rule (16px) instead
of `vertical-align`/margin offsets; Labels and headings use `leading-none`;
Select/Input/main Buttons share one 36px height (`h-9`); log rows are
baseline-aligned so the timestamp and message columns line up optically.
Note: `npx shadcn@latest info` reports this extension as a
manual (non-React) project with no `components.json`, so upstream components
can't be installed here — the skill's tokens/rules are applied in vanilla
form instead, which keeps the MV3 package dependency-free.

## Retained product choices

- Geist (bundled variable woff2, axis 100–900) — shadcn's default font family, replacing Ekkamai Vibe in v3.7.8.
- Race section heading is just “Race”; the Race button sits below Car/Rival HP limit/Repeat races. Race repeat count: overlay number box (persisted), re-arms after each finished race until the count is reached; Stop/emergency cancels pending repeats. On finish the engine waits for the tally to settle, then clicks OK/Next calmly until the button disappears and stays gone, reporting `finished` only then; the overlay counts only finished races toward the repeat total (manual/fuel/timeout stops never count), with a 3s pause before re-arming. The starter’s leftover-results OK exit runs after picker/dialog handling and is capped (fail-open), so an unrelated OK/Next label can never block challenging a car.
- Fixed 260px overlay, top-left default, draggable, section order unchanged.
- Lucide inline-SVG icons replace all emoji/glyphs; bay lines show status only (no job parenthetical).
- Type: 12px body / 13px headings; shadcn weight pattern on the Geist variable font — 400 body/inputs/log, 500 labels/buttons (medium), 600 headings (semibold) — true variable weights, no synthesis, no negative tracking on small text. Spacing on a 4px grid; all selects/inputs share one height and 8px padding; status text is plain words (no glyph markers). All bay icons share the muted text role (uniform color); Expired uses circle-x. Log lines are structured rows with a fixed-width 24h timestamp column so messages align in one left-aligned column.
