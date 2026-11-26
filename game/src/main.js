// STRATOS VANGUARD: ARCHIPELAGO RUN — boot, loop, state machine, input and
// cameras. The game moves between title, play, paused, landed and game over.
// ?shot=cover|runway|high|dive (with &seed=N) stages that scene from the real
// rules instead of running the loop, paints it and sets window.__shotReady.
import * as THREE from 'three';
import { createWorld, createSeededRandom } from './worldTerrain.js';
import { createAircraft } from './aircraftRenderer.js';
import { createCourse, MISSIONS } from './ringCourse.js';
import { createHud } from './hudOverlay.js';
import { createAudio } from './audioSynth.js';
import {
  STEP, EVENT_CRASHED, EVENT_LANDED, EVENT_TAKEOFF, EVENT_LOW_FUEL,
  EVENT_TERRAIN_WARN, EVENT_STALL, EVENT_REFUELLED,
  createFlightState, createFlightInput, stepFlight,
  headingDegrees, speedKnots, altitudeFeet,
} from './flightPhysics.js';

const WORLD_SEED = 20261126;
const BEST_KEY = 'stratos-vanguard.best';
const MAX_FRAME = 0.25;
const CAMERA_BLEND_RATE = 3.2;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const hudCanvas = document.getElementById('hud');
const status = document.getElementById('status');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(68, 2, 0.1, 9000);
const world = createWorld(scene, WORLD_SEED);
const aircraft = createAircraft(scene);
const hud = createHud(hudCanvas);
const audio = createAudio();

let missionIndex = 0;
let course = createCourse(scene, MISSIONS[missionIndex], world);
let state = createFlightState(world.start);
let input = createFlightInput();
let screen = 'title';
let cameraMode = 'chase';
let viewBlend = 0;
let showHelp = false;
let paused = false;
let best = 0;
let message = '';
let messageColor = '#eef6ff';
let messageAt = -100;
let time = 0;
let missionTime = 0;
let timeUp = false;

try {
  best = Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
} catch {
  best = 0;
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off: the best score then lasts this visit only.
  }
}

function announce(text) {
  status.textContent = text;
}

function showMessage(text, color = '#eef6ff') {
  message = text;
  messageColor = color;
  messageAt = time;
}

function resetMission() {
  course.reset();
  state = createFlightState(world.start);
  input = createFlightInput();
  missionTime = 0;
  timeUp = false;
  message = '';
}

// --- Input: keyboard plus a hold-to-steer mouse yoke. ---
const keys = new Set();
const mouse = { active: false, x: 0, y: 0, steer: false };

function readStick() {
  input.pitch = 0;
  input.roll = 0;
  input.yaw = 0;
  input.throttleDelta = 0;
  input.boost = false;
  if (keys.has('KeyW') || keys.has('ArrowUp')) input.pitch += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) input.pitch -= 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) input.roll -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) input.roll += 1;
  if (keys.has('KeyQ')) input.yaw -= 1;
  if (keys.has('KeyE')) input.yaw += 1;
  if (keys.has('ShiftLeft') || keys.has('ShiftRight')) input.throttleDelta += 0.55 * STEP * 60 * 0.016;
  if (keys.has('ControlLeft') || keys.has('ControlRight')) input.throttleDelta -= 0.55 * STEP * 60 * 0.016;
  if (keys.has('Space')) input.boost = true;
  if (mouse.steer) {
    const rect = canvas.getBoundingClientRect();
    const nx = (mouse.x - rect.left) / Math.max(1, rect.width) * 2 - 1;
    const ny = (mouse.y - rect.top) / Math.max(1, rect.height) * 2 - 1;
    input.roll += Math.max(-1, Math.min(1, nx * 1.1));
    input.pitch += Math.max(-1, Math.min(1, -ny * 1.1));
  }
  input.pitch = Math.max(-1, Math.min(1, input.pitch));
  input.roll = Math.max(-1, Math.min(1, input.roll));
}

function toggleCamera() {
  cameraMode = cameraMode === 'chase' ? 'cockpit' : 'chase';
  aircraft.cockpit.visible = cameraMode === 'cockpit';
  announce(cameraMode === 'cockpit' ? 'Cockpit view.' : 'Chase view.');
}

