// The cockpit: a 3D canopy frame with a dashboard, two live MFDs plus a
// radar scope drawn on CanvasTextures, glowing throttle and altimeter gauges,
// gear/flap indicators and a glass HUD combiner. The panel sits low so the
// view stays open at 1280x480. Built from primitives and canvas textures,
// no external assets.
import * as THREE from 'three';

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

/** Draw the radar scope: rings, runway and the course, heading-up. */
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
  for (const ring of info.rings) {
    const dx = (ring.x - info.x) * scale;
    const dz = (ring.z - info.z) * scale;
    const rx = 128 + dx * Math.cos(info.heading) - dz * Math.sin(info.heading);
    const ry = 104 - (dx * Math.sin(info.heading) + dz * Math.cos(info.heading));
    ctx.fillStyle = ring.active ? '#37f5ff' : ring.done ? '#ffd24a' : '#2a9e57';
    ctx.beginPath();
    ctx.arc(rx, ry, ring.active ? 7 : 4, 0, Math.PI * 2);
    ctx.fill();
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

/** Draw the attitude MFD: a rolling horizon with pitch, altitude and speed. */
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

/** Draw the systems MFD: fuel, G, boost and the gear/flap state. */
function drawSystems(ctx, info) {
  ctx.fillStyle = '#0d0d12';
  ctx.fillRect(0, 0, 256, 208);
  ctx.fillStyle = '#e8f2ff';
  ctx.font = 'bold 16px monospace';
  ctx.fillText('SYS', 12, 26);
  const rows = [
    ['FUEL', info.fuel / 100, info.fuel < 20 ? '#ff5a4a' : '#37f5ff'],
    ['G', Math.min(1, info.g / 5), info.g > 3.5 ? '#ffb02a' : '#7dffb0'],
    ['BOOST', info.boostEnergy / 100, '#ff9a2a'],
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

/** Draw a round gauge face: a needle over ticks, for throttle or altitude. */
function drawGauge(ctx, value, max, label, unit) {
  ctx.fillStyle = '#0a0f14';
  ctx.beginPath();
  ctx.arc(64, 64, 62, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#2a3644';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(64, 64, 62, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i <= 10; i += 1) {
    const a = (-225 + i * 27) * (Math.PI / 180);
    const x1 = 64 + Math.cos(a) * 52;
    const y1 = 64 + Math.sin(a) * 52;
    const x2 = 64 + Math.cos(a) * 60;
    const y2 = 64 + Math.sin(a) * 60;
    ctx.strokeStyle = '#8b93a3';
    ctx.lineWidth = i % 5 === 0 ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  const frac = Math.max(0, Math.min(1, value / max));
  const na = (-225 + frac * 270) * (Math.PI / 180);
  ctx.strokeStyle = '#37f5ff';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(64, 64);
  ctx.lineTo(64 + Math.cos(na) * 48, 64 + Math.sin(na) * 48);
  ctx.stroke();
  ctx.fillStyle = '#e8f2ff';
  ctx.font = 'bold 13px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(label, 64, 96);
  ctx.font = 'bold 16px monospace';
  ctx.fillText(`${Math.round(value)}${unit}`, 64, 116);
}

/** Build the cockpit into the aircraft `group`; returns its handle. */
export function createCockpit(group) {
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x14181d, roughness: 0.7 });
  const cockpit = new THREE.Group();
  cockpit.visible = false;
  group.add(cockpit);

  // Dashboard, kept low so the panel stays in the bottom of the frame.
  const dash = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.85, 0.55), darkMat);
  dash.position.set(0, -0.42, 2.95);
  dash.rotation.x = -0.28;
  cockpit.add(dash);

  // Three screens, moved forward and tilted toward the pilot so none hides
  // inside the fuselage: radar scope, attitude MFD, systems MFD.
  function makeMfd(x) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 208;
    const texture = new THREE.CanvasTexture(canvas);
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.85, 0.68),
      new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide }),
    );
    screen.position.set(x, 0.12, 2.78);
    screen.rotation.set(-0.28, Math.PI, 0);
    cockpit.add(screen);
    return { canvas, ctx: canvas.getContext('2d'), texture };
  }
  const mfdRadar = makeMfd(-0.88);
  const mfdAttitude = makeMfd(0);
  const mfdSystems = makeMfd(0.88);

  // Glowing throttle and altimeter gauges flanking the MFDs.
  function makeGauge(x, y) {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const texture = new THREE.CanvasTexture(canvas);
    const face = new THREE.Mesh(
      new THREE.CircleGeometry(0.3, 24),
      new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide }),
    );
    face.position.set(x, y, 2.78);
    face.rotation.set(-0.28, Math.PI, 0);
    cockpit.add(face);
    return { canvas, ctx: canvas.getContext('2d'), texture };
  }
  const gaugeThrottle = makeGauge(-1.42, 0.05);
  const gaugeAlt = makeGauge(1.42, 0.05);

  // Gear and flap indicator lamps on the dash.
  const lampGeo = new THREE.SphereGeometry(0.07, 8, 6);
  const gearLamp = new THREE.Mesh(lampGeo, new THREE.MeshBasicMaterial({ color: 0x7dffb0 }));
  gearLamp.position.set(-0.5, -0.12, 2.7);
  cockpit.add(gearLamp);
  const flapLamp = new THREE.Mesh(lampGeo, new THREE.MeshBasicMaterial({ color: 0x37f5ff }));
  flapLamp.position.set(0.5, -0.12, 2.7);
  cockpit.add(flapLamp);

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

  let frame = 0;

  return {
    group: cockpit,
    /** Redraw the MFD screens and gauges (throttled to ~10-15 Hz by the caller). */
    update(info) {
      frame += 1;
      if (frame % 4 !== 0) return;
      drawRadar(mfdRadar.ctx, info);
      mfdRadar.texture.needsUpdate = true;
      drawAttitude(mfdAttitude.ctx, info);
      mfdAttitude.texture.needsUpdate = true;
      drawSystems(mfdSystems.ctx, info);
      mfdSystems.texture.needsUpdate = true;
      drawGauge(gaugeThrottle.ctx, info.throttle * 100, 100, 'THR', '%');
      gaugeThrottle.texture.needsUpdate = true;
      drawGauge(gaugeAlt.ctx, info.alt, 600, 'ALT', 'm');
      gaugeAlt.texture.needsUpdate = true;
      gearLamp.material.color.setHex(info.gear ? 0x7dffb0 : 0x333333);
      flapLamp.material.color.setHex(info.flaps ? 0x37f5ff : 0x333333);
    },
  };
}
