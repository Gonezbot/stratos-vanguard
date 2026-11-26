// The ring course: glowing waypoint rings that guide the sortie, the scoring
// and combo, the approach to the runway, and the three missions. A ring is a
// torus with rotating chevrons; flying through the active one captures it,
// flying past it breaks the combo. The runway is the final target.
import * as THREE from 'three';

/**
 * Three sorties over the same archipelago, each with its own goal. The main
 * course runs about fourteen rings: island hopping, a canyon run, a climb
 * above the cloud layer, a descent and final-approach rings on the runway.
 * A ring entry is [x, y, z] or [x, y, z, radius] for a tighter ring.
 */
export const MISSIONS = [
  {
    id: 0,
    name: 'ARCHIPELAGO RUN',
    brief: 'Fly all 14 rings, then land on the runway.',
    fuelMultiplier: 1,
    timeLimit: 0,
    rings: [
      [0, 70, 1080], [380, 100, 1400], [720, 130, 950], [520, 95, 250],
      [130, 75, -380], [-50, 65, -720, 13], [60, 60, -450, 13], [0, 55, -120],
      [-300, 200, -600], [200, 480, -800], [600, 500, 200], [300, 220, 700],
      [0, 90, 200], [0, 45, 380],
    ],
  },
  {
    id: 1,
    name: 'CANYON SPRINT',
    brief: 'Six low rings through the canyon. Beat the 90 second clock.',
    fuelMultiplier: 1,
    timeLimit: 90,
    rings: [
      [0, 60, 500], [100, 50, -100], [-60, 48, -450, 13],
      [60, 48, -750, 13], [-40, 55, -350], [0, 45, 300],
    ],
  },
  {
    id: 2,
    name: 'FUEL WATCH',
    brief: 'Eight rings on a thirsty engine. Land with fuel to spare.',
    fuelMultiplier: 1.6,
    timeLimit: 0,
    rings: [
      [0, 70, 1080], [380, 100, 1400], [720, 130, 950], [520, 95, 250],
      [130, 75, -380], [-50, 65, -720], [0, 55, -120], [0, 45, 380],
    ],
  },
];

const RING_RADIUS = 17;
const RING_POINTS = 100;
const MISS_MARGIN = 55;
const GRADE_BONUS = { S: 400, A: 300, B: 200, C: 100 };

function makeGlowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(80,240,255,0.55)');
  g.addColorStop(0.5, 'rgba(60,180,255,0.18)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

/** Build a mission's rings into `scene`; returns the course handle. */
export function createCourse(scene, mission, world) {
  const glowTexture = makeGlowTexture();
  const start = world.start;
  // Validate every ring at generation time: lift it clear of the terrain and
  // out of any rock spire so the course is always flyable.
  const points = mission.rings.map(([x, y, z, radius]) => {
    const r = radius ?? RING_RADIUS;
    let cy = y;
    const ground = world.terrainHeight(x, z);
    if (cy - ground < r + 12) cy = ground + r + 12;
    for (let guard = 0; guard < 8 && world.obstacleAt(x, cy, z); guard += 1) cy += 16;
    return { centre: new THREE.Vector3(x, cy, z), radius: r };
  });
  const rings = points.map((point, index) => {
    const centre = point.centre;
    const radius = point.radius;
    const prev = index === 0
      ? new THREE.Vector3(start.x, start.y + 30, start.z)
      : points[index - 1].centre;
    const next = index === points.length - 1
      ? new THREE.Vector3(world.runway.x, world.runway.elevation + 20, world.runway.z)
      : points[index + 1].centre;
    const normal = next.clone().sub(prev).normalize();

    const group = new THREE.Group();
    group.position.copy(centre);
    group.lookAt(centre.clone().add(normal));
    const torus = new THREE.Mesh(
      new THREE.TorusGeometry(radius, 1.15, 10, 30),
      new THREE.MeshBasicMaterial({ color: 0x1e6f9e, transparent: true, opacity: 0.55 }),
    );
    group.add(torus);
    const chevrons = new THREE.Group();
    for (let i = 0; i < 4; i += 1) {
      const angle = (i / 4) * Math.PI * 2;
      const chevron = new THREE.Mesh(
        new THREE.ConeGeometry(2.2, 5.5, 4),
        new THREE.MeshBasicMaterial({ color: 0x37f5ff }),
      );
      chevron.position.set(Math.cos(angle) * (radius + 2.5), Math.sin(angle) * (radius + 2.5), 0);
      chevron.rotation.z = angle - Math.PI / 2;
      chevron.rotation.y = Math.PI / 2;
      chevrons.add(chevron);
    }
    group.add(chevrons);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture, transparent: true, opacity: 0.5,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    glow.scale.set(radius * 4.2, radius * 4.2, 1);
    group.add(glow);
    // Distance label above the ring, drawn once and refreshed for the active ring.
    const labelCanvas = document.createElement('canvas');
    labelCanvas.width = 256;
    labelCanvas.height = 64;
    const labelTexture = new THREE.CanvasTexture(labelCanvas);
    const label = new THREE.Sprite(new THREE.SpriteMaterial({
      map: labelTexture, transparent: true, depthWrite: false,
    }));
    label.scale.set(26, 6.5, 1);
    label.position.set(0, radius + 9, 0);
    label.visible = false;
    group.add(label);
    scene.add(group);
    return {
      centre, normal, group, torus, chevrons, glow, label, labelCanvas, labelTexture, radius,
      state: 'upcoming', fade: 0,
    };
  });

  let activeIndex = 0;
  let combo = 1;
  let maxCombo = 1;
  let score = 0;
  let captured = 0;
  let missed = 0;
  let prevSide = null;
  let timeLeft = mission.timeLimit;
  let finished = false;
  let lastRingBonus = 0;
  let lastAccuracy = 0;
  let labelTimer = 0;

  /** Redraw a ring's distance label from the aircraft's position. */
  function updateLabel(ring, pos) {
    const ctx = ring.labelCanvas.getContext('2d');
    ctx.clearRect(0, 0, 256, 64);
    ctx.font = '700 34px ui-monospace, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 7;
    ctx.strokeStyle = 'rgba(2,10,18,0.9)';
    const dist = Math.round(ring.centre.distanceTo(pos));
    const label = `${dist} m`;
    ctx.strokeText(label, 128, 32);
    ctx.fillStyle = '#37f5ff';
    ctx.fillText(label, 128, 32);
    ring.labelTexture.needsUpdate = true;
  }

  function setRingVisual(ring, time) {
    if (ring.state === 'active') {
      ring.torus.material.color.setHex(0x37f5ff);
      ring.torus.material.opacity = 0.95;
      const pulse = 1 + 0.07 * Math.sin(time * 4);
      ring.group.scale.setScalar(pulse);
      ring.glow.material.opacity = 0.55 + 0.2 * Math.sin(time * 4);
      ring.chevrons.visible = true;
      ring.chevrons.rotation.z += 0.012;
      ring.label.visible = true;
    } else if (ring.state === 'upcoming') {
      ring.torus.material.color.setHex(0x1e6f9e);
      ring.torus.material.opacity = 0.5;
      ring.group.scale.setScalar(1);
      ring.glow.material.opacity = 0.22;
      ring.chevrons.visible = true;
      ring.chevrons.rotation.z += 0.006;
      ring.label.visible = false;
    } else if (ring.state === 'done') {
      ring.fade += 0.02;
      ring.torus.material.color.setHex(0xffd24a);
      ring.torus.material.opacity = Math.max(0, 0.95 - ring.fade);
      ring.group.scale.setScalar(1 + ring.fade * 1.6);
      ring.glow.material.opacity = Math.max(0, 0.6 - ring.fade);
      ring.chevrons.visible = false;
      if (ring.fade >= 1) ring.group.visible = false;
    } else {
      ring.torus.material.color.setHex(0xff4a3a);
      ring.torus.material.opacity = 0.4;
      ring.glow.material.opacity = 0.1;
      ring.chevrons.visible = false;
      ring.label.visible = false;
    }
  }

  return {
    mission,
    rings,
    /** Points, combo, rings captured and missed so far. */
    get score() { return score; },
    get combo() { return combo; },
    get maxCombo() { return maxCombo; },
    get captured() { return captured; },
    get missed() { return missed; },
    get total() { return rings.length; },
    get finished() { return finished; },
    get timeLeft() { return timeLeft; },
    get activeIndex() { return activeIndex; },
    get lastRingBonus() { return lastRingBonus; },
    get lastAccuracy() { return lastAccuracy; },
    /** The next ring to fly through, or null once the course is done. */
    nextRing() {
      return activeIndex < rings.length ? rings[activeIndex] : null;
    },
    /** Metres to the next ring, or to the runway once the rings are done. */
    distanceToTarget(pos) {
      const target = this.nextTarget();
      return Math.round(target.position.distanceTo(pos));
    },
    /** The runway is the target once the rings are done. */
    nextTarget() {
      const ring = this.nextRing();
      if (ring) return { kind: 'ring', position: ring.centre };
      return { kind: 'runway', position: new THREE.Vector3(world.runway.x, world.runway.elevation + 10, world.runway.z) };
    },
    /** Where a crash respawns the jet: just behind the last captured ring. */
    respawnPoint() {
      if (captured <= 0) return { x: start.x, y: start.y + 60, z: start.z, heading: start.heading };
      const ring = rings[Math.min(captured - 1, rings.length - 1)];
      const prev = captured - 2 >= 0 ? rings[captured - 2].centre : new THREE.Vector3(start.x, start.y + 30, start.z);
      const dir = ring.centre.clone().sub(prev).normalize();
      const pos = ring.centre.clone().addScaledVector(dir, -70);
      return { x: pos.x, y: Math.max(pos.y, world.terrainHeight(pos.x, pos.z) + 40), z: pos.z, heading: Math.atan2(dir.x, dir.z) };
    },
    /** Add the landing bonus; returns the points earned. */
    landBonus(grade, fuel, timeUsed) {
      let bonus = 500 + Math.round(fuel) * 5 + (GRADE_BONUS[grade] ?? 100);
      if (mission.timeLimit > 0) bonus += Math.max(0, Math.round(timeLeft)) * 10;
      if (mission.id === 2) bonus += Math.round(fuel) * 5;
      score += bonus;
      finished = true;
      return bonus;
    },
    /** Mark the course failed (time up): the score stands, the sortie ends. */
    expire() {
      finished = true;
    },
    /** A crash costs points and the combo: called when the jet respawns. */
    applyCrashPenalty(points) {
      score = Math.max(0, score - points);
      combo = 1;
    },
    reset() {
      activeIndex = 0;
      combo = 1;
      maxCombo = 1;
      score = 0;
      captured = 0;
      missed = 0;
      prevSide = null;
      timeLeft = mission.timeLimit;
      finished = false;
      lastRingBonus = 0;
      lastAccuracy = 0;
      for (let i = 0; i < rings.length; i += 1) {
        rings[i].state = i === 0 ? 'active' : 'upcoming';
        rings[i].fade = 0;
        rings[i].group.visible = true;
        rings[i].group.scale.setScalar(1);
        rings[i].label.visible = i === 0;
      }
    },
    /** Stage a deterministic pose for a screenshot: mark earlier rings done
        and set the score and combo so the HUD reads sensibly. */
    setStage(index, capturedValue, scoreValue, comboValue) {
      activeIndex = Math.max(0, Math.min(rings.length - 1, index));
      for (let i = 0; i < rings.length; i += 1) {
        rings[i].state = i < activeIndex ? 'done' : 'upcoming';
        rings[i].fade = 0;
        rings[i].group.visible = true;
        rings[i].group.scale.setScalar(1);
        rings[i].label.visible = i === activeIndex;
      }
      rings[activeIndex].state = 'active';
      captured = capturedValue;
      score = scoreValue;
      combo = comboValue;
      maxCombo = Math.max(maxCombo, comboValue);
    },
    /** Mark the whole course done for a results shot: every ring captured. */
    completeAll(scoreValue, comboValue) {
      for (let i = 0; i < rings.length; i += 1) {
        rings[i].state = 'done';
        rings[i].fade = 1;
        rings[i].group.visible = false;
        rings[i].label.visible = false;
      }
      activeIndex = rings.length;
      captured = rings.length;
      score = scoreValue;
      combo = comboValue;
      maxCombo = Math.max(maxCombo, comboValue);
      finished = true;
    },
    /**
     * Check the plane against the active ring. `pos` is the plane's current
     * position, `dt` the step. Returns 'captured', 'missed' or ''.
     */
    update(pos, dt, time) {
      if (mission.timeLimit > 0 && !finished) {
        timeLeft -= dt;
        if (timeLeft <= 0) {
          timeLeft = 0;
          this.expire();
          return 'expired';
        }
      }
      const ring = this.nextRing();
      if (!ring) return '';
      if (ring.state === 'upcoming') ring.state = 'active';
      // Refresh the active ring's distance label a few times a second.
      labelTimer += dt;
      if (labelTimer > 0.25) {
        labelTimer = 0;
        updateLabel(ring, pos);
      }
      const toPlane = pos.clone().sub(ring.centre);
      const side = Math.sign(toPlane.dot(ring.normal));
      if (prevSide !== null && side !== 0 && side !== prevSide) {
        const radial = toPlane.clone().addScaledVector(ring.normal, -toPlane.dot(ring.normal)).length();
        if (radial < ring.radius - 1) {
          ring.state = 'done';
          captured += 1;
          lastAccuracy = Math.max(0, 1 - radial / ring.radius);
          lastRingBonus = Math.round((RING_POINTS + 50 * lastAccuracy) * combo);
          score += lastRingBonus;
          combo += 1;
          if (combo > maxCombo) maxCombo = combo;
          activeIndex += 1;
          prevSide = side;
          return 'captured';
        }
        if (radial < ring.radius + MISS_MARGIN) {
          ring.state = 'missed';
          missed += 1;
          combo = 1;
          lastAccuracy = 0;
          lastRingBonus = 0;
          activeIndex += 1;
          prevSide = side;
          return 'missed';
        }
      }
      prevSide = side;
      for (const r of rings) setRingVisual(r, time);
      return '';
    },
  };
}
