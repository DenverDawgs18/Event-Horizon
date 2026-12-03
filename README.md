# Event Horizon

**Light bending around a Schwarzschild black hole, rendered in real time — and steered with your hands.**

A physically based black hole raytracer that runs in the browser. Every pixel traces a null geodesic through curved spacetime, so the shadow, the photon ring, the far side of the accretion disk folded over the top *and* under the hole, the Einstein rings in the star field and the Doppler-beamed glow all come out of the physics, not out of textures. Pinch the air in front of your webcam and you grab spacetime itself.

![Default view](screenshots/default.png)

| Lensing off (straight rays) | Edge-on | From above |
|---|---|---|
| ![](screenshots/lensing-off.png) | ![](screenshots/edge-on.png) | ![](screenshots/above.png) |
| **Mass ×2** | **Close-up** | **Doppler off** |
| ![](screenshots/mass-2.png) | ![](screenshots/close-up.png) | ![](screenshots/no-doppler.png) |

## Run it

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:5173. Hand tracking needs a secure context (`localhost` or HTTPS) and a webcam; everything else works without one.

```bash
npm test          # physics + gesture + camera unit tests (Vitest)
```

```bash
npm run build     # type-check + production build into dist/
```

```bash
node scripts/screenshots.mjs http://localhost:5173/ screenshots   # regenerate the images above (headless Chromium)
```

### Deploy (Fly.io)

The app is a static site served by nginx (see `Dockerfile`, `nginx.conf`, `fly.toml`):

```bash
fly deploy --remote-only
```

HTTPS is forced, which the browser requires for webcam access. Live at **https://event-horizon.fly.dev**.

If Fly's remote builder isn't reachable from your network, build locally and deploy the image:

```bash
npm run build && mkdir -p .deploy && cp -r dist nginx.conf .deploy/ && printf 'FROM nginx:1.27-alpine\nCOPY nginx.conf /etc/nginx/conf.d/default.conf\nCOPY dist /usr/share/nginx/html\n' > .deploy/Dockerfile && docker build -t registry.fly.io/event-horizon:latest .deploy
```

```bash
fly auth docker && docker push registry.fly.io/event-horizon:latest && fly deploy --image registry.fly.io/event-horizon:latest
```

## Controls

| Input | Action |
|---|---|
| Drag | Grab spacetime and orbit (release to fling — it keeps spinning and eases to a stop) |
| Scroll / two-finger pinch | Zoom |
| Double-click / `Space` | Resume the idle auto-orbit |
| `L` | Toggle gravitational lensing (morphs smoothly to straight rays and back) |
| `B` | Toggle Doppler beaming |
| `G` | Toggle gravitational redshift |
| `K` | Toggle the accretion disk |
| `M` / `N` | Increase / decrease mass (r_s animates, the shadow grows, lensing strengthens) |
| `1` `2` `3` | Quality preset: Low / Medium / High |
| `H` | Toggle hand tracking |
| `T` | Open / close the interactive gesture guide |
| `D` | Debug overlay (fps, resolution scale, steps, state) |
| `?` | Show the control hint again |
| Arrow keys (`Shift`+↑/↓ zoom) | Keyboard orbit |

URL parameters for demos and automation: `?yaw=0.3&pitch=0.1&dist=15&mass=1.5&lensing=0&doppler=0&grav=0&disk=0&quality=2&scale=1&time=8&auto=0&debug=1`.

## Hand gestures

Click **Enable hand control** (bottom left) and allow the camera. The first time, an **interactive gesture guide** opens and walks you through each gesture in turn: raise a hand, pinch, pinch-and-orbit, two-hand zoom, fist, open palm. Each step has an animated illustration and a live progress bar driven by the real recogniser, and it moves on only once you've actually done the gesture (or you skip it). Reopen it any time with the **Gesture guide** button or `T`; opening it turns on the camera if needed. A mirrored preview with the tracked skeleton appears bottom right, labelled with the current state; a glowing cursor on the main view follows your pinch point.

