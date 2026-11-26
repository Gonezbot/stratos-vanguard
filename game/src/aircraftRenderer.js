// The interceptor: a twin-tail delta-wing jet built from primitives, with
// articulated ailerons and elevators, glowing afterburners, nav strobes,
// wingtip condensation trails, and a live cockpit with three MFD screens.
// The mesh faces +Z; main.js sets position and rotation (order YXZ) from the
// flight state: rotation.y = heading, rotation.x = -pitch, rotation.z = -roll.
import * as THREE from 'three';

const TRAIL_POINTS = 42;

function makeGlowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,220,150,1)');
  g.addColorStop(0.35, 'rgba(255,140,40,0.75)');
  g.addColorStop(1, 'rgba(255,80,10,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

function makeReticleTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 256, 160);
  ctx.strokeStyle = 'rgba(120,255,220,0.85)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(128, 80, 34, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(128, 80 - 52);
  ctx.lineTo(128, 80 - 38);
  ctx.moveTo(128, 80 + 38);
  ctx.lineTo(128, 80 + 52);
  ctx.moveTo(128 - 52, 80);
  ctx.lineTo(128 - 38, 80);
  ctx.moveTo(128 + 38, 80);
  ctx.lineTo(128 + 52, 80);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(128 - 10, 80 + 46);
  ctx.lineTo(128, 80 + 58);
  ctx.lineTo(128 + 10, 80 + 46);
  ctx.stroke();
  return new THREE.CanvasTexture(canvas);
}

