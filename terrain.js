import * as THREE from 'three';
import { fbm, ridged, noise2 } from './noise.js';
import { clamp, smoothstep, lerp, makeRandom } from './utils.js';

export const TERRAIN_SIZE = 820;
export const HALF = TERRAIN_SIZE / 2;

/* ------------------------------------------------------------------ *
 * Ridge shape
 * ------------------------------------------------------------------ */

export function crestX(z) {
  return 36 * Math.sin(z * 0.0091) + 13 * Math.sin(z * 0.0263 + 1.1) + 5 * Math.sin(z * 0.061 + 0.3);
}

function crestHeight(z) {
  return 47 + 7.5 * Math.sin(z * 0.0125 + 0.4) + 3.2 * Math.sin(z * 0.0331 + 2.2);
}

/* ------------------------------------------------------------------ *
 * Boulders: they shape the ground (so wheels really climb them) and are
 * drawn as instanced rock + snow-cap meshes at the same spots.
 * ------------------------------------------------------------------ */

const BOULDERS = [];
const CELL = 44;
const buckets = new Map();
let bouldersSeeded = false;

export function seedBoulders() {
  if (bouldersSeeded) return;
  bouldersSeeded = true;
  const rnd = makeRandom(90210);
  for (let i = 0; i < 230; i++) {
    const z = -HALF + 40 + rnd() * (TERRAIN_SIZE - 80);
    const side = rnd() < 0.5 ? -1 : 1;
    const onLine = rnd() < 0.3;
    const off = onLine ? rnd() * 3.2 : 3 + Math.pow(rnd(), 0.75) * 52;
    const x = crestX(z) + side * off;
    const r = onLine ? 0.7 + rnd() * 1.1 : 1.0 + rnd() * 3.2;
    const h = onLine ? 0.28 + rnd() * 0.5 : 0.45 + rnd() * 1.55;
    const b = {
      x,
      z,
      r,
      h,
      rot: rnd() * Math.PI * 2,
      tilt: (rnd() - 0.5) * 0.6,
      squash: 0.55 + rnd() * 0.6,
      shade: rnd(),
    };
    BOULDERS.push(b);
    const ix = Math.floor(x / CELL);
    const iz = Math.floor(z / CELL);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const k = `${ix + dx},${iz + dz}`;
        let list = buckets.get(k);
        if (!list) buckets.set(k, (list = []));
        list.push(b);
      }
    }
  }
}

export function boulderList() {
  seedBoulders();
  return BOULDERS;
}

