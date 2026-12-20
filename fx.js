import * as THREE from 'three';
import { makeRandom } from './utils.js';

/* ------------------------------------------------------------------ *
 * Falling snow that follows the camera
 * ------------------------------------------------------------------ */

function snowSprite() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.65)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(32, 32, 32, 0, Math.PI * 2);
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSnow(count = 4200) {
  const rnd = makeRandom(777);
  const positions = new Float32Array(count * 3);
  const speeds = new Float32Array(count);
  const spread = 90;
  const height = 46;

  for (let i = 0; i < count; i++) {
    positions[i * 3] = (rnd() - 0.5) * spread * 2;
    positions[i * 3 + 1] = rnd() * height;
    positions[i * 3 + 2] = (rnd() - 0.5) * spread * 2;
    speeds[i] = 1.6 + rnd() * 3.2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  const mat = new THREE.PointsMaterial({
    size: 0.19,
    map: snowSprite(),
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
    sizeAttenuation: true,
    color: 0xffffff,
    blending: THREE.NormalBlending,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;

  let t = 0;
  return {
    object: points,
    update(dt, camera) {
      t += dt;
      const arr = geo.attributes.position.array;
      const cx = camera.position.x;
      const cy = camera.position.y;
      const cz = camera.position.z;
      for (let i = 0; i < count; i++) {
        const iy = i * 3 + 1;
        arr[iy] -= speeds[i] * dt;
        arr[i * 3] += Math.sin(t * 0.7 + i) * dt * 0.5;
        // wrap around the camera
        if (arr[iy] < cy - 12) {
          arr[iy] = cy + height;
          arr[i * 3] = cx + (Math.random() - 0.5) * spread * 2;
          arr[i * 3 + 2] = cz + (Math.random() - 0.5) * spread * 2;
        }
        if (arr[i * 3] - cx > spread) arr[i * 3] -= spread * 2;
        if (arr[i * 3] - cx < -spread) arr[i * 3] += spread * 2;
        if (arr[i * 3 + 2] - cz > spread) arr[i * 3 + 2] -= spread * 2;
        if (arr[i * 3 + 2] - cz < -spread) arr[i * 3 + 2] += spread * 2;
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}

/* ------------------------------------------------------------------ *
 * Snow kicked up by the wheels
 * ------------------------------------------------------------------ */

export function createSpray(count = 1400) {
  const positions = new Float32Array(count * 3);
  const vel = new Float32Array(count * 3);
  const life = new Float32Array(count);
  const sizes = new Float32Array(count);
  let cursor = 0;

  for (let i = 0; i < count; i++) {
    positions[i * 3 + 1] = -9999;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('size', new THREE.BufferAttribute(sizes, 1));

  const mat = new THREE.PointsMaterial({
    size: 0.32,
    map: snowSprite(),
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    color: 0xf4f8ff,
    sizeAttenuation: true,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;

  return {
    object: points,
    emit(x, y, z, vx, vy, vz, strength) {
      const n = strength > 1.6 ? 3 : 1;
      for (let k = 0; k < n; k++) {
        const i = cursor;
        cursor = (cursor + 1) % count;
        positions[i * 3] = x + (Math.random() - 0.5) * 0.6;
        positions[i * 3 + 1] = y + Math.random() * 0.4;
        positions[i * 3 + 2] = z + (Math.random() - 0.5) * 0.6;
        vel[i * 3] = vx * 0.35 + (Math.random() - 0.5) * 2.4;
        vel[i * 3 + 1] = vy * 0.25 + 1.4 + Math.random() * 2.6;
        vel[i * 3 + 2] = vz * 0.35 + (Math.random() - 0.5) * 2.4;
        life[i] = 0.7 + Math.random() * 0.7;
      }
    },
    update(dt) {
      for (let i = 0; i < count; i++) {
        if (life[i] <= 0) continue;
        life[i] -= dt;
        const iy = i * 3 + 1;
        vel[iy] -= 9.0 * dt;
        positions[i * 3] += vel[i * 3] * dt;
        positions[iy] += vel[iy] * dt;
        positions[i * 3 + 2] += vel[i * 3 + 2] * dt;
        if (life[i] <= 0) positions[iy] = -9999;
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}


/* ------------------------------------------------------------------ *
 * Tyre tracks pressed into the snow
 * ------------------------------------------------------------------ */

function trackTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 128, 256);
  // soft smudge down the middle
  const g = ctx.createLinearGradient(0, 0, 128, 0);
  g.addColorStop(0, 'rgba(70,82,96,0)');
  g.addColorStop(0.2, 'rgba(70,82,96,0.85)');
  g.addColorStop(0.8, 'rgba(70,82,96,0.85)');
  g.addColorStop(1, 'rgba(70,82,96,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 256);
  // tread bars
  ctx.fillStyle = 'rgba(40,50,62,0.55)';
  for (let i = 0; i < 12; i++) {
    ctx.fillRect(14, i * 22 + 4, 100, 8);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createTracks(count = 900) {
  const geo = new THREE.PlaneGeometry(0.62, 1.25);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: trackTexture(),
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    fog: true,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.frustumCulled = false;
  mesh.count = count;
  const hide = new THREE.Matrix4().makeScale(0.0001, 0.0001, 0.0001);
  for (let i = 0; i < count; i++) mesh.setMatrixAt(i, hide);
  mesh.instanceMatrix.needsUpdate = true;

  let cursor = 0;
  const last = new Map();
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3(1, 1, 1);

  return {
    object: mesh,
    mark(index, x, y, z, heading) {
      const key = index;
      const prev = last.get(key);
      if (prev) {
        const dx = x - prev.x;
        const dz = z - prev.z;
        if (dx * dx + dz * dz < 0.36) return;
      }
      last.set(key, { x, z });
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), heading);
      pos.set(x, y + 0.05, z);
      m.compose(pos, q, scl);
      mesh.setMatrixAt(cursor, m);
      cursor = (cursor + 1) % count;
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