/** Build the aircraft into `scene`; returns the control handle. */
export function createAircraft(scene) {
  const group = new THREE.Group();
  group.rotation.order = 'YXZ';
  scene.add(group);

  const hullMat = new THREE.MeshStandardMaterial({ color: 0xb8c4cc, metalness: 0.55, roughness: 0.38 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x2a3138, metalness: 0.6, roughness: 0.45 });
  const accentMat = new THREE.MeshStandardMaterial({ color: 0x1e6f8e, metalness: 0.5, roughness: 0.4 });
  const glassMat = new THREE.MeshPhongMaterial({ color: 0x0a1e2e, shininess: 220, specular: 0x99ddff, transparent: true, opacity: 0.94 });

  // Fuselage: a tapered body with a pointed nose and a glass canopy.
  const fuselage = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.92, 8.6, 12), hullMat);
  fuselage.rotation.x = Math.PI / 2;
  fuselage.position.z = 0.2;
  group.add(fuselage);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.55, 2.6, 12), hullMat);
  nose.rotation.x = Math.PI / 2;
  nose.position.z = 5.8;
  group.add(nose);
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.72, 14, 10), glassMat);
  canopy.scale.set(0.82, 0.62, 1.9);
  canopy.position.set(0, 0.78, 2.1);
  group.add(canopy);
  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.34, 4.4), darkMat);
  spine.position.set(0, 0.62, -1.6);
  group.add(spine);

  // Delta wing: a swept planform extruded thin, with a darker tip stripe.
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 3.6);
  wingShape.lineTo(5.6, -1.0);
  wingShape.lineTo(5.6, -3.6);
  wingShape.lineTo(-5.6, -3.6);
  wingShape.lineTo(-5.6, -1.0);
  wingShape.closePath();
  const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 0.16, bevelEnabled: false });
  wingGeo.rotateX(-Math.PI / 2);
  const wing = new THREE.Mesh(wingGeo, hullMat);
  wing.position.set(0, -0.12, 0.4);
  group.add(wing);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(11.0, 0.05, 0.5), accentMat);
  stripe.position.set(0, 0.06, -3.0);
  group.add(stripe);

  // Twin tails, canted out, and a small ventral fin.
  const finGeo = new THREE.BoxGeometry(0.14, 2.5, 2.1);
  for (const side of [-1, 1]) {
    const fin = new THREE.Mesh(finGeo, hullMat);
    fin.position.set(side * 1.05, 1.05, -3.7);
    fin.rotation.x = -0.42;
    fin.rotation.z = -side * 0.3;
    group.add(fin);
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.5, 1.4), accentMat);
    tip.position.set(side * 1.22, 2.05, -4.15);
    tip.rotation.x = -0.42;
    tip.rotation.z = -side * 0.3;
    group.add(tip);
  }
  const ventral = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.1, 1.6), darkMat);
  ventral.position.set(0, -0.95, -3.9);
  ventral.rotation.x = 0.25;
  group.add(ventral);

  // Side intakes.
  for (const side of [-1, 1]) {
    const intake = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.9, 2.4), darkMat);
    intake.position.set(side * 1.02, -0.28, 1.4);
    group.add(intake);
  }

  // Articulated control surfaces: ailerons on the wing, elevators at the tail.
  function hingedPanel(width, depth, x, y, z) {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, z);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(width, 0.1, depth), darkMat);
    panel.position.z = -depth / 2;
    pivot.add(panel);
    group.add(pivot);
    return pivot;
  }
  const aileronL = hingedPanel(1.9, 1.0, -3.9, -0.08, -2.9);
  const aileronR = hingedPanel(1.9, 1.0, 3.9, -0.08, -2.9);
  const elevatorL = hingedPanel(1.5, 0.9, -1.1, 0.05, -4.35);
  const elevatorR = hingedPanel(1.5, 0.9, 1.1, 0.05, -4.35);

  // Afterburners: nozzles, flame cones and glow sprites.
  const glowTexture = makeGlowTexture();
  const flames = [];
  const glows = [];
  for (const side of [-1, 1]) {
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.52, 1.1, 10), darkMat);
    nozzle.rotation.x = Math.PI / 2;
    nozzle.position.set(side * 0.58, 0, -4.55);
    group.add(nozzle);
    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.46, 3.4, 10),
      new THREE.MeshBasicMaterial({ color: 0xff9a2a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    flame.rotation.x = -Math.PI / 2;
    flame.position.set(side * 0.58, 0, -6.4);
    group.add(flame);
    flames.push(flame);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.scale.set(3.2, 3.2, 1);
    glow.position.set(side * 0.58, 0, -5.4);
    group.add(glow);
    glows.push(glow);
  }

  // Nav strobes: red port, green starboard, white tail that blinks.
  const navL = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2a22 }));
  navL.position.set(-5.6, 0, -1.2);
  group.add(navL);
  const navR = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshBasicMaterial({ color: 0x2aff66 }));
  navR.position.set(5.6, 0, -1.2);
  group.add(navR);
  const tailStrobe = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  tailStrobe.position.set(0, 0.1, -4.9);
  group.add(tailStrobe);

  // Wingtip condensation trails: fading line strips that follow the tips.
  function makeTrail() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL_POINTS * 3), 3));
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending }));
    line.frustumCulled = false;
    scene.add(line);
    return { line, points: [], geo };
  }
  const trailL = makeTrail();
  const trailR = makeTrail();

  // Cockpit interior: dashboard with three live MFDs, canopy bow, HUD combiner.
  const cockpit = new THREE.Group();
  cockpit.visible = false;
  group.add(cockpit);
  const dash = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.85, 0.55), new THREE.MeshStandardMaterial({ color: 0x14181d, roughness: 0.7 }));
  dash.position.set(0, -0.3, 2.95);
  dash.rotation.x = -0.28;
  cockpit.add(dash);
  function makeMfd(x) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 208;
    const texture = new THREE.CanvasTexture(canvas);
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.85, 0.68),
      new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide }),
    );
    screen.position.set(x, 0.25, 2.55);
    screen.rotation.set(-0.28, Math.PI, 0);
    cockpit.add(screen);
    return { canvas, ctx: canvas.getContext('2d'), texture };
  }
  const mfdRadar = makeMfd(-0.88);
  const mfdAttitude = makeMfd(0);
  const mfdSystems = makeMfd(0.88);
  // Canopy bow and side rails framing the pilot's view.
  const bow = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.05, 8, 24, Math.PI), darkMat);
  bow.position.set(0, 0.55, 4.0);
  cockpit.add(bow);
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 2.6), darkMat);
    rail.position.set(side * 1.05, 0.55, 1.9);
    rail.rotation.x = 0.18;
    cockpit.add(rail);
  }
  const combiner = new THREE.Mesh(
    new THREE.PlaneGeometry(0.95, 0.6),
    new THREE.MeshBasicMaterial({ map: makeReticleTexture(), transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }),
  );
  combiner.position.set(0, 0.3, 3.2);
  cockpit.add(combiner);

  const tipL = new THREE.Object3D();
  tipL.position.set(-5.6, 0, -1.2);
  group.add(tipL);
  const tipR = new THREE.Object3D();
  tipR.position.set(5.6, 0, -1.2);
  group.add(tipR);

  let frame = 0;

  function pushTrail(trail, worldPos, keep) {
    trail.points.unshift(worldPos.clone());
    if (trail.points.length > TRAIL_POINTS) trail.points.pop();
    const arr = trail.geo.attributes.position.array;
    for (let i = 0; i < TRAIL_POINTS; i += 1) {
      const p = trail.points[Math.min(i, trail.points.length - 1)] || worldPos;
      arr[i * 3] = p.x;
      arr[i * 3 + 1] = p.y;
      arr[i * 3 + 2] = p.z;
    }
    trail.geo.attributes.position.needsUpdate = true;
    trail.line.material.opacity = keep ? 0.5 : 0.12;
    trail.line.visible = trail.points.length > 2;
  }

  function drawRadar(ctx, info) {
    ctx.fillStyle = '#04120a';
    ctx.fillRect(0, 0, 256, 208);
    ctx.strokeStyle = '#1d5c33';
    ctx.lineWidth = 1;
    for (const r of [42, 78]) {
      ctx.beginPath();
      ctx.arc(128, 104, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(128, 12);
    ctx.lineTo(128, 196);
    ctx.moveTo(36, 104);
    ctx.lineTo(220, 104);
    ctx.stroke();
    const scale = 0.055;
    ctx.fillStyle = '#7dffb0';
    for (const ring of info.rings) {
      const dx = (ring.x - info.x) * scale;
      const dz = (ring.z - info.z) * scale;
      const rx = 128 + dx * Math.cos(info.heading) - dz * Math.sin(info.heading);
      const ry = 104 - (dx * Math.sin(info.heading) + dz * Math.cos(info.heading));
      ctx.beginPath();
      ctx.arc(rx, ry, ring.active ? 7 : 4, 0, Math.PI * 2);
      ctx.fillStyle = ring.active ? '#37f5ff' : ring.done ? '#ffd24a' : '#2a9e57';
      ctx.fill();
      ctx.fillStyle = '#7dffb0';
    }
    ctx.fillStyle = '#e8fff2';
    ctx.beginPath();
    ctx.moveTo(128, 92);
    ctx.lineTo(120, 112);
    ctx.lineTo(136, 112);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#37f5ff';
    ctx.font = 'bold 15px monospace';
    ctx.fillText('RDR', 10, 22);
  }

  function drawAttitude(ctx, info) {
    ctx.fillStyle = '#0a1626';
    ctx.fillRect(0, 0, 256, 208);
    ctx.save();
    ctx.translate(128, 104);
    ctx.rotate(-info.roll);
    ctx.fillStyle = '#274b7a';
    ctx.fillRect(-140, -140, 280, 140 - info.pitch * 90);
    ctx.fillStyle = '#7a5a28';
    ctx.fillRect(-140, -info.pitch * 90, 280, 140 + info.pitch * 90);
    ctx.strokeStyle = '#e8f2ff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-140, -info.pitch * 90);
    ctx.lineTo(140, -info.pitch * 90);
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = '#ffd24a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(108, 104);
    ctx.lineTo(128, 104);
    ctx.lineTo(148, 104);
    ctx.stroke();
    ctx.fillStyle = '#e8f2ff';
    ctx.font = 'bold 16px monospace';
    ctx.fillText(`ALT ${Math.round(info.alt)}m`, 12, 26);
    ctx.fillText(`SPD ${Math.round(info.knots)}kt`, 12, 198);
    ctx.fillText(`THR ${Math.round(info.throttle * 100)}%`, 148, 26);
  }

  function drawSystems(ctx, info) {
    ctx.fillStyle = '#0d0d12';
    ctx.fillRect(0, 0, 256, 208);
    ctx.fillStyle = '#e8f2ff';
    ctx.font = 'bold 16px monospace';
    ctx.fillText('SYS', 12, 26);
    const rows = [
      ['FUEL', info.fuel / 100, info.fuel < 20 ? '#ff5a4a' : '#37f5ff'],
      ['G', Math.min(1, info.g / 5), info.g > 3.5 ? '#ffb02a' : '#7dffb0'],
      ['BOOST', info.boost ? 1 : 0, '#ff9a2a'],
    ];
    rows.forEach((row, i) => {
      const y = 58 + i * 42;
      ctx.fillStyle = '#8b93a3';
      ctx.font = '14px monospace';
      ctx.fillText(row[0], 12, y);
      ctx.fillStyle = '#1c2430';
      ctx.fillRect(70, y - 12, 150, 16);
      ctx.fillStyle = row[2];
      ctx.fillRect(70, y - 12, 150 * Math.max(0, Math.min(1, row[1])), 16);
    });
    ctx.fillStyle = info.gear ? '#7dffb0' : '#8b93a3';
    ctx.fillText(`GEAR ${info.gear ? 'DOWN' : 'UP'}`, 12, 188);
    ctx.fillStyle = info.flaps ? '#7dffb0' : '#8b93a3';
    ctx.fillText(`FLAPS ${info.flaps ? 'ON' : 'OFF'}`, 140, 188);
  }

  return {
    group,
    cockpit,
    /** Place the jet from the flight state and work the surfaces and flames. */
    setAttitude(state, input, time) {
      group.position.set(state.x, state.y, state.z);
      group.rotation.set(-state.pitch, state.heading, -state.roll);
      aileronL.rotation.x = input.roll * 0.55;
      aileronR.rotation.x = -input.roll * 0.55;
      elevatorL.rotation.x = -input.pitch * 0.5;
      elevatorR.rotation.x = -input.pitch * 0.5;
      const burner = state.afterburner ? 1 : state.throttle > 0.75 ? 0.55 : 0.3;
      const flicker = 0.9 + 0.18 * Math.sin(time * 43) + 0.08 * Math.sin(time * 71);
      for (let i = 0; i < flames.length; i += 1) {
        const s = burner * flicker * (0.9 + 0.2 * Math.sin(time * 31 + i * 2));
        flames[i].scale.set(s, s, 1 + burner * 0.9);
        flames[i].visible = state.throttle > 0.05 && !state.landed;
        glows[i].material.opacity = state.landed ? 0 : 0.25 + burner * 0.5;
        glows[i].scale.setScalar(2.2 + burner * 2.2);
      }
      tailStrobe.visible = Math.sin(time * 6) > 0.55;
    },
    /** Grow the wingtip trails from the tips' world positions. */
    updateTrails(state) {
      group.updateMatrixWorld(true);
      const keep = state.gForce > 1.6 && !state.landed;
      const pL = new THREE.Vector3();
      const pR = new THREE.Vector3();
      tipL.getWorldPosition(pL);
      tipR.getWorldPosition(pR);
      pushTrail(trailL, pL, keep);
      pushTrail(trailR, pR, keep);
    },
    /** Redraw the three cockpit MFD screens (throttled by the caller). */
    updateCockpit(info) {
      frame += 1;
      if (frame % 3 !== 0) return;
      drawRadar(mfdRadar.ctx, info);
      mfdRadar.texture.needsUpdate = true;
      drawAttitude(mfdAttitude.ctx, info);
      mfdAttitude.texture.needsUpdate = true;
      drawSystems(mfdSystems.ctx, info);
      mfdSystems.texture.needsUpdate = true;
    },
  };
}