| Gesture | Effect |
|---|---|
| **Pinch** (thumb + index) **and move** | Grab spacetime: orbit the camera. Let go mid-motion and it keeps spinning with momentum. |
| **Pinch with both hands**, move apart / together | Zoom in / out. To finish, just let go: zoom only follows while both pinches are firmly closed, the wobble of releasing is ignored (and the last instant before a release is rolled back), and the hand still pinching won't start orbiting until you pinch again. |
| **Open palm**, held still ~1 s | Resume the idle auto-orbit (a ring fills around the cursor) |
| **Fist**, held ~1 s | Cycle the mass up one step (wraps from max back to min); the mass meter appears |

Tips: keep your hand ~40–70 cm from the camera with decent light. Pinch detection is normalised by hand size, so distance doesn't matter much. If tracking drops for a moment, the gesture rides through it; a longer loss releases the grab with momentum instead of snapping.

## Demo script (≈ 2 minutes)

1. **Idle.** Let it auto-orbit at the Interstellar angle. Point out the dark shadow, the thin photon ring hugging it, and the disk's far side folded *over* the top and *under* the bottom. All of that is one flat disk, seen through bent light.
2. **Grab and orbit.** Enable hand control (if it's a fresh browser, the gesture guide is a nice on-stage warm-up; close it with × when you're ready), pinch the air and drag: spacetime turns with your hand. Release with a flick and let it coast. Drop to edge-on to show the textbook silhouette.
3. **Zoom in.** Pinch with both hands and spread them apart. Close up, the shadow fills the view and the starfield smears into arcs around it.
4. **Lensing off, then on.** Press `L`. The disk relaxes into a flat ring around a small black ball: that's what you'd see if gravity didn't bend light. Press `L` again and watch the light fold back over the top.
5. **Raise the mass.** Make a fist and hold it (or press `M`). r_s grows smoothly: the shadow swells, the disk's inner edge (the ISCO, at 3 r_s) retreats outward, and lensing strengthens.
6. Optional: `B` turns off Doppler beaming. The bright approaching side and dim receding side even out, which shows how much of the asymmetry comes from relativistic beaming.

## The physics

Units: G = c = 1, Schwarzschild radius r_s = 1 by default (M = ½). Mass changes scale r_s.

**Null geodesics.** A photon in the Schwarzschild metric moves in a plane, and its orbit obeys the Binet equation u″ + u = 3M u² (u = 1/r). In Cartesian coordinates this is the deceptively Newtonian-looking

  **x″ = −(3/2) r_s h² x / |x|⁵**, with h = |x × x′| conserved,

which we integrate per pixel with classical **RK4**, starting at the camera and running backwards along each view ray. The step size is proportional to radius (dt = k·r): fine steps near the hole, large strides far away. A ray ends when it falls inside r_s (black), escapes beyond the escape radius (sample the sky in its final direction), runs out of steps deep in the well (it's winding around the photon sphere, so it's black), or has accumulated three disk crossings / become opaque.

**Lensing off** sets the force to zero (`uBend`), so rays are straight. The toggle animates `uBend` from 1 to 0, so you watch spacetime relax rather than seeing a crossfade.

**Accretion disk.** A thin disk in the equatorial plane from the ISCO (3 r_s) out to ~12. Crossings are detected when y changes sign between steps, and the hit point is linearly interpolated. Up to three crossings per ray are composited front-to-back with the disk's opacity. That's what produces the lensed far side above the hole and the secondary image under it.

