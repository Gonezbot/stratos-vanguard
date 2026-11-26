// The archipelago: golden-hour sky, sun-glitter sea, a heightfield of islands,
// rock spires that wall a canyon corridor, drifting clouds, and a lit coastal
// runway with PAPI lights. One deterministic height function drives both the
// visible terrain and the flight model's ground collisions.
import * as THREE from 'three';

/** Mulberry32: the same seed always builds the same archipelago. */
export function createSeededRandom(seed) {
  let a = seed | 0;
  return function random() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORLD_SIZE = 5200;
const SEA_LEVEL = 0;
const RUNWAY = { x: 0, z: 650, width: 44, length: 420, elevation: 16, heading: 0 };

/** Island bumps: centre, radius, height. The main island carries the runway. */
const ISLANDS = [
  { x: 0, z: 650, r: 820, h: 30 },
  { x: -950, z: -250, r: 430, h: 95 },
  { x: 1050, z: -550, r: 520, h: 125 },
  { x: -1450, z: 950, r: 620, h: 145 },
  { x: 1350, z: 1150, r: 390, h: 72 },
  { x: -650, z: 1650, r: 460, h: 105 },
  { x: 1850, z: 350, r: 310, h: 62 },
  { x: -1900, z: -1100, r: 480, h: 110 },
  { x: 2000, z: -1400, r: 420, h: 88 },
  { x: 300, z: 1900, r: 340, h: 55 },
  { x: -350, z: -1500, r: 260, h: 48 },
  { x: 900, z: 1750, r: 220, h: 38 },
  { x: -1250, z: 1600, r: 180, h: 26 },
  { x: 1500, z: -100, r: 200, h: 34 },
];

/** Canyon ridge bumps: long walls flanking the ring corridor south of the runway. */
const RIDGES = [
  { x0: -320, z0: -850, x1: -300, z1: 100, w: 190, h: 95 },
  { x0: 320, z0: -850, x1: 300, z1: 100, w: 190, h: 95 },
];

function smooth01(t) {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}

function bumpHeight(x, z, cx, cz, r, h) {
  const d = Math.hypot(x - cx, z - cz) / r;
  if (d >= 1) return 0;
  return h * (Math.cos(d * Math.PI) * 0.5 + 0.5);
}

function ridgeHeight(x, z, ridge) {
  const dx = ridge.x1 - ridge.x0;
  const dz = ridge.z1 - ridge.z0;
  const len2 = dx * dx + dz * dz;
  let t = ((x - ridge.x0) * dx + (z - ridge.z0) * dz) / len2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const px = ridge.x0 + dx * t;
  const pz = ridge.z0 + dz * t;
  const d = Math.hypot(x - px, z - pz) / ridge.w;
  if (d >= 1) return 0;
  return ridge.h * (Math.cos(d * Math.PI) * 0.5 + 0.5);
}

/** Ground height above sea level at (x, z); negative is sea floor. */
export function terrainHeight(x, z) {
  let h = -8;
  for (const island of ISLANDS) h += bumpHeight(x, z, island.x, island.z, island.r, island.h);
  for (const ridge of RIDGES) h += ridgeHeight(x, z, ridge);
  // Flatten a pad for the runway so the strip sits on level ground.
  const rx = Math.abs(x - RUNWAY.x);
  const rz = Math.abs(z - RUNWAY.z);
  const inX = rx < RUNWAY.width / 2 + 70;
  const inZ = rz < RUNWAY.length / 2 + 70;
  if (inX && inZ) {
    const edge = Math.min(
      (RUNWAY.width / 2 + 70 - rx) / 70,
      (RUNWAY.length / 2 + 70 - rz) / 70,
    );
    const blend = smooth01(edge);
    h = h + (RUNWAY.elevation - h) * blend;
  }
  return h;
}

/** Rock spires that wall the canyon: {x, z, radius, baseY, topY}. */
function buildSpires(random) {
  const spires = [];
  const corridor = [];
  for (let z = -780; z <= -40; z += 92) {
    corridor.push({ x: -170 - random() * 90, z: z + (random() - 0.5) * 40 });
    corridor.push({ x: 170 + random() * 90, z: z + (random() - 0.5) * 40 });
  }
  const extras = [
    { x: -520, z: -420 }, { x: 560, z: -620 }, { x: -420, z: 240 },
    { x: 480, z: 420 }, { x: -700, z: 1100 }, { x: 760, z: 1300 },
    { x: -150, z: -1050 }, { x: 220, z: -1150 },
  ];
  for (const spot of corridor.concat(extras)) {
    const radius = 24 + random() * 20;
    const height = 120 + random() * 120;
    const baseY = Math.max(0, terrainHeight(spot.x, spot.z) - 4);
    spires.push({ x: spot.x, z: spot.z, radius, baseY, topY: baseY + height, height });
  }
  return spires;
}

function makeSeaTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 256, 256);
  grad.addColorStop(0, '#0e4d6b');
  grad.addColorStop(0.5, '#0a3d5c');
  grad.addColorStop(1, '#0d546f');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const random = createSeededRandom(77);
  for (let i = 0; i < 260; i += 1) {
    const x = random() * 256;
    const y = random() * 256;
    const r = 4 + random() * 22;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const light = random() > 0.5;
    g.addColorStop(0, light ? 'rgba(120,200,230,0.20)' : 'rgba(4,30,52,0.22)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(26, 26);
  return texture;
}

function makeSkyMaterial(sunDir) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { sunDir: { value: sunDir } },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      varying vec3 vDir;
      uniform vec3 sunDir;
      void main() {
        float h = clamp(vDir.y, -0.08, 1.0);
        vec3 zenith = vec3(0.10, 0.20, 0.45);
        vec3 mid = vec3(0.55, 0.42, 0.55);
        vec3 horizon = vec3(1.00, 0.62, 0.30);
        vec3 col = mix(horizon, mid, smoothstep(0.0, 0.22, h));
        col = mix(col, zenith, smoothstep(0.18, 0.75, h));
        float sun = pow(max(dot(normalize(vDir), normalize(sunDir)), 0.0), 90.0);
        float glow = pow(max(dot(normalize(vDir), normalize(sunDir)), 0.0), 6.0);
        col += vec3(1.0, 0.75, 0.42) * sun * 1.6 + vec3(0.9, 0.45, 0.18) * glow * 0.45;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

/**
 * Build the whole scene into `scene` and return the world handle the flight
 * model and the course use for ground, obstacles and the runway.
 */
export function createWorld(scene, seed) {
  const random = createSeededRandom(seed);
  const sunDir = new THREE.Vector3(-0.55, 0.28, -0.79).normalize();

  scene.fog = new THREE.Fog(0xe8965e, 900, 4600);

  const sky = new THREE.Mesh(new THREE.SphereGeometry(6500, 24, 16), makeSkyMaterial(sunDir));
  scene.add(sky);

  const sun = new THREE.DirectionalLight(0xffd9a0, 2.4);
  sun.position.copy(sunDir).multiplyScalar(1000);
  scene.add(sun);
  scene.add(new THREE.HemisphereLight(0x8fb4ff, 0x3a5f4a, 0.85));

  const seaTexture = makeSeaTexture();
  const sea = new THREE.Mesh(
    new THREE.PlaneGeometry(9000, 9000),
    new THREE.MeshPhongMaterial({
      map: seaTexture,
      color: 0x9fd4e8,
      specular: 0xffd9a0,
      shininess: 130,
    }),
  );
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = SEA_LEVEL;
  scene.add(sea);

  // Heightfield islands, vertex-coloured sand / grass / rock / peak.
  const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, 110, 110);
  geo.rotateX(-Math.PI / 2);
  const positions = geo.attributes.position;
  const colors = new Float32Array(positions.count * 3);
  const sand = new THREE.Color(0xd9c08a);
  const grass = new THREE.Color(0x5d8a4a);
  const rock = new THREE.Color(0x6b5d4f);
  const peak = new THREE.Color(0xcfd4d6);
  const tmp = new THREE.Color();
  for (let i = 0; i < positions.count; i += 1) {
    const x = positions.getX(i);
    const z = positions.getZ(i);
    const h = terrainHeight(x, z);
    positions.setY(i, h);
    const n = (Math.sin(x * 0.11 + z * 0.07) + Math.sin(x * 0.031 - z * 0.043)) * 0.04;
    if (h < 5) tmp.copy(sand);
    else if (h < 65) tmp.copy(grass);
    else if (h < 135) tmp.copy(rock);
    else tmp.copy(peak);
    tmp.offsetHSL(0, 0, n);
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const terrain = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, metalness: 0 }),
  );
  scene.add(terrain);

  // Rock spires walling the canyon corridor.
  const spires = buildSpires(random);
  const spireGeo = new THREE.ConeGeometry(1, 1, 7);
  const spireMat = new THREE.MeshStandardMaterial({ color: 0x5a4a42, flatShading: true, roughness: 1 });
  const spireMat2 = new THREE.MeshStandardMaterial({ color: 0x6e5648, flatShading: true, roughness: 1 });
  for (const spire of spires) {
    const mesh = new THREE.Mesh(spireGeo, random() > 0.5 ? spireMat : spireMat2);
    mesh.scale.set(spire.radius, spire.height, spire.radius);
    mesh.position.set(spire.x, spire.baseY + spire.height / 2, spire.z);
    mesh.rotation.y = random() * Math.PI;
    scene.add(mesh);
  }

  // Clouds: low-poly puffs drifting over the sea, below the high flight path.
  const clouds = [];
  const cloudMat = new THREE.MeshLambertMaterial({ color: 0xfff4e8, transparent: true, opacity: 0.88 });
  const puffGeo = new THREE.IcosahedronGeometry(1, 0);
  for (let i = 0; i < 20; i += 1) {
    const group = new THREE.Group();
    const puffs = 3 + Math.floor(random() * 4);
    for (let p = 0; p < puffs; p += 1) {
      const puff = new THREE.Mesh(puffGeo, cloudMat);
      puff.position.set((random() - 0.5) * 90, (random() - 0.5) * 12, (random() - 0.5) * 40);
      puff.scale.set(28 + random() * 42, 10 + random() * 12, 20 + random() * 26);
      group.add(puff);
    }
    group.position.set((random() - 0.5) * 4200, 300 + random() * 150, (random() - 0.5) * 4200);
    scene.add(group);
    clouds.push({ group, speed: 2 + random() * 4 });
  }

  // The lit coastal runway: asphalt, centreline, PAPI and strobes.
  const runwayGroup = new THREE.Group();
  const asphalt = new THREE.Mesh(
    new THREE.BoxGeometry(RUNWAY.width, 1.2, RUNWAY.length),
    new THREE.MeshStandardMaterial({ color: 0x2e3238, roughness: 0.9 }),
  );
  asphalt.position.set(RUNWAY.x, RUNWAY.elevation + 0.4, RUNWAY.z);
  runwayGroup.add(asphalt);
  const dashMat = new THREE.MeshBasicMaterial({ color: 0xf5f2e8 });
  for (let z = RUNWAY.z - RUNWAY.length / 2 + 30; z < RUNWAY.z + RUNWAY.length / 2 - 20; z += 30) {
    const dash = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.3, 14), dashMat);
    dash.position.set(RUNWAY.x, RUNWAY.elevation + 1.1, z);
    runwayGroup.add(dash);
  }
  for (const side of [-1, 1]) {
    for (let z = RUNWAY.z - RUNWAY.length / 2 + 10; z <= RUNWAY.z + RUNWAY.length / 2; z += 42) {
      const lamp = new THREE.Mesh(
        new THREE.SphereGeometry(1.1, 8, 6),
        new THREE.MeshBasicMaterial({ color: 0xbfe8ff }),
      );
      lamp.position.set(RUNWAY.x + side * (RUNWAY.width / 2 + 2), RUNWAY.elevation + 1.6, z);
      runwayGroup.add(lamp);
    }
  }
  // PAPI: two red, two white beside the threshold, on glidepath.
  const papiColors = [0xff2a22, 0xff2a22, 0xffffff, 0xffffff];
  const papiLights = [];
  papiColors.forEach((color, i) => {
    const lamp = new THREE.Mesh(
      new THREE.BoxGeometry(3, 2, 3),
      new THREE.MeshBasicMaterial({ color }),
    );
    lamp.position.set(RUNWAY.x - 34 - i * 7, RUNWAY.elevation + 2, RUNWAY.z - RUNWAY.length / 2 + 42);
    runwayGroup.add(lamp);
    papiLights.push(lamp);
  });
  // Approach strobes marching out from the threshold.
  const strobes = [];
  for (let i = 0; i < 6; i += 1) {
    const strobe = new THREE.Mesh(
      new THREE.SphereGeometry(1.4, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
    );
    strobe.position.set(RUNWAY.x, RUNWAY.elevation + 2, RUNWAY.z - RUNWAY.length / 2 - 18 - i * 22);
    runwayGroup.add(strobe);
    strobes.push(strobe);
  }
  // Windsock for charm.
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.5, 0.5, 14, 6),
    new THREE.MeshStandardMaterial({ color: 0xcccccc }),
  );
  pole.position.set(RUNWAY.x + 34, RUNWAY.elevation + 7, RUNWAY.z + 120);
  runwayGroup.add(pole);
  const sock = new THREE.Mesh(
    new THREE.ConeGeometry(2.2, 9, 8),
    new THREE.MeshStandardMaterial({ color: 0xff7a1a, roughness: 0.8 }),
  );
  sock.rotation.z = Math.PI / 2.4;
  sock.position.set(RUNWAY.x + 38, RUNWAY.elevation + 13, RUNWAY.z + 120);
  runwayGroup.add(sock);
  scene.add(runwayGroup);

  function runwayAt(x, z) {
    if (Math.abs(x - RUNWAY.x) > RUNWAY.width / 2 + 4) return null;
    if (Math.abs(z - RUNWAY.z) > RUNWAY.length / 2 + 4) return null;
    return RUNWAY;
  }

  return {
    runway: RUNWAY,
    start: { x: RUNWAY.x, y: RUNWAY.elevation, z: RUNWAY.z - RUNWAY.length / 2 + 42, heading: 0 },
    terrainHeight,
    runwayAt,
    runwayElevation() {
      return RUNWAY.elevation;
    },
    obstacleAt(x, y, z) {
      for (const spire of spires) {
        if (y > spire.topY) continue;
        const d = Math.hypot(x - spire.x, z - spire.z);
        if (d < spire.radius * 0.92) return spire;
      }
      return null;
    },
    update(dt, time) {
      seaTexture.offset.x = time * 0.004;
      seaTexture.offset.y = time * 0.0022;
      for (const cloud of clouds) {
        cloud.group.position.x += cloud.speed * dt;
        if (cloud.group.position.x > 2300) cloud.group.position.x = -2300;
      }
      const pulse = 0.55 + 0.45 * Math.sin(time * 5);
      for (let i = 0; i < strobes.length; i += 1) {
        const on = Math.sin(time * 5 - i * 0.9) > 0.2;
        strobes[i].material.color.setHex(on ? 0xffffff : 0x223344);
        strobes[i].scale.setScalar(on ? 1 + pulse * 0.4 : 0.7);
      }
      for (const lamp of papiLights) lamp.scale.setScalar(1 + 0.12 * Math.sin(time * 2.4));
    },
  };
}