function toggleFlaps() {
  state.flaps = !state.flaps;
  state.gear = state.flaps;
  announce(state.flaps ? 'Flaps and gear down.' : 'Flaps and gear up.');
}

function togglePause() {
  if (screen !== 'play') return;
  paused = !paused;
  announce(paused ? 'Paused.' : 'Playing.');
}

function startGame() {
  audio.ensure();
  resetMission();
  screen = 'play';
  paused = false;
  announce(`Flying ${MISSIONS[missionIndex].name}.`);
}

function endGame(crashed) {
  screen = crashed ? 'over' : 'landed';
  if (course.score > best) {
    best = course.score;
    saveBest(best);
  }
  announce(crashed ? `Aircraft lost. Score ${course.score}.` : `Mission complete. Score ${course.score}.`);
}

window.addEventListener('keydown', (event) => {
  if (event.repeat) return;
  keys.add(event.code);
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) event.preventDefault();
  if (event.code === 'Enter' && (screen === 'title' || screen === 'over' || screen === 'landed')) startGame();
  else if (event.code === 'KeyR' && screen !== 'title') { resetMission(); screen = 'play'; announce('Mission reset.'); }
  else if (event.code === 'KeyC') toggleCamera();
  else if (event.code === 'KeyF') toggleFlaps();
  else if (event.code === 'KeyP' || event.code === 'Escape') togglePause();
  else if (event.code === 'KeyH') showHelp = !showHelp;
  else if (event.code === 'KeyM') audio.setMuted(!audio.muted);
  else if (event.code === 'Digit1' && screen === 'title') { missionIndex = 0; course = createCourse(scene, MISSIONS[0], world); }
  else if (event.code === 'Digit2' && screen === 'title') { missionIndex = 1; course = createCourse(scene, MISSIONS[1], world); }
  else if (event.code === 'Digit3' && screen === 'title') { missionIndex = 2; course = createCourse(scene, MISSIONS[2], world); }
});
window.addEventListener('keyup', (event) => keys.delete(event.code));
window.addEventListener('blur', () => keys.clear());

canvas.addEventListener('mousedown', (event) => {
  audio.ensure();
  mouse.active = true;
  mouse.x = event.clientX;
  mouse.y = event.clientY;
  mouse.steer = true;
  if (screen === 'title' || screen === 'over' || screen === 'landed') startGame();
});
window.addEventListener('mouseup', () => { mouse.active = false; mouse.steer = false; });
window.addEventListener('mousemove', (event) => {
  mouse.x = event.clientX;
  mouse.y = event.clientY;
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && screen === 'play') paused = true;
});

// HUD buttons: the same actions as the keys, for mouse players.
for (const [id, fn] of [
  ['btn-cam', toggleCamera],
  ['btn-flaps', toggleFlaps],
  ['btn-pause', togglePause],
  ['btn-mute', () => audio.setMuted(!audio.muted)],
]) {
  const button = document.getElementById(id);
  if (button) button.addEventListener('click', () => { audio.ensure(); fn(); });
}

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  hud.resize(w, h);
}
window.addEventListener('resize', resize);
resize();

// --- Cameras: a level chase camera that never rolls with the jet, and a
// cockpit camera that rides the airframe and looks out of the canopy. ---
const chasePos = new THREE.Vector3(0, 60, -40);
const cockpitPos = new THREE.Vector3();
const cockpitQuat = new THREE.Quaternion();
const flipY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
const pitchDown = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.15);
const tmpVec = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();

function chaseCamera(dt) {
  const forward = tmpVec.set(Math.sin(state.heading), 0, Math.cos(state.heading));
  const dist = 19 + state.speed * 0.03;
  const target = new THREE.Vector3(
    state.x - forward.x * dist,
    state.y + 5.5 + state.speed * 0.008,
    state.z - forward.z * dist,
  );
  chasePos.lerp(target, 1 - Math.exp(-dt * 4.5));
  return chasePos;
}

function cockpitCamera() {
  aircraft.group.updateMatrixWorld(true);
  cockpitPos.set(0, 0.85, 1.3).applyMatrix4(aircraft.group.matrixWorld);
  cockpitQuat.copy(aircraft.group.quaternion).multiply(flipY).multiply(pitchDown);
  return cockpitPos;
}