- Temperature follows a Novikov–Thorne-like profile T ∝ r^−¾ (1 − √(r_in/r))^¼ (zero torque at the inner edge, peak at 49/36 r_in), mapped to colour by sampling Planck's law at three wavelengths.
- Turbulence is domain-warped simplex noise in polar coordinates, rotated at the local Keplerian angular velocity Ω = √(M/r³), so the inner disk visibly outruns the outer disk and the gas shears into streaks. Two phase-offset layers cross-fade (a flow-map trick) so the shear never winds up into aliasing.
- **Doppler beaming:** the gas moves at v = √(M/(r − 2M)) (0.5c at the ISCO). With photon direction n, g = 1/(γ(1 − β·n)). The observed temperature is g·T and the intensity scales as g³. The approaching side is bright and blue-white, the receding side dim and red.
- **Gravitational redshift:** an extra factor √(1 − r_s/r) (relative to the camera's own potential).

**Sky.** Three procedural star layers (cube-face cells, PCG hash, power-law brightness, blackbody colours from 2,800 K to 14,000 K, energy-conserving point spread) plus a faint dusty galactic band. Because the camera sits only ~15 r_s from the hole, the Einstein radius of the background sky is ~20° (√(2 r_s/D)), so stars smear into tangential arcs, double up, and ring the shadow.

### CPU reference and tests

`src/physics/geodesic.ts` is a line-for-line TypeScript twin of the GLSL integrator (`accel`, `stepSize`, `rk4Step`, disk crossing, Kepler speed, redshift, temperature profile). `src/physics/geodesic.test.ts` checks it against known results:

- weak-field deflection ≈ 2 r_s / b for b = 100, 200 and 500 (within 3%), scaling linearly with r_s
- capture for b < (3√3/2) r_s ≈ 2.598 and escape just above it; the shader's own step size resolves the threshold to within 1%
- a photon launched tangentially at r = 1.5 r_s stays on the photon sphere for more than a full orbit, and a 0.7% nudge makes it fall in or escape (the orbit is unstable)
- h = |x × x′| conserved along strongly bent paths; motion stays in its initial plane
- disk crossings: direct hits, far side lensed over the top (missed with straight rays), and double crossings (near side, then far side from below)
- Doppler and gravitational redshift signs; temperature profile normalisation

Because the shader mirrors this code exactly, the tests are evidence the shader is right.

## Rendering pipeline

`RaytracePass` (HDR half-float target at a **dynamic resolution scale**, bicubic Catmull-Rom upscale) → `UnrealBloomPass` (weighted toward tight mips so the hot side glows without veiling the shadow) → final pass (ACES fitted tone mapping, vignette, mid-tone film grain, sRGB). All of it runs through Three's `EffectComposer`.

The **adaptive scaler** watches frame times and adjusts the raytrace scale within the preset's range to hold ~60 fps. It drops quickly when frames run long, creeps back up slowly, and backs off longer after each drop to avoid oscillating.

| Preset | Max steps | k (dt = k·r) | Resolution scale |
|---|---|---|---|
| Low (`1`) | 120 | 0.10 | 0.5–0.7 |
| Medium (`2`, default) | 220 | 0.07 | 0.5–0.9 |
| High (`3`) | 360 | 0.045 | 0.7–1.0 |

The scale is relative to CSS pixels; post-processing runs at device resolution (capped at 2×).

## Code layout

```
src/
  physics/   geodesic.ts (CPU reference integrator) + tests
  render/    renderer.ts (composer pipeline), raytracePass.ts, quality.ts (presets + adaptive scaler)
    shaders/ common.glsl (uniforms, hash, noise) · integrator.glsl · disk.glsl · sky.glsl · color.glsl
             raytrace.frag.glsl (main) · post.glsl.ts (upscale, ACES/grain/vignette)
  input/     intent.ts (ControlIntent bus) · mouse.ts · keyboard.ts · camera.ts (orbit + momentum)
    hands/   handTracker.ts (webcam + MediaPipe HandLandmarker) · gestures.ts (pure recogniser) · oneEuro.ts
  ui/        overlay.ts + styles.css (title, hints, toasts, mass meter, debug, hand panel, cursors)
             tutorial.ts (gesture guide card + SVG illustrations) · tutorialFlow.ts (pure step logic) + tests
  state.ts   animated toggles and mass
  main.ts    wiring
```

Every input device emits the same `ControlIntent` stream (`grab`, `zoom`, `autoOrbit`, `mass`, `toggle`, `quality`), and the camera and scene only consume intents. Hands, mouse, touch and keyboard are interchangeable, and the app works fully without a webcam.

Hand tracking uses MediaPipe Tasks Vision `HandLandmarker` (WASM and model loaded from the official CDNs on first use, GPU delegate with CPU fallback). Landmarks go through a One Euro filter, gestures use hysteresis on hand-size-normalised distances, a lost hand is kept alive for ~200 ms, and drag deltas from the ~30 Hz camera are applied smoothly over the next few 60 Hz frames.