function boulderBump(x, z) {
  const list = buckets.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`);
  if (!list) return 0;
  let bump = 0;
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    const dx = x - b.x;
    const dz = z - b.z;
    const d2 = dx * dx + dz * dz;
    const reach = b.r * 1.9;
    if (d2 > reach * reach) continue;
    const t = 1 - Math.sqrt(d2) / reach;
    bump += b.h * t * t * (3 - 2 * t);
  }
  return bump;
}

/* ------------------------------------------------------------------ *
 * Height field
 * ------------------------------------------------------------------ */

export function terrainHeight(x, z) {
  const cx = crestX(z);
  const u = Math.abs(x - cx);
  const ch = crestHeight(z);

  // gentle top, steepening shoulders, soft valley floor far below
  let drop = 0.18 * u + 0.00092 * Math.pow(Math.max(0, u - 7), 2.2);
  const k = 13;
  let h = ch - drop;
  const valley = -34;
  h = valley + k * Math.log1p(Math.exp((h - valley) / k)); // softplus floor

  // roughness grows away from the crest, track stays driveable
  const rough = 0.75 + 1.05 * smoothstep(3, 70, u);
  const smoothTrack = 1 - 0.35 * (1 - smoothstep(2.0, 7, u));

  const big = (fbm(x * 0.0092, z * 0.0092, 4) - 0.5) * 2;
  const mid = (fbm(x * 0.038, z * 0.038, 4) - 0.5) * 2;
  const rock = ridged(x * 0.055, z * 0.055, 3) - 0.45;
  const fine = (noise2(x * 0.42, z * 0.42) - 0.5) * 2;

  h += big * 9.5 * (0.35 + 0.65 * smoothstep(8, 90, u));
  h += mid * 4.3 * rough * smoothTrack;
  h += rock * 2.7 * rough * smoothTrack;
  h += fine * 0.3 * rough;

  // wind-carved ripples across the crest
  const rip = Math.sin(x * 0.42 + z * 0.26 + fbm(x * 0.04, z * 0.04, 2) * 7.0);
  h += rip * 0.13 * (1 - smoothstep(8, 45, u));

  h += boulderBump(x, z);

  // keep the very crest of the driveable line from wandering under the wheels
  return h;
}

const _n = new THREE.Vector3();
export function terrainNormal(x, z, out = _n) {
  const e = 0.75;
  const hL = terrainHeight(x - e, z);
  const hR = terrainHeight(x + e, z);
  const hD = terrainHeight(x, z - e);
  const hU = terrainHeight(x, z + e);
  return out.set(hL - hR, 2 * e, hD - hU).normalize();
}

/* ------------------------------------------------------------------ *
 * Route along the crest
 * ------------------------------------------------------------------ */

export function pathPoint(s, out = new THREE.Vector3()) {
  // s in metres along the ridge, 0 = start
  const z = -150 + s;
  const x = crestX(z);
  return out.set(x, terrainHeight(x, z), z);
}

/* ------------------------------------------------------------------ *
 * Detail texture (grain, so the big triangles don't read as plastic)
 * ------------------------------------------------------------------ */

function makeGrainTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const x = i % size;
    const y = (i / size) | 0;
    const n = fbm(x * 0.09, y * 0.09, 4) * 0.6 + noise2(x * 0.55, y * 0.55) * 0.4;
    const v = clamp(233 + (n - 0.5) * 95, 0, 255);
    img.data[i * 4] = v;
    img.data[i * 4 + 1] = v;
    img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(420, 420);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/* ------------------------------------------------------------------ *
 * Terrain mesh
 * ------------------------------------------------------------------ */

export function createTerrain(renderer) {
  seedBoulders();
  const seg = 512;
  const size = TERRAIN_SIZE;
  const geo = new THREE.BufferGeometry();
  const count = (seg + 1) * (seg + 1);
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);

  let p = 0;
  for (let iz = 0; iz <= seg; iz++) {
    const z = -HALF + (iz / seg) * size;
    for (let ix = 0; ix <= seg; ix++) {
      const x = -HALF + (ix / seg) * size;
      pos[p * 3] = x;
      pos[p * 3 + 1] = terrainHeight(x, z);
      pos[p * 3 + 2] = z;
      p++;
    }
  }

  const idx = new Uint32Array(seg * seg * 6);
  let q = 0;
  for (let iz = 0; iz < seg; iz++) {
    for (let ix = 0; ix < seg; ix++) {
      const a = iz * (seg + 1) + ix;
      const b = a + 1;
      const c = a + seg + 1;
      const d = c + 1;
      idx[q++] = a; idx[q++] = c; idx[q++] = b;
      idx[q++] = b; idx[q++] = c; idx[q++] = d;
    }
  }

  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();

  const nrm = geo.attributes.normal.array;
  const rockDark = new THREE.Color(0x3d372c);
  const rockLight = new THREE.Color(0x9b8b73);
  const scree = new THREE.Color(0x9c9280);
  const snow = new THREE.Color(0xf2f7fd);
  const snowShade = new THREE.Color(0xc4d6ea);
  const tmp = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const x = pos[i * 3];
    const y = pos[i * 3 + 1];
    const z = pos[i * 3 + 2];
    const up = nrm[i * 3 + 1];
    const n1 = fbm(x * 0.03, z * 0.03, 3);
    const n2 = noise2(x * 0.21, z * 0.21);
    const n3 = noise2(x * 1.1, z * 1.1);

    // rock base, with plenty of variation
    tmp.copy(rockDark).lerp(rockLight, clamp(n1 * 1.45 + n2 * 0.45, 0, 1));
    if (n2 > 0.58) tmp.lerp(scree, (n2 - 0.58) * 1.5);
    tmp.multiplyScalar(0.8 + n3 * 0.42);

    // snow settles on flat ground and higher up, not on steep rock
    let snowAmt = smoothstep(0.62, 0.9, up) * (0.42 + 0.58 * n1);
    snowAmt += smoothstep(46, 74, y) * 0.28;
    snowAmt += (n3 - 0.5) * 0.42;
    snowAmt = clamp(snowAmt, 0, 1);
    snowAmt = snowAmt * snowAmt * (3 - 2 * snowAmt);

    const snowCol = tmp.clone();
    snowCol.copy(snow).lerp(snowShade, clamp(n2 * 0.9, 0, 1) * 0.6);
    tmp.lerp(snowCol, snowAmt);

    // darken crevices
    const crev = clamp((0.78 - up) * 1.5, 0, 0.6);
    tmp.multiplyScalar(1 - crev * 0.6);

    col[i * 3] = tmp.r;
    col[i * 3 + 1] = tmp.g;
    col[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.93,
    metalness: 0.02,
    envMapIntensity: 0.35,
    flatShading: true,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.frustumCulled = false;

  const group = new THREE.Group();
  group.add(mesh);
  group.add(createBoulders());
  group.add(createMarkerFlags());
  return group;
}

/* ------------------------------------------------------------------ *
 * Boulders (visual)
 * ------------------------------------------------------------------ */

function createBoulders() {
  const list = boulderList();
  const rockGeo = new THREE.IcosahedronGeometry(1, 1);
  // rough the sphere up so it reads as broken rock
  const rp = rockGeo.attributes.position;
  for (let i = 0; i < rp.count; i++) {
    const x = rp.getX(i);
    const y = rp.getY(i);
    const z = rp.getZ(i);
    const n = noise2(x * 1.7 + 11, z * 1.7 + 7) * 0.5 + 0.75;
    rp.setXYZ(i, x * n, y * n * 0.92, z * n);
  }
  rockGeo.computeVertexNormals();

  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x6a6156,
    roughness: 0.95,
    metalness: 0.02,
    flatShading: true,
  });
  const snowMat = new THREE.MeshStandardMaterial({
    color: 0xe8eef7,
    roughness: 0.85,
    metalness: 0.0,
    flatShading: true,
  });

  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, list.length);
  const caps = new THREE.InstancedMesh(rockGeo, snowMat, list.length);
  rocks.castShadow = true;
  rocks.receiveShadow = true;
  caps.castShadow = false;
  caps.receiveShadow = true;

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const s = new THREE.Vector3();
  const t = new THREE.Vector3();
  const color = new THREE.Color();

  list.forEach((b, i) => {
    const y = terrainHeight(b.x, b.z) - b.h * 0.15;
    e.set(b.tilt, b.rot, b.tilt * 0.6);
    q.setFromEuler(e);
    s.set(b.r, b.r * b.squash, b.r * 0.95);
    t.set(b.x, y, b.z);
    m.compose(t, q, s);
    rocks.setMatrixAt(i, m);
    color.setHSL(0.09, 0.09 + b.shade * 0.06, 0.24 + b.shade * 0.16);
    rocks.setColorAt(i, color);

    // snow cap: a flattened copy sitting slightly above
    s.set(b.r * 0.74, b.r * b.squash * 0.3, b.r * 0.7);
    t.set(b.x, y + b.r * b.squash * 0.72, b.z);
    m.compose(t, q, s);
    caps.setMatrixAt(i, m);
    color.setHSL(0.58, 0.07, 0.78 + b.shade * 0.1);
    caps.setColorAt(i, color);
  });

  rocks.instanceMatrix.needsUpdate = true;
  caps.instanceMatrix.needsUpdate = true;
  if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
  if (caps.instanceColor) caps.instanceColor.needsUpdate = true;

  const g = new THREE.Group();
  g.add(rocks, caps);
  return g;
}

/* ------------------------------------------------------------------ *
 * Course markers: poles with red/white flags down the ridge
 * ------------------------------------------------------------------ */

function createMarkerFlags() {
  const group = new THREE.Group();
  const poleGeo = new THREE.CylinderGeometry(0.045, 0.05, 2.4, 6);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0xdad6cd, roughness: 0.7, metalness: 0.3 });
  const flagGeo = new THREE.PlaneGeometry(0.7, 0.42);
  const flagMat = new THREE.MeshStandardMaterial({
    color: 0xc0332b,
    roughness: 0.8,
    side: THREE.DoubleSide,
  });

  const poles = new THREE.InstancedMesh(poleGeo, poleMat, 46);
  const flags = new THREE.InstancedMesh(flagGeo, flagMat, 46);
  poles.castShadow = true;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const one = new THREE.Vector3(1, 1, 1);
  const p = new THREE.Vector3();

  let n = 0;
  for (let s = -10; s < 430 && n < 46; s += 26, n++) {
    pathPoint(s, p);
    const side = n % 2 === 0 ? -1 : 1;
    const nx = crestX(p.z + 2) - crestX(p.z - 2);
    const offset = side * (5.2 + (n % 3) * 0.7);
    const x = p.x + offset;
    const z = p.z - nx * 0.15;
    const y = terrainHeight(x, z);
    e.set(0, Math.atan2(nx, 2), 0);
    q.setFromEuler(e);
    m.compose(new THREE.Vector3(x, y + 1.2, z), q, one);
    poles.setMatrixAt(n, m);
    m.compose(new THREE.Vector3(x + side * 0.36, y + 2.0, z), q, one);
    flags.setMatrixAt(n, m);
  }
  poles.count = n;
  flags.count = n;
  poles.instanceMatrix.needsUpdate = true;
  flags.instanceMatrix.needsUpdate = true;
  group.add(poles, flags);
  return group;
}

/* ------------------------------------------------------------------ *
 * Distant peaks so the horizon is not empty
 * ------------------------------------------------------------------ */

export function createDistantPeaks() {
  const group = new THREE.Group();
  group.add(mountainCurtain(2450, 0.585, 0.16, 0.72, 4242, 70, 200));
  group.add(mountainCurtain(1850, 0.588, 0.2, 0.66, 991, 50, 150));
  return group;
}

function mountainCurtain(radius, hue, sat, light, seed, minH, maxH) {
  const rnd = makeRandom(seed);
  const segs = 320;
  const positions = [];
  const colors = [];
  const c = new THREE.Color();
  const base = -260;

  const heights = [];
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const ridge =
      0.55 +
      0.3 * Math.sin(a * 3.1 + seed * 0.001) +
      0.3 * noise2(i * 0.13, seed * 0.01) +
      0.22 * noise2(i * 0.42, 3.3);
    heights.push(minH + (maxH - minH) * Math.min(1, Math.max(0, ridge)));
  }

  const push = (x, y, z) => {
    positions.push(x, y, z);
    const t = Math.min(1, Math.max(0, (y + 150) / 620));
    c.setHSL(hue, sat * (1 - t * 0.35), light * (0.66 + t * 0.55));
    colors.push(c.r, c.g, c.b);
  };

  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const r0 = radius + Math.sin(a0 * 5.3 + seed) * 90;
    const r1 = radius + Math.sin(a1 * 5.3 + seed) * 90;
    const x0 = Math.cos(a0) * r0;
    const z0 = Math.sin(a0) * r0;
    const x1 = Math.cos(a1) * r1;
    const z1 = Math.sin(a1) * r1;
    const h0 = heights[i];
    const h1 = heights[i + 1];

    push(x0, base, z0);
    push(x1, base, z1);
    push(x0, h0, z0);

    push(x1, base, z1);
    push(x1, h1, z1);
    push(x0, h0, z0);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    fog: false,
    depthWrite: true,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return mesh;
}