function updateCamera(dt) {
  const chase = chaseCamera(dt);
  const cockpit = cockpitCamera();
  const targetBlend = cameraMode === 'cockpit' ? 1 : 0;
  viewBlend += Math.max(-1, Math.min(1, targetBlend - viewBlend)) * Math.min(1, dt * CAMERA_BLEND_RATE);
  viewBlend = Math.max(0, Math.min(1, viewBlend));
  camera.position.lerpVectors(chase, cockpit, viewBlend);
  const lookChase = tmpVec.set(
    state.x + Math.sin(state.heading) * 45,
    state.y + Math.sin(state.pitch) * 45 + 4,
    state.z + Math.cos(state.heading) * 45,
  );
  camera.up.set(0, 1, 0);
  camera.lookAt(lookChase);
  if (viewBlend > 0.02) {
    const q = tmpQuat.copy(camera.quaternion);
    camera.quaternion.slerpQuaternions(q, cockpitQuat, viewBlend);
    if (viewBlend > 0.98) camera.quaternion.copy(cockpitQuat);
  }
}

// --- One physics step, its events and their sounds and messages. ---
function step() {
  readStick();
  const events = stepFlight(state, input, STEP, world, course.mission.fuelMultiplier);
  if (events & EVENT_CRASHED) {
    audio.crashed();
    endGame(true);
    return;
  }
  if (events & EVENT_LANDED) {
    audio.landed();
    const bonus = course.landBonus(state.fuel, missionTime);
    showMessage(`LANDED  +${bonus}`, '#7dffb0');
    if (course.captured >= course.total) {
      endGame(false);
      return;
    }
  }
  if (events & EVENT_TAKEOFF) showMessage('AIRBORNE', '#7dffb0');
  if (events & EVENT_LOW_FUEL) {
    showMessage('LOW FUEL', '#ff5a4a');
    audio.warn();
  }
  if (events & EVENT_TERRAIN_WARN) {
    showMessage('TERRAIN — PULL UP', '#ff5a4a');
    audio.warn();
  }
  if (!state.landed) missionTime += STEP;
  const result = course.update(new THREE.Vector3(state.x, state.y, state.z), STEP, time);
  if (result === 'captured') {
    audio.ring(course.combo);
    showMessage(`RING ${course.captured}/${course.total}  +${100 * (course.combo - 1)}`, '#37f5ff');
  } else if (result === 'missed') {
    showMessage(`RING MISSED — COMBO LOST`, '#ffb02a');
  } else if (result === 'expired') {
    showMessage('TIME UP', '#ff5a4a');
    endGame(true);
  }
}

// --- The HUD view: every number the overlay draws, assembled each frame. ---
function hudView() {
  const target = course.nextTarget();
  const radarRings = course.rings.map((ring, i) => ({
    x: ring.centre.x,
    z: ring.centre.z,
    active: i === course.activeIndex,
    done: ring.state === 'done',
  }));
  return {
    screen,
    camera: cameraMode,
    paused,
    showHelp,
    alt: Math.max(0, state.y),
    altFt: altitudeFeet(state),
    knots: speedKnots(state),
    heading: headingDegrees(state),
    pitch: state.pitch,
    roll: state.roll,
    throttle: state.throttle,
    boost: state.afterburner,
    g: state.gForce,
    fuel: state.fuel,
    gear: state.gear,
    flaps: state.flaps,
    score: course.score,
    combo: course.combo,
    ringsDone: course.captured,
    ringsMissed: course.missed,
    ringsTotal: course.total,
    missionName: course.mission.name,
    missionBrief: course.mission.brief,
    timeLeft: course.mission.timeLimit > 0 ? course.timeLeft : 0,
    lowFuel: state.fuel <= 20,
    terrainWarn: state.terrainWarned && state.verticalSpeed < 0,
    message,
    messageColor,
    messageAge: time - messageAt,
    radarRings,
    x: state.x,
    z: state.z,
    best,
    missions: MISSIONS,
    selectedMission: missionIndex,
    crashReason: state.crashReason,
    targetKind: target.kind,
  };
}

