import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { createTerrain, createDistantPeaks, pathPoint, terrainHeight, crestX } from './terrain.js';
import { buildRover, SUSP_MIN, SUSP_MAX, SUSP_REST } from './rover.js';
import { RoverBody } from './physics.js';
import { CameraRig, CAMERA_MODES } from './camera.js';
import { createSnow, createSpray, createTracks } from './fx.js';
import { createSky, createLights, updateSunTarget } from './sky.js';
import { clamp } from './utils.js';

const params = new URLSearchParams(location.search);
const isTouch = matchMedia('(pointer: coarse)').matches;
const cleanShot = params.has('nooverlay');
const testMode = params.has('test'); // no render loop: drive physics on demand

/* ------------------------------------------------------------------ *
 * Renderer / scene
 * ------------------------------------------------------------------ */

const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance',
  preserveDrawingBuffer: true,
});
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const FOG_COLOR = new THREE.Color(0xd3dfec);
scene.fog = new THREE.FogExp2(FOG_COLOR, 0.0020);

const camera = new THREE.PerspectiveCamera(52, innerWidth / innerHeight, 0.4, 6000);
camera.position.set(0, 60, -180);

const skyMesh = createSky();
const envScene = new THREE.Scene();
envScene.add(skyMesh.clone());
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(envScene, 0.02).texture;
pmrem.dispose();
scene.add(skyMesh);

// distant range kept off: the ridge and the fog read cleaner without it
const peaks = createDistantPeaks();
peaks.visible = false;
scene.add(peaks);
const lights = createLights(scene);

/* ------------------------------------------------------------------ *
 * World
 * ------------------------------------------------------------------ */

const terrain = createTerrain(renderer);
scene.add(terrain);

const model = buildRover();
scene.add(model.root);

const body = new RoverBody(model);
const rig = new CameraRig(camera);

const snow = createSnow(isTouch ? 1800 : 4200);
scene.add(snow.object);
const spray = createSpray(isTouch ? 500 : 1400);
scene.add(spray.object);
const tracks = createTracks(isTouch ? 420 : 1100);
scene.add(tracks.object);

/* ------------------------------------------------------------------ *
 * Post processing
 * ------------------------------------------------------------------ */

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.28, 0.72, 0.92);
composer.addPass(bloom);
composer.addPass(new OutputPass());

/* ------------------------------------------------------------------ *
 * Spawn
 * ------------------------------------------------------------------ */

const START_S = Number(params.get('at') || 40);
let odometer = 0;

function spawn(s = START_S) {
  const p = pathPoint(s, new THREE.Vector3());
  const ahead = pathPoint(s + 4, new THREE.Vector3());
  const heading = Math.atan2(ahead.x - p.x, ahead.z - p.z);
  body.reset(p.x, p.z, heading);
  odometer = 0;
}

spawn();

if (params.get('cam') && CAMERA_MODES.includes(params.get('cam'))) {
  rig.setMode(params.get('cam'));
}

/* ------------------------------------------------------------------ *
 * Input
 * ------------------------------------------------------------------ */

const keys = new Set();
let touchSteer = 0;
let touchThrottle = 0;
let touchBrake = false;
let touchBoost = false;
let started = params.has('nooverlay') || params.has('drive');

const startEl = document.getElementById('start');
const hudEl = document.getElementById('hud');
const touchEl = document.getElementById('touch');

function begin() {
  if (started) return;
  started = true;
  startEl.classList.remove('visible');
  hudEl.classList.remove('hidden');
}

document.getElementById('start-btn').addEventListener('click', begin);
startEl.addEventListener('click', (e) => {
  if (e.target === startEl) begin();
});

addEventListener('keydown', (e) => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
    e.preventDefault();
  }
  keys.add(e.code);
  if (e.code === 'KeyC') {
    setCamera(rig.cycle());
  }
  if (e.code === 'KeyR') spawn(body.position.z > -1e6 ? nearestS() : START_S);
  if (e.code === 'KeyP') savePhoto();
  if (['Digit1', 'Digit2', 'Digit3', 'Digit4'].includes(e.code)) {
    setCamera(CAMERA_MODES[Number(e.code.slice(5)) - 1]);
  }
  if (e.code === 'Enter') begin();
});
addEventListener('keyup', (e) => keys.delete(e.code));

// nearest point on the ridge, used by recover
function nearestS() {
  return clamp(body.position.z + 150, 5, 400);
}

