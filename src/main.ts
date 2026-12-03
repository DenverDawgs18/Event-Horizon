import './ui/styles.css';
import { OrbitCamera } from './input/camera';
import { IntentBus, type ControlIntent } from './input/intent';
import { attachKeyboardInput } from './input/keyboard';
import { attachPointerInput } from './input/mouse';
import { HandTracker } from './input/hands/handTracker';
import { AdaptiveScaler, PRESETS } from './render/quality';
import { BlackHoleRenderer } from './render/renderer';
import { SceneState } from './state';
import { Overlay } from './ui/overlay';
import { GestureTutorial } from './ui/tutorial';

const app = document.getElementById('app')!;
const canvas = document.createElement('canvas');
canvas.className = 'view';
app.appendChild(canvas);
const overlay = new Overlay(app);

// URL parameters (handy for demos and automated screenshots):
//   ?yaw=0.3&pitch=0.1&dist=15&lensing=0&doppler=0&quality=2&scale=1&time=12&auto=0&debug=1
const params = new URLSearchParams(location.search);
const num = (k: string) => (params.has(k) ? Number(params.get(k)) : undefined);

let view: BlackHoleRenderer;
try {
  view = new BlackHoleRenderer(canvas);
} catch (e) {
  const msg = document.createElement('div');
  msg.className = 'fatal';
  msg.textContent = 'Event Horizon needs WebGL2 with floating-point render targets. ' + (e instanceof Error ? e.message : '');
  app.appendChild(msg);
  throw e;
}

const bus = new IntentBus();
const camera = new OrbitCamera();
const scene = new SceneState();
let presetIndex = Math.max(0, Math.min(2, num('quality') ?? 1));
const scaler = new AdaptiveScaler(PRESETS[presetIndex]);
const fixedScale = num('scale');
const fixedTime = num('time');

if (num('yaw') !== undefined) camera.yaw = num('yaw')!;
if (num('pitch') !== undefined) camera.pitch = num('pitch')!;
if (num('dist') !== undefined) camera.dist = camera.targetDist = num('dist')!;
if (params.get('auto') === '0') camera.autoSpeed = 0;
if (params.get('lensing') === '0') scene.lensing.set(false);
if (params.get('doppler') === '0') scene.doppler.set(false);
if (params.get('grav') === '0') scene.gravRedshift.set(false);
if (params.get('disk') === '0') scene.disk.set(false);
if (num('mass') !== undefined) scene.rs = scene.rsTarget = num('mass')!;
if (params.get('debug') === '1') overlay.toggleDebug();
// Apply URL toggles instantly (no transition on load).
for (const t of [scene.lensing, scene.doppler, scene.gravRedshift, scene.disk]) t.update(10);

// ---------------------------------------------------------------- input
attachPointerInput(canvas, bus);
attachKeyboardInput(bus, () => overlay.showHint());

// The gesture guide runs automatically the first time hand control starts.
const TUTORIAL_KEY = 'eventHorizon.gestureGuideSeen';
const guideSeen = () => {
  try {
    return localStorage.getItem(TUTORIAL_KEY) === '1';
  } catch {
    return false;
  }
};
const tutorial = new GestureTutorial(overlay.root, bus, () => {
  try {
    localStorage.setItem(TUTORIAL_KEY, '1');
  } catch {
    /* private mode: fine, it just shows again next time */
  }
});

const tracker = new HandTracker(bus, overlay.preview, {
  onPhase: (phase, message) => {
    overlay.setHandPhase(phase, message);
    tutorial.setCameraPhase(phase, message);
    if (phase === 'running') {
      overlay.showToast('Hand control on');
      if (!guideSeen() && !tutorial.active) tutorial.start();
    }
    if (phase === 'error' && message) overlay.showToast(message);
  },
  onStatus: (status) => {
    overlay.setHandStatus(status, view.size.w, view.size.h);
    tutorial.onStatus(status);
    handLabel = status.label;
  },
});
let handLabel = '—';
const toggleHands = () => {
  if (tracker.phase === 'running') {
    tracker.stop();
    overlay.showToast('Hand control off');
  } else void tracker.start();
};
overlay.handButton.addEventListener('click', toggleHands);

/** Open the guide; it needs the camera, so start hand tracking too. */
const toggleTutorial = () => {
  if (!tutorial.active && tracker.phase !== 'running' && tracker.phase !== 'starting') void tracker.start();
  tutorial.toggle();
};
overlay.guideButton.addEventListener('click', toggleTutorial);

