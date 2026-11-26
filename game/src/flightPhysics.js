// Flight model for STRATOS VANGUARD: a small delta-wing interceptor.
// Pure logic, no rendering: position, attitude, speed, throttle, fuel, lift and
// stall, banked turns, ground / obstacle / water impact and runway landings.
// Units are metres, metres per second and radians. Heading 0 is +Z (north);
// heading grows clockwise, so +X is east. Pitch positive is nose up.
export const STEP = 1 / 120;

export const EVENT_NONE = 0;
export const EVENT_CRASHED = 1 << 0;
export const EVENT_LANDED = 1 << 1;
export const EVENT_TAKEOFF = 1 << 2;
export const EVENT_LOW_FUEL = 1 << 3;
export const EVENT_TERRAIN_WARN = 1 << 4;
export const EVENT_STALL = 1 << 5;
export const EVENT_REFUELLED = 1 << 6;

const GRAVITY = 9.81;
const STALL_SPEED = 58;
const MIN_FLY_SPEED = 42;
const CRUISE_SPEED = 150;
const BOOST_SPEED = 212;
const MAX_BANK = 1.15;
const MAX_PITCH = 0.55;
const ROLL_RATE = 2.6;
const PITCH_RATE = 1.5;
const TURN_AUTHORITY = 1.0;
const LAND_MAX_SPEED = 72;
const LAND_MAX_SINK = 3;
const ROTATE_SPEED = 62;
const FUEL_DRAIN = 0.55;
const BOOST_DRAIN = 1.35;
const BOOST_RECHARGE = 22;
const GROUND_CLEARANCE = 2.2;

/**
 * Grade a touchdown from sink rate, centreline offset and touchdown zone.
 * S needs a gentle, centred touchdown in the first third of the runway.
 */
export function gradeLanding(sinkRate, centreOffset, zoneFraction) {
  const sink = Math.abs(sinkRate);
  if (sink <= 1.2 && centreOffset <= 4 && zoneFraction <= 0.34) return 'S';
  if (sink <= 2 && centreOffset <= 8 && zoneFraction <= 0.5) return 'A';
  if (sink <= 2.8 && centreOffset <= 14) return 'B';
  return 'C';
}

/** A fresh aircraft state, sitting on the runway threshold ready to roll. */
export function createFlightState(start) {
  return {
    x: start.x,
    y: start.y,
    z: start.z,
    heading: start.heading,
    pitch: 0,
    roll: 0,
    speed: 0,
    throttle: 0,
    afterburner: false,
    boostEnergy: 100,
    flaps: false,
    gear: true,
    fuel: 100,
    gForce: 1,
    verticalSpeed: 0,
    crashed: false,
    landed: true,
    crashReason: '',
    lowFuelWarned: false,
    terrainWarned: false,
    stalled: false,
    lastLanding: null,
  };
}

/** Pilot inputs for one step: pitch/roll/yaw in -1..1, throttleDelta, boost flag. */
export function createFlightInput() {
  return { pitch: 0, roll: 0, yaw: 0, throttleDelta: 0, boost: false };
}

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function lerpAngle(a, b, t) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

/**
 * Advance the aircraft one fixed step. `world` supplies terrainHeight(x, z),
 * obstacleAt(x, y, z) (a spire hit or null) and runwayAt(x, z) (a runway rect or
 * null). Returns an event bitmask. The caller reads state.crashed / state.landed.
 */