/* pointer look / zoom */
let dragging = false;
let lastX = 0;
let lastY = 0;
canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch') return;
  dragging = true;
  lastX = e.clientX;
  lastY = e.clientY;
  begin();
});
addEventListener('pointerup', () => (dragging = false));
addEventListener('pointermove', (e) => {
  if (!dragging) return;
  rig.addOrbit(e.clientX - lastX, e.clientY - lastY);
  lastX = e.clientX;
  lastY = e.clientY;
});
canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    rig.zoom(e.deltaY * 0.0012);
  },
  { passive: false },
);

/* touch stick */
if (isTouch) {
  touchEl.classList.remove('hidden');
  const stick = document.getElementById('stick');
  const knob = stick.querySelector('i');
  let stickId = null;
  const setKnob = (x, y) => {
    knob.style.transform = `translate(${x * 34}px, ${y * 34}px)`;
  };
  const move = (e) => {
    const r = stick.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    let dx = (e.clientX - cx) / (r.width / 2);
    let dy = (e.clientY - cy) / (r.height / 2);
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      dx /= len;
      dy /= len;
    }
    touchSteer = dx;
    touchThrottle = -dy;
    setKnob(dx, dy);
  };
  stick.addEventListener('pointerdown', (e) => {
    stickId = e.pointerId;
    stick.setPointerCapture(e.pointerId);
    move(e);
    begin();
  });
  stick.addEventListener('pointermove', (e) => {
    if (e.pointerId === stickId) move(e);
  });
  const end = (e) => {
    if (e.pointerId !== stickId) return;
    stickId = null;
    touchSteer = 0;
    touchThrottle = 0;
    setKnob(0, 0);
  };
  stick.addEventListener('pointerup', end);
  stick.addEventListener('pointercancel', end);

  const hold = (el, on, off) => {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      on();
      begin();
    });
    el.addEventListener('pointerup', off);
    el.addEventListener('pointercancel', off);
    el.addEventListener('pointerleave', off);
  };
  hold(document.getElementById('btn-boost'), () => (touchBoost = true), () => (touchBoost = false));
  hold(document.getElementById('btn-brake'), () => (touchBrake = true), () => (touchBrake = false));
  document.getElementById('btn-cam').addEventListener('click', () => setCamera(rig.cycle()));
}

/* camera buttons */
const camButtons = [...document.querySelectorAll('.cam-btn')];
camButtons.forEach((btn) => {
  btn.addEventListener('click', () => setCamera(btn.dataset.cam));
});

const camLabel = document.getElementById('cam-label');
const CAM_LABEL = {
  chase: 'CHASE VIEW',
  suspension: 'SUSPENSION VIEW',
  cinematic: 'CINEMA VIEW',
  cockpit: 'CAB VIEW',
};

function setCamera(mode) {
  rig.setMode(mode);
  camButtons.forEach((b) => b.classList.toggle('active', b.dataset.cam === mode));
  camLabel.textContent = CAM_LABEL[mode] || '';
}

/* photo */
function savePhoto() {
  renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url;
  a.download = `high-pass-${Date.now()}.png`;
  a.click();
}
document.getElementById('photo-btn').addEventListener('click', savePhoto);

/* ------------------------------------------------------------------ *
 * HUD
 * ------------------------------------------------------------------ */

const barsEl = document.getElementById('susp-bars');
const bars = [];
for (let i = 0; i < 8; i++) {
  const d = document.createElement('div');
  d.className = 'bar';
  const fill = document.createElement('i');
  d.appendChild(fill);
  barsEl.appendChild(d);
  bars.push(fill);
}

const speedEl = document.getElementById('speed-val');
const altEl = document.getElementById('alt-val');
const odoEl = document.getElementById('odo-val');
const gearEl = document.getElementById('gear-val');

let hudTimer = 0;
function updateHud(dt) {
  hudTimer += dt;
  if (hudTimer < 0.06) return;
  hudTimer = 0;
  const kmh = Math.abs(body.forwardSpeed) * 3.6;
  speedEl.textContent = String(Math.round(kmh)).padStart(2, '0');
  altEl.textContent = Math.round(body.position.y);
  odoEl.textContent = (odometer / 1000).toFixed(2);
  gearEl.textContent = String(clamp(1 + Math.floor(kmh / 14), 1, 6));
  for (let i = 0; i < 8; i++) {
    const w = body.wheels[i];
    const travel = clamp((SUSP_REST - w.suspLen) / (SUSP_REST - SUSP_MIN), 0, 1);
    bars[i].style.height = `${12 + travel * 88}%`;
  }
}

/* ------------------------------------------------------------------ *
 * Loop
 * ------------------------------------------------------------------ */

let lastTime = performance.now();
let elapsed = 0;
let frameCount = 0;
let perfTimer = 0;
let autoDrive = params.has('drive');

