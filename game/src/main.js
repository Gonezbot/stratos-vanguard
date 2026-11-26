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
const CRASH_RESPAWN_SECONDS = 2;
const CRASH_PENALTY = 150;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);
const testMode = params.get('test') === '1';

const canvas = document.getElementById('game');
const hudCanvas = document.getElementById('hud');
const status = document.getElementById('status');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
} catch (error) {
  status.textContent = 'Stratos Vanguard needs WebGL to fly. This browser or device has no WebGL, so the game cannot start.';
  const note = document.createElement('p');
  note.className = 'noscript';
  note.textContent = 'Stratos Vanguard needs WebGL to fly. Please open it in a desktop browser with WebGL enabled.';
  document.body.appendChild(note);
  throw error;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
canvas.addEventListener('webglcontextlost', (event) => {
  event.preventDefault();
  status.textContent = 'The graphics context was lost. Reload the page to fly again.';
});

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
let invertPitch = false;
let best = 0;
let message = '';
let messageColor = '#eef6ff';
let messageAt = -100;
let time = 0;
let missionTime = 0;
let timeUp = false;
let crashTimer = -1;
let crashFlash = -100;
let landingGrade = '';
let timeOfDay = 'golden';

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
  crashTimer = -1;
  landingGrade = '';
}

/** Put the jet back at the last captured ring after a crash, with a penalty. */
function respawnAfterCrash() {
  const point = course.respawnPoint();
  const reason = state.crashReason;
  state = createFlightState(world.start);
  state.landed = false;
  state.x = point.x;
  state.y = point.y;
  state.z = point.z;
  state.heading = point.heading;
  state.speed = 120;
  state.throttle = 0.7;
  state.fuel = 100;
  input = createFlightInput();
  course.applyCrashPenalty(CRASH_PENALTY);
  crashTimer = -1;
  showMessage(`RESPAWNED  -${CRASH_PENALTY}`, '#ffb02a');
  announce(`Crashed: ${reason}. Respawned at the last ring.`);
}

// --- Input: keyboard plus a hold-to-steer mouse yoke. ---
// Physical key codes (event.code), never event.key: with Shift held, key
// turns 'w' into 'W' and pitch would stop responding, and code stays usable
// on AZERTY layouts. Never Ctrl: Ctrl+W closes the tab and pages cannot
// block it.
const keys = new Set();
const mouse = { active: false, x: 0, y: 0, steer: false };
let wheelDelta = 0;

function readStick() {
  input.pitch = 0;
  input.roll = 0;
  input.yaw = 0;
  input.throttleDelta = 0;
  input.boost = false;
  // Stick convention: W / Up pushes the nose down, S / Down pulls it up.
  if (keys.has('KeyW') || keys.has('ArrowUp')) input.pitch -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) input.pitch += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) input.roll -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) input.roll += 1;
  if (keys.has('KeyQ')) input.yaw -= 1;
  if (keys.has('KeyE')) input.yaw += 1;
  if (keys.has('ShiftLeft') || keys.has('ShiftRight')) input.throttleDelta += 0.55 * STEP * 60 * 0.016;
  if (keys.has('KeyZ')) input.throttleDelta -= 0.55 * STEP * 60 * 0.016;
  if (wheelDelta !== 0) {
    input.throttleDelta += wheelDelta * 0.0022;
    wheelDelta = 0;
  }
  if (keys.has('Space')) input.boost = true;
  if (mouse.steer) {
    const rect = canvas.getBoundingClientRect();
    const nx = (mouse.x - rect.left) / Math.max(1, rect.width) * 2 - 1;
    const ny = (mouse.y - rect.top) / Math.max(1, rect.height) * 2 - 1;
    input.roll += Math.max(-1, Math.min(1, nx * 1.1));
    // Stick: drag down (pull) raises the nose, drag up lowers it.
    input.pitch += Math.max(-1, Math.min(1, ny * 1.1));
  }
  if (invertPitch) input.pitch = -input.pitch;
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
  audio.clunk();
  announce(state.flaps ? 'Flaps down.' : 'Flaps up.');
}

function toggleGear() {
  state.gear = !state.gear;
  audio.clunk();
  announce(state.gear ? 'Gear down.' : 'Gear up.');
}

function toggleTimeOfDay() {
  timeOfDay = world.cycleTimeOfDay();
  renderer.toneMappingExposure = timeOfDay === 'dusk' ? 1.0 : timeOfDay === 'midday' ? 1.0 : 1.05;
  showMessage(`TIME OF DAY — ${timeOfDay.toUpperCase()}`, '#37f5ff');
  announce(`Time of day: ${timeOfDay}.`);
}