const onOff = (on: boolean) => (on ? 'on' : 'off');

bus.subscribe((intent: ControlIntent) => {
  camera.handle(intent);
  switch (intent.kind) {
    case 'toggle':
      switch (intent.target) {
        case 'lensing':
          overlay.showToast(`Lensing ${onOff(scene.lensing.toggle())}`);
          break;
        case 'doppler':
          overlay.showToast(`Doppler beaming ${onOff(scene.doppler.toggle())}`);
          break;
        case 'gravRedshift':
          overlay.showToast(`Gravitational redshift ${onOff(scene.gravRedshift.toggle())}`);
          break;
        case 'disk':
          overlay.showToast(`Accretion disk ${onOff(scene.disk.toggle())}`);
          break;
        case 'debug':
          overlay.toggleDebug();
          break;
        case 'hands':
          toggleHands();
          break;
        case 'tutorial':
          toggleTutorial();
          break;
      }
      break;
    case 'mass': {
      const before = scene.rsTarget;
      const rs = intent.action === 'up' ? scene.massUp() : intent.action === 'down' ? scene.massDown() : scene.massCycle();
      overlay.showMass(rs);
      if (rs !== before) overlay.showToast(rs > before ? 'Mass increased' : 'Mass decreased');
      break;
    }
    case 'quality':
      presetIndex = intent.level;
      scaler.setPreset(PRESETS[presetIndex]);
      view.setScale(fixedScale ?? scaler.scale);
      overlay.showToast(`Quality: ${PRESETS[presetIndex].name}`);
      break;
    case 'autoOrbit':
      if (intent.source !== 'mouse') overlay.showToast('Auto-orbit');
      break;
  }
});

// ---------------------------------------------------------------- resize
const resize = () => {
  view.resize(window.innerWidth, window.innerHeight);
  view.setScale(fixedScale ?? scaler.scale);
};
window.addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------- loop
let last = performance.now();
let time = fixedTime ?? 0;
let frames = 0;

const frame = (now: number) => {
  const rawDt = (now - last) / 1000;
  last = now;
  const dt = Math.min(rawDt, 1 / 20);
  if (fixedTime === undefined) time += dt;

  camera.update(dt);
  scene.update(dt);
  // Never let the camera inside the photon sphere region.
  camera.setMinDist(Math.max(4, 3.2 * scene.rs));

  if (fixedScale === undefined && frames > 30 && !document.hidden && scaler.update(rawDt)) {
    view.setScale(scaler.scale);
  }

  const preset = PRESETS[presetIndex];
  view.render({
    time,
    camPos: camera.position(),
    camBasis: camera.basis(),
    rs: scene.rs,
    bend: scene.lensing.value,
    doppler: scene.doppler.value,
    grav: scene.gravRedshift.value,
    disk: scene.disk.value,
    maxSteps: preset.maxSteps,
    stepK: preset.stepK,
  });
  overlay.updateMass(scene.rs);
  tutorial.tick(now / 1000);

  if (frames % 10 === 0) {
    const [tw, th] = view.trace.traceSize;
    overlay.setDebug({
      fps: scaler.fps.toFixed(0),
      quality: `${preset.name} (${preset.maxSteps} steps, k=${preset.stepK})`,
      scale: `${(fixedScale ?? scaler.scale).toFixed(2)}  → ${tw}×${th}`,
      'r_s': scene.rs.toFixed(3),
      camera: `d=${camera.dist.toFixed(1)} yaw=${((camera.yaw * 180) / Math.PI).toFixed(0)}° pitch=${((camera.pitch * 180) / Math.PI).toFixed(1)}°`,
      lensing: scene.lensing.value.toFixed(2),
      doppler: scene.doppler.value.toFixed(2),
      'grav z': scene.gravRedshift.value.toFixed(2),
      disk: scene.disk.value.toFixed(2),
      'auto-orbit': camera.autoBlend.toFixed(2),
      hands: tracker.phase === 'running' ? handLabel : tracker.phase,
    });
  }

  if (frames === 2) canvas.classList.add('ready');
  frames++;
  requestAnimationFrame(frame);
};
requestAnimationFrame(frame);
overlay.showHint();

// Expose a tiny handle for debugging / automation.
(window as unknown as { eventHorizon: unknown }).eventHorizon = { bus, camera, scene, view, scaler, tutorial };