function renderFrame(dt) {
  world.update(dt, time);
  aircraft.setAttitude(state, input, time);
  aircraft.updateTrails(state);
  aircraft.updateCockpit({
    x: state.x, z: state.z, heading: state.heading, pitch: state.pitch, roll: state.roll,
    alt: Math.max(0, state.y), knots: speedKnots(state), throttle: state.throttle,
    fuel: state.fuel, g: state.gForce, boost: state.afterburner, gear: state.gear, flaps: state.flaps,
    rings: course.rings.map((ring, i) => ({ x: ring.centre.x, z: ring.centre.z, active: i === course.activeIndex, done: ring.state === 'done' })),
  });
  updateCamera(dt);
  renderer.render(scene, camera);
  hud.draw(hudView());
  audio.update(state);
}

// --- Screenshot scenes: real rules, staged deterministically. ---
function stageShot(name) {
  const random = createSeededRandom(seed);
  void random;
  course.reset();
  if (name === 'runway') {
    missionIndex = 0;
    course = createCourse(scene, MISSIONS[0], world);
    course.setStage(7, 7, 700, 8);
    state = createFlightState(world.start);
    state.landed = false;
    state.x = 0;
    state.y = 42;
    state.z = 300;
    state.heading = 0;
    state.pitch = -0.06;
    state.roll = 0;
    state.speed = 68;
    state.throttle = 0.45;
    state.gear = true;
    state.flaps = true;
    cameraMode = 'cockpit';
    viewBlend = 1;
  } else if (name === 'high') {
    missionIndex = 0;
    course = createCourse(scene, MISSIONS[0], world);
    course.setStage(2, 2, 200, 3);
    state = createFlightState(world.start);
    state.landed = false;
    state.x = 700;
    state.y = 430;
    state.z = 500;
    state.heading = 0.05;
    state.pitch = -0.04;
    state.roll = -0.28;
    state.speed = 195;
    state.throttle = 0.95;
    state.afterburner = true;
    cameraMode = 'chase';
    viewBlend = 0;
  } else if (name === 'dive') {
    missionIndex = 1;
    course = createCourse(scene, MISSIONS[1], world);
    course.setStage(3, 3, 300, 4);
    state = createFlightState(world.start);
    state.landed = false;
    state.x = 80;
    state.y = 82;
    state.z = -520;
    state.heading = 3.05;
    state.pitch = -0.14;
    state.roll = 0.85;
    state.speed = 165;
    state.throttle = 0.8;
    cameraMode = 'cockpit';
    viewBlend = 1;
  } else {
    // cover: chase view, banking through the canyon toward the rings.
    missionIndex = 0;
    course = createCourse(scene, MISSIONS[0], world);
    course.setStage(6, 6, 600, 7);
    state = createFlightState(world.start);
    state.landed = false;
    state.x = -30;
    state.y = 72;
    state.z = -420;
    state.heading = 0.06;
    state.pitch = 0.02;
    state.roll = 0.45;
    state.speed = 178;
    state.throttle = 0.9;
    state.afterburner = true;
    cameraMode = 'chase';
    viewBlend = 0;
  }
  aircraft.cockpit.visible = cameraMode === 'cockpit';
  screen = 'play';
  input = createFlightInput();
  if (cameraMode === 'chase') {
    const dist = 19 + state.speed * 0.03;
    chasePos.set(state.x - Math.sin(state.heading) * dist, state.y + 5.5 + state.speed * 0.008, state.z - Math.cos(state.heading) * dist);
  }
  let painted = 0;
  function paint() {
    time += 1 / 30;
    renderFrame(1 / 30);
    painted += 1;
    if (painted < 12) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  aircraft.cockpit.visible = false;
  let accumulator = 0;
  let last = performance.now();
  announce('Stratos Vanguard. Press Enter or click to fly.');
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    time += dt;
    if (screen === 'play' && !paused) {
      accumulator += dt;
      let guard = 0;
      while (accumulator >= STEP && guard < 8) {
        step();
        accumulator -= STEP;
        guard += 1;
        if (screen !== 'play') { accumulator = 0; break; }
      }
    } else {
      accumulator = 0;
    }
    if (screen === 'title') {
      world.update(dt, time);
      aircraft.setAttitude(state, input, time);
      updateCamera(dt);
      renderer.render(scene, camera);
      hud.draw(hudView());
    } else {
      renderFrame(dt);
    }
  }
  requestAnimationFrame(frame);
}

if (shot) stageShot(shot);
else runGame();