function toggleInvert() {
  invertPitch = !invertPitch;
  announce(invertPitch ? 'Pitch inverted.' : 'Pitch normal.');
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
  else if (event.code === 'KeyG') toggleGear();
  else if (event.code === 'KeyT') toggleTimeOfDay();
  else if (event.code === 'KeyI') toggleInvert();
  else if (event.code === 'KeyP' || event.code === 'Escape') togglePause();
  else if (event.code === 'KeyH') showHelp = !showHelp;
  else if (event.code === 'KeyM') audio.setMuted(!audio.muted);
  else if (event.code === 'Digit1' && screen === 'title') { missionIndex = 0; course = createCourse(scene, MISSIONS[0], world); }
  else if (event.code === 'Digit2' && screen === 'title') { missionIndex = 1; course = createCourse(scene, MISSIONS[1], world); }
  else if (event.code === 'Digit3' && screen === 'title') { missionIndex = 2; course = createCourse(scene, MISSIONS[2], world); }
});
window.addEventListener('keyup', (event) => keys.delete(event.code));
window.addEventListener('blur', () => keys.clear());
window.addEventListener('wheel', (event) => {
  wheelDelta += event.deltaY < 0 ? 1 : -1;
}, { passive: true });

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
  ['btn-gear', toggleGear],
  ['btn-time', toggleTimeOfDay],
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
const pitchDown = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.18);
const tmpVec = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
let currentFov = 68;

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
  cockpitPos.set(0, 1.05, 1.15).applyMatrix4(aircraft.group.matrixWorld);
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
  } else {
    // Chase view: the camera banks a little with the jet and the field of
    // view widens with speed.
    camera.rotateZ(-state.roll * 0.35);
  }
  const wantFov = 68 + Math.max(0, Math.min(1, (state.speed - 60) / 150)) * 10;
  if (Math.abs(wantFov - currentFov) > 0.1) {
    currentFov = wantFov;
    camera.fov = currentFov;
    camera.updateProjectionMatrix();
  }
}

// --- One physics step, its events and their sounds and messages. ---
function step() {
  readStick();
  // A crash freezes the jet for two seconds, then respawns at the last ring.
  if (crashTimer >= 0) {
    crashTimer -= STEP;
    if (crashTimer < 0) respawnAfterCrash();
    return;
  }
  const events = stepFlight(state, input, STEP, world, course.mission.fuelMultiplier);
  if (events & EVENT_CRASHED) {
    audio.crashed();
    crashTimer = CRASH_RESPAWN_SECONDS;
    crashFlash = time;
    showMessage(`CRASH — ${state.crashReason.toUpperCase()}`, '#ff5a4a');
    announce(`Crashed: ${state.crashReason}. Respawning.`);
    return;
  }
  if (events & EVENT_LANDED) {
    audio.landed();
    landingGrade = state.lastLanding ? state.lastLanding.grade : 'C';
    const bonus = course.landBonus(landingGrade, state.fuel, missionTime);
    showMessage(`LANDED  GRADE ${landingGrade}  +${bonus}`, '#7dffb0');
    if (course.captured >= course.total) {
      endGame(false);
      return;
    }
  }
  if (events & EVENT_TAKEOFF) showMessage('AIRBORNE', '#7dffb0');
  if (events & EVENT_STALL) audio.stall();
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
    showMessage(`RING ${course.captured}/${course.total}  +${course.lastRingBonus}`, '#37f5ff');
  } else if (result === 'missed') {
    showMessage(`RING MISSED — COMBO LOST`, '#ffb02a');
  } else if (result === 'expired') {
    showMessage('TIME UP', '#ff5a4a');
    state.crashReason = 'Out of time';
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
  // Project the next target to the screen for the guide arrow.
  const projected = new THREE.Vector3(target.position.x, target.position.y, target.position.z).project(camera);
  const targetX = (projected.x * 0.5 + 0.5) * window.innerWidth;
  const targetY = (-projected.y * 0.5 + 0.5) * window.innerHeight;
  const targetVisible = projected.z < 1 && targetX >= 0 && targetX <= window.innerWidth && targetY >= 0 && targetY <= window.innerHeight;
  return {
    screen,
    camera: cameraMode,
    paused,
    showHelp,
    alt: Math.max(0, state.y),
    altFt: altitudeFeet(state),
    verticalSpeed: state.verticalSpeed,
    knots: speedKnots(state),
    heading: headingDegrees(state),
    pitch: state.pitch,
    roll: state.roll,
    throttle: state.throttle,
    boost: state.afterburner,
    boostEnergy: state.boostEnergy,
    g: state.gForce,
    fuel: state.fuel,
    gear: state.gear,
    flaps: state.flaps,
    score: course.score,
    combo: course.combo,
    maxCombo: course.maxCombo,
    ringsDone: course.captured,
    ringsMissed: course.missed,
    ringsTotal: course.total,
    missionName: course.mission.name,
    missionBrief: course.mission.brief,
    missionTime,
    landingGrade,
    timeLeft: course.mission.timeLimit > 0 ? course.timeLeft : 0,
    lowFuel: state.fuel <= 20,
    terrainWarn: state.terrainWarned && state.verticalSpeed < 0,
    message,
    messageColor,
    messageAge: time - messageAt,
    crashFlash: crashTimer >= 0 ? Math.max(0, 1 - (time - crashFlash) / 0.6) : 0,
    timeOfDay,
    radarRings,
    x: state.x,
    z: state.z,
    best,
    missions: MISSIONS,
    selectedMission: missionIndex,
    crashReason: state.crashReason,
    targetKind: target.kind,
    targetX,
    targetY,
    targetVisible,
    targetDist: course.distanceToTarget(new THREE.Vector3(state.x, state.y, state.z)),
  };
}