export function stepFlight(state, input, dt, world, fuelMultiplier) {
  if (state.crashed) return EVENT_NONE;
  let events = EVENT_NONE;

  // Throttle: the lever moves in steps, the engine answers smoothly.
  state.throttle = clamp(state.throttle + input.throttleDelta, 0, 1);
  // Afterburner: a boost meter that drains while lit and recharges when off.
  const wantBoost = input.boost && state.fuel > 0 && state.throttle > 0.55 && state.boostEnergy > 0;
  state.afterburner = wantBoost;
  if (wantBoost) state.boostEnergy = Math.max(0, state.boostEnergy - 34 * dt);
  else state.boostEnergy = Math.min(100, state.boostEnergy + BOOST_RECHARGE * dt);

  // Target speed from the lever; flaps and gear drag, boost pushes past cruise.
  let target = MIN_FLY_SPEED + state.throttle * (CRUISE_SPEED - MIN_FLY_SPEED);
  if (state.afterburner) target = BOOST_SPEED;
  if (state.flaps) target *= 0.82;
  if (state.gear && !state.landed) target *= 0.9;
  if (state.fuel <= 0) target = MIN_FLY_SPEED;
  // On the ground the jet rolls: no minimum flying speed, so cutting the
  // throttle stops it and opening it up builds takeoff speed.
  if (state.landed) target = state.throttle * CRUISE_SPEED;
  const accel = target > state.speed ? (state.afterburner ? 26 : 14) : 20;
  state.speed += clamp(target - state.speed, -accel * dt, accel * dt);

  // Stall: below the wing's flying speed the nose drops and controls go mushy.
  const speedRatio = clamp(state.speed / STALL_SPEED, 0, 1);
  state.stalled = state.speed < STALL_SPEED && !state.landed;
  const authority = state.landed ? 0 : 0.35 + 0.65 * speedRatio;

  // Attitude: roll and pitch chase the stick, rate limited, authority by speed.
  const wantRoll = input.roll * MAX_BANK * (state.flaps ? 0.8 : 1);
  const wantPitch = input.pitch * MAX_PITCH;
  state.roll += clamp(wantRoll - state.roll, -ROLL_RATE * authority * dt, ROLL_RATE * authority * dt);
  state.pitch += clamp(wantPitch - state.pitch, -PITCH_RATE * authority * dt, PITCH_RATE * authority * dt);
  if (state.stalled) state.pitch -= 0.9 * dt;
  state.pitch = clamp(state.pitch, -0.7, 0.7);
  state.roll = clamp(state.roll, -MAX_BANK, MAX_BANK);

  // Banked turn: a banked wing turns the nose, faster when slow and steep.
  const turnRate = (GRAVITY * Math.tan(state.roll)) / Math.max(state.speed, 40);
  state.heading += turnRate * TURN_AUTHORITY * dt + input.yaw * 0.35 * authority * dt;

  // Lift: climbing costs speed, banking bleeds lift, a stall sinks the nose.
  const climbFactor = Math.cos(state.roll) * (state.stalled ? 0.25 : 1);
  state.verticalSpeed = state.speed * Math.sin(state.pitch) * climbFactor;
  if (state.stalled) state.verticalSpeed -= 14 * dt * 60 * 0.016;

  // G-force: bank plus pitch rate, the number the HUD shows and the pilot feels.
  const targetG = 1 + Math.abs(Math.tan(state.roll)) * 0.9 + Math.abs(input.pitch) * 0.7 * speedRatio;
  state.gForce += (targetG - state.gForce) * Math.min(1, dt * 6);

  // Fuel: the lever burns it, the burner drinks it; empty means gliding only.
  const drain = (state.throttle * FUEL_DRAIN + (state.afterburner ? BOOST_DRAIN : 0)) * fuelMultiplier;
  state.fuel = Math.max(0, state.fuel - drain * dt);
  if (state.fuel <= 20 && !state.lowFuelWarned) {
    state.lowFuelWarned = true;
    events |= EVENT_LOW_FUEL;
  }

  // Rolling on the ground: the runway lets the jet taxi, roll and rotate.
  if (state.landed) {
    state.y = world.runwayElevation(state.x, state.z);
    state.pitch = 0;
    state.roll = 0;
    if (state.throttle > 0.5 && state.speed > ROTATE_SPEED && input.pitch > 0.25) {
      state.landed = false;
      state.y += 1;
      events |= EVENT_TAKEOFF;
    }
    state.x += Math.sin(state.heading) * state.speed * dt;
    state.z += Math.cos(state.heading) * state.speed * dt;
    // A jet rolling to a stop snaps to zero; one opening the throttle keeps
    // building speed, so only stop it when the target speed is also near zero.
    if (state.speed < 4 && target <= 4) state.speed = 0;
    return events;
  }

  // Airborne: move along the velocity vector.
  state.x += Math.sin(state.heading) * Math.cos(state.pitch) * state.speed * dt;
  state.z += Math.cos(state.heading) * Math.cos(state.pitch) * state.speed * dt;
  state.y += state.verticalSpeed * dt;

  // Terrain and water: the ground is unforgiving except on the runway, slow,
  // gentle and with the gear down.
  const groundY = world.terrainHeight(state.x, state.z);
  const clearance = state.y - groundY;
  if (clearance < 34 && !state.terrainWarned && state.verticalSpeed < 0) {
    state.terrainWarned = true;
    events |= EVENT_TERRAIN_WARN;
  }
  if (clearance > 60) state.terrainWarned = false;
  if (state.stalled && !(events & EVENT_STALL)) events |= EVENT_STALL;

  const runway = world.runwayAt(state.x, state.z);
  if (state.y <= groundY + GROUND_CLEARANCE) {
    if (runway) {
      const centreOffset = Math.abs(state.x - runway.x);
      const zoneFraction = (state.z - (runway.z - runway.length / 2)) / runway.length;
      const sink = Math.max(0, -state.verticalSpeed);
      if (state.gear && state.speed <= LAND_MAX_SPEED && state.verticalSpeed > -LAND_MAX_SINK) {
        state.landed = true;
        state.y = groundY;
        state.pitch = 0;
        state.roll = 0;
        state.fuel = 100;
        state.lowFuelWarned = false;
        state.lastLanding = { grade: gradeLanding(sink, centreOffset, zoneFraction), sink, offset: centreOffset, zone: zoneFraction };
        events |= EVENT_LANDED | EVENT_REFUELLED;
        return events;
      }
      state.crashed = true;
      state.crashReason = state.gear ? 'Hard landing' : 'Landed with the gear up';
      state.y = groundY + GROUND_CLEARANCE;
      return events | EVENT_CRASHED;
    }
    state.crashed = true;
    state.crashReason = groundY <= 0.5 ? 'Ditched in the sea' : 'Terrain impact';
    state.y = groundY + GROUND_CLEARANCE;
    return events | EVENT_CRASHED;
  }

  // Rock spires: a canyon wall is a wall.
  const spire = world.obstacleAt(state.x, state.y, state.z);
  if (spire) {
    state.crashed = true;
    state.crashReason = 'Struck a rock spire';
    return events | EVENT_CRASHED;
  }
  return events;
}

/** Heading in degrees, 0..360, for the HUD compass tape. */
export function headingDegrees(state) {
  const deg = ((state.heading * 180) / Math.PI) % 360;
  return deg < 0 ? deg + 360 : deg;
}

/** Airspeed in knots, for the HUD speed tape. */
export function speedKnots(state) {
  return state.speed * 1.94384;
}

/** Altitude in feet, for the HUD altitude tape. */
export function altitudeFeet(state) {
  return state.y * 3.28084;
}