function readInput() {
  let throttle = 0;
  let steer = 0;
  let brake = 0;
  let boost = false;

  if (keys.has('KeyW') || keys.has('ArrowUp')) throttle += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) throttle -= 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) steer -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) steer += 1;
  if (keys.has('Space')) brake = 1;
  if (keys.has('ShiftLeft') || keys.has('ShiftRight')) boost = true;

  if (isTouch) {
    throttle += touchThrottle;
    steer += touchSteer;
    if (touchBrake) brake = 1;
    if (touchBoost) boost = true;
  }

  if (autoDrive) {
    throttle = 0.85;
    steer = Math.sin(elapsed * 0.35) * 0.25;
  }

  return {
    throttle: clamp(throttle, -1, 1),
    steer: clamp(steer, -1, 1),
    brake: clamp(brake, 0, 1),
    boost,
  };
}

function animate() {
  if (testMode) return;
  requestAnimationFrame(animate);
  const now = performance.now();
  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;
  elapsed += dt;

  const input = readInput();
  body.setInput(input);
  body.update(dt);
  body.syncVisuals();

  const speedNorm = clamp(body.speed / 26, 0, 1);
  rig.update(dt, body, model, speedNorm);
  updateSunTarget(lights.sun, body.position);

  snow.update(dt, camera);
  const heading = Math.atan2(
    2 * (body.quaternion.w * body.quaternion.y + body.quaternion.x * body.quaternion.z),
    1 - 2 * (body.quaternion.y * body.quaternion.y + body.quaternion.x * body.quaternion.x),
  );
  for (const c of body.contacts) {
    tracks.mark(c.index, c.x, c.y, c.z, heading);
    if (c.slip > 0.5 && Math.random() < 0.6) {
      spray.emit(c.x, c.y, c.z, body.velocity.x, body.velocity.y, body.velocity.z, c.slip);
    }
  }
  spray.update(dt);

  odometer += body.speed * dt;
  updateHud(dt);

  composer.render();

  // adaptive resolution if the machine is struggling
  frameCount++;
  perfTimer += dt;
  if (perfTimer > 2.5) {
    const fps = frameCount / perfTimer;
    if (fps < 38 && renderer.getPixelRatio() > 1) {
      renderer.setPixelRatio(Math.max(1, renderer.getPixelRatio() - 0.25));
      composer.setPixelRatio(renderer.getPixelRatio());
    }
    frameCount = 0;
    perfTimer = 0;
  }
}

/* ------------------------------------------------------------------ *
 * Boot
 * ------------------------------------------------------------------ */

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  bloom.setSize(innerWidth, innerHeight);
});

function boot() {
  // settle the truck onto the ground before the first frame
  for (let i = 0; i < 90; i++) body.update(1 / 120);
  body.syncVisuals();
  rig.update(0.016, body, model, 0);
  composer.render();

  document.getElementById('loader').classList.add('done');
  hudEl.classList.remove('hidden');
  if (cleanShot) {
    startEl.classList.remove('visible');
    hudEl.classList.add('hidden');
  }
  if (started && !cleanShot) {
    startEl.classList.remove('visible');
  }
  setCamera(rig.mode);
  animate();
}

// let the loader paint before the terrain build blocks the thread
requestAnimationFrame(() => setTimeout(boot, 30));

window.__highpass = {
  simulate(seconds = 5, input = { throttle: 0.9, steer: 0, brake: 0, boost: false }) {
    const steps = Math.round(seconds * 60);
    for (let i = 0; i < steps; i++) {
      body.setInput(input);
      body.update(1 / 60);
      const q = body.quaternion;
      const heading = Math.atan2(
        2 * (q.w * q.y + q.x * q.z),
        1 - 2 * (q.y * q.y + q.x * q.x),
      );
      for (const c of body.contacts) tracks.mark(c.index, c.x, c.y, c.z, heading);
    }
    body.syncVisuals();
    rig.initialised = false;
    rig.update(0.016, body, model, 0.4);
  },
  tracks,
  peaks,
  advance(seconds = 1) {
    const steps = Math.round(seconds * 60);
    for (let i = 0; i < steps; i++) {
      const input = readInput();
      body.setInput(input);
      body.update(1 / 60);
      const q = body.quaternion;
      const heading = Math.atan2(
        2 * (q.w * q.y + q.x * q.z),
        1 - 2 * (q.y * q.y + q.x * q.x),
      );
      for (const c of body.contacts) tracks.mark(c.index, c.x, c.y, c.z, heading);
    }
    body.syncVisuals();
    rig.update(0.016, body, model, 0.4);
    return { pos: body.position.toArray(), speed: body.speed };
  },
  readInput,
  body,
  model,
  rig,
  renderer,
  camera,
  scene,
  setCamera,
  spawn,
  get started() {
    return started;
  },
};
