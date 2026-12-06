# LUNAR LANDER (1979 Atari Arcade)

A faithful browser & fullscreen offline PWA recreation of **1979 Atari *Lunar Lander*** — Atari's very first DVG (Digital Vector Generator) arcade game — built with zero external dependencies using HTML5 Canvas and the Web Audio API.

## Authentic 1979 Atari Features
- **Monochrome XY Vector CRT Display (`vectors.js`):** 4:3 `1024 × 768` DVG vector graphics with phosphor glow, authentic Apollo Lunar Module wireframe silhouette, proportional flickering thrust plume, twinkling starfield, and original Atari vector stroke font with directional velocity arrows.
- **Automatic Close-Up Terrain ZOOM:** Seamless wide orbital overview automatically zooms into a crisp `2.35×` close-up view as you descend toward the lunar mountains and landing pads (with hysteresis so it never flickers at the altitude threshold).
- **Fuel-Based Arcade Economy:** Each coin awards **750 fuel units** (and inserting a coin mid-flight immediately tops up `+750` fuel, just like the real arcade machine). Perfect landings award `50 × multiplier` points plus **+50 bonus fuel**; crashes cost `100` fuel units and shatter the lander into spinning vector debris.
- **4 Authentic Atari Missions:** `TRAINING`, `CADET`, `PRIME` (rotational momentum/inertia), and `COMMAND` (high gravity, rotational inertia, and high-altitude drift).
- **Discrete Sound Hardware Synthesizer (`audio.js`):** 15-bit LFSR stepped rocket roar modulated continuously by throttle level, subtle RCS attitude puffs, low-fuel alarm beep (`< 200` fuel), stepped LFSR crash explosion, ABORT ignition sweep, and landing fanfare.
- **Proportional Controls Everywhere:**
  - **Touch / Mobile:** Ergonomic bottom flight deck with `◄ LEFT` / `► RIGHT`, dedicated center `ABORT`, and a spring-loaded vertical proportional **THRUST LEVER**.
  - **Gamepad:** Left Stick / D-Pad to rotate, **RT / LT** analog triggers for true 0–100% proportional thrust, `A`/`B` digital thrust, `Y`/`X` for ABORT, `Start` for Pause, `Select` for Coin/+Fuel.
  - **Keyboard:** `←`/`→` (or `A`/`D`) Rotate · `↑`/`W`/`Space` Proportional Thrust · `↓`/`S` Fine 35% Hover · `Shift`/`B` ABORT · `C`/`5` Coin (+750 Fuel) · `Tab`/`V` Mission · `P` Pause · `M` Mute · `G` CRT Glow.

## Running Locally & Testing

```bash
node test_game.js
python3 -m http.server 8080
```

Then open `http://localhost:8080` in your browser.
