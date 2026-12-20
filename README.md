# Shatter Core

An addictive one-aim ricochet roguelite brick-breaker built with vanilla HTML, CSS, JavaScript, and Canvas.

## Play

- **Drag** (or move mouse) and **release** to aim and launch your volley of energy orbs.
- Keyboard: `←` / `→` (or `A` / `D`) to aim, `Space` to launch or trigger `2×` speed-up / `RECALL`, `1` / `2` / `3` to draft upgrades, `P` / `Esc` to pause, `M` to mute.
- Break special blocks (`BOOM`, `LASER`, `SPLIT`, `ARMOR`, and `+1` Orb pickups) and fill the **Fever `2×`** meter.
- Draft roguelite upgrades between waves, defeat **Boss Cores** every 5 waves, and spend gems in the permanent **Core Lab**.

## Features

- Live animated ricochet demo arena behind the title screen
- 10 in-run roguelite upgrades (`common`, `rare`, `legendary`) with chain lightning, explosions, phase pierce, and echo splits
- Permanent **Core Lab** progression saved to `localStorage`
- Procedural rate-limited Web Audio synthesizer (zero external audio files)
- Full **CrazyGames HTML5 SDK v3** integration with graceful local/Vercel fallback
- Responsive layout with **Reduced Motion** and **High Contrast** accessibility modes

## Run Locally

```bash
python3 -m http.server 4174
```

Then open `http://127.0.0.1:4174/`.