function renderFrame(dt) {
  world.update(dt, time);
  world.setPapiFrom(state.x, state.y, state.z);
  aircraft.setAttitude(state, input, time);
  aircraft.updateTrails(state);
  aircraft.updateCockpit({
    x: state.x, z: state.z, heading: state.heading, pitch: state.pitch, roll: state.roll,
    alt: Math.max(0, state.y), knots: speedKnots(state), throttle: state.throttle,
    fuel: state.fuel, g: state.gForce, boost: state.afterburner, boostEnergy: state.boostEnergy,
    gear: state.gear, flaps: state.flaps,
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
  // Shot 2 — dusk, cockpit, on final approach: the last ring sits on the
  // glide path to the runway, gear down, PAPI two white / two red.
  if (name === '2' || name === 'runway') {
    world.setTimeOfDay('dusk');
    timeOfDay = 'dusk';
    missionIndex = 0;
    course.setStage(13, 13, 1950, 6);
    state = createFlightState(world.start);
    state.landed = false;
    state.x = 0;
    state.y = 23.3;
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
  } else if (name === '3' || name === 'high') {
    // Shot 3 — midday, chase, above the cloud layer over the archipelago.
    world.setTimeOfDay('midday');
    timeOfDay = 'midday';
    missionIndex = 0;
    course.setStage(10, 10, 1250, 4);
    state = createFlightState(world.start);
    state.landed = false;
    state.x = 519;
    state.y = 540;
    state.z = 259;
    state.heading = 2.2;
    state.pitch = -0.04;
    state.roll = -0.28;
    state.speed = 195;
    state.throttle = 0.95;
    state.afterburner = true;
    cameraMode = 'chase';
    viewBlend = 0;
  } else if (name === '4' || name === 'touchdown') {
    // Shot 4 — golden hour, chase, just after touchdown: the mission is
    // complete and the results panel is up with an S landing grade.
    world.setTimeOfDay('golden');
    timeOfDay = 'golden';
    missionIndex = 0;
    course.completeAll(2450, 8);
    state = createFlightState(world.start);
    state.landed = true;
    state.x = 0;
    state.y = 17.5;
    state.z = 600;
    state.heading = 0;
    state.pitch = 0;
    state.roll = 0;
    state.speed = 18;
    state.throttle = 0;
    state.gear = true;
    state.flaps = true;
    state.lastLanding = { grade: 'S', sink: 0.9, offset: 3, zone: 0.2 };
    landingGrade = 'S';
    missionTime = 268;
    cameraMode = 'chase';
    viewBlend = 0;
    screen = 'landed';
    if (course.score > best) best = course.score;
  } else {
    // Shot 1 — cover: golden hour, chase, banking through the canyon rings.
    world.setTimeOfDay('golden');
    timeOfDay = 'golden';
    missionIndex = 0;
    course.setStage(5, 5, 550, 3);
    state = createFlightState(world.start);
    state.landed = false;
    state.x = -40;
    state.y = 70;
    state.z = -600;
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
  if (screen !== 'landed') screen = 'play';
  input = createFlightInput();
  if (cameraMode === 'chase') {
    const dist = 19 + state.speed * 0.03;
    chasePos.set(state.x - Math.sin(state.heading) * dist, state.y + 5.5 + state.speed * 0.008, state.z - Math.cos(state.heading) * dist);
  }
  let painted = 0;
  function paint() {
    time += 1 / 30;
    // Refresh the course (ring distance labels) so staged shots never show
    // a stale label; the jet does not move here, so nothing is captured.
    course.update(new THREE.Vector3(state.x, state.y, state.z), 1 / 30, time);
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

/** Test hooks for the smoke test (?test=1): state, input and actions. */
window.__game = {
  get state() { return state; },
  get course() { return course; },
  get screen() { return screen; },
  get crashTimer() { return crashTimer; },
  get input() { return input; },
  setInput(next) { Object.assign(input, next); },
  start() { startGame(); },
  reset() { resetMission(); screen = 'play'; },
  setCamera(mode) { cameraMode = mode; viewBlend = mode === 'cockpit' ? 1 : 0; },
  step() { step(); },
  update() { update(); },
  setState(next) { Object.assign(state, next); },
  setCourseStage(index, capturedValue, scoreValue, comboValue) {
    course.setStage(index, capturedValue, scoreValue, comboValue);
  },
};

if (shot) stageShot(shot);
else runGame();
