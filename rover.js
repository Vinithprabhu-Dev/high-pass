import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* Local space: +Z is forward, +Y up, +X right. Root origin sits at the
   chassis centre of mass. */

export const WHEEL_RADIUS = 1.05;
export const MOUNT_Y = -0.25;
export const SUSP_REST = 0.95;
export const SUSP_MIN = 0.48;
export const SUSP_MAX = 1.5;

const AXLES = [3.6, 1.2, -1.2, -3.6];
const HALF_TRACK = 2.3;

const UP = new THREE.Vector3(0, 1, 0);

/* ------------------------------------------------------------------ */

const M = {
  white: new THREE.MeshStandardMaterial({ color: 0xdedacf, roughness: 0.62, metalness: 0.08 }),
  whiteDirty: new THREE.MeshStandardMaterial({ color: 0xcfcabd, roughness: 0.72, metalness: 0.06 }),
  red: new THREE.MeshStandardMaterial({ color: 0xa8271f, roughness: 0.55, metalness: 0.12 }),
  redDark: new THREE.MeshStandardMaterial({ color: 0x6d1b16, roughness: 0.62, metalness: 0.14 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x26272a, roughness: 0.52, metalness: 0.72 }),
  darker: new THREE.MeshStandardMaterial({ color: 0x141517, roughness: 0.66, metalness: 0.5 }),
  metal: new THREE.MeshStandardMaterial({ color: 0x9aa1a8, roughness: 0.34, metalness: 0.95 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x121214, roughness: 0.96, metalness: 0.02 }),
  glass: new THREE.MeshStandardMaterial({
    color: 0x5d7f92,
    roughness: 0.14,
    metalness: 0.55,
    emissive: 0x2a4a5c,
    emissiveIntensity: 0.55,
    envMapIntensity: 1.2,
  }),
  yellow: new THREE.MeshStandardMaterial({ color: 0x8a7648, roughness: 0.62, metalness: 0.45 }),
  spring: new THREE.MeshStandardMaterial({ color: 0xd9a52c, roughness: 0.35, metalness: 0.8 }),
  lamp: new THREE.MeshStandardMaterial({
    color: 0xfff0cc,
    emissive: 0xffc46b,
    emissiveIntensity: 2.6,
    roughness: 0.3,
  }),
  lampRed: new THREE.MeshStandardMaterial({
    color: 0xff4a3a,
    emissive: 0xd4241a,
    emissiveIntensity: 2.2,
    roughness: 0.4,
  }),
};

/* ------------------------------------------------------------------ *
 * Static geometry builder: everything that never moves is merged per
 * material, so the whole truck costs a handful of draw calls.
 * ------------------------------------------------------------------ */

class PartBuilder {
  constructor() {
    this.buckets = new Map();
  }

  _push(geo, mat) {
    let list = this.buckets.get(mat);
    if (!list) this.buckets.set(mat, (list = []));
    list.push(geo);
  }

  box(w, h, d, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
    const g = new THREE.BoxGeometry(w, h, d);
    g.applyMatrix4(new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
      new THREE.Vector3(1, 1, 1),
    ));
    this._push(g, mat);
    return this;
  }

  cyl(rTop, rBot, h, seg, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, seg);
    g.applyMatrix4(new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
      new THREE.Vector3(1, 1, 1),
    ));
    this._push(g, mat);
    return this;
  }

  build(group) {
    for (const [mat, list] of this.buckets) {
      const merged = mergeGeometries(list, false);
      if (!merged) continue;
      merged.computeVertexNormals();
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
      list.forEach((g) => g.dispose());
    }
    this.buckets.clear();
  }
}

/* ------------------------------------------------------------------ *
 * Shared dynamic geometry
 * ------------------------------------------------------------------ */

function makeTireGeometry() {
  const parts = [];
  const tire = new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, 0.9, 30, 1, false);
  tire.rotateZ(Math.PI / 2);
  parts.push(tire);

  // chunky tread blocks
  const blocks = 22;
  for (let i = 0; i < blocks; i++) {
    const a = (i / blocks) * Math.PI * 2;
    const g = new THREE.BoxGeometry(0.86, 0.16, 0.3);
    const r = WHEEL_RADIUS + 0.015;
    g.applyMatrix4(new THREE.Matrix4().compose(
      new THREE.Vector3(0, Math.cos(a) * r, Math.sin(a) * r),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(-a, 0, 0)),
      new THREE.Vector3(1, 1, 1),
    ));
    parts.push(g);
  }
  const merged = mergeGeometries(parts, false);
  merged.computeVertexNormals();
  parts.forEach((g) => g.dispose());
  return merged;
}

function makeRimGeometry() {
  const parts = [];
  const disc = new THREE.CylinderGeometry(0.52, 0.52, 0.92, 24);
  disc.rotateZ(Math.PI / 2);
  parts.push(disc);
  const hub = new THREE.CylinderGeometry(0.24, 0.24, 1.0, 16);
  hub.rotateZ(Math.PI / 2);
  parts.push(hub);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const bolt = new THREE.CylinderGeometry(0.055, 0.055, 1.02, 6);
    bolt.rotateZ(Math.PI / 2);
    bolt.translate(0, Math.cos(a) * 0.34, Math.sin(a) * 0.34);
    parts.push(bolt);
  }
  // sidewall ring on the outer face
  const ring = new THREE.TorusGeometry(0.78, 0.07, 6, 26);
  ring.rotateY(Math.PI / 2);
  ring.translate(0.46, 0, 0);
  parts.push(ring);
  const merged = mergeGeometries(parts, false);
  merged.computeVertexNormals();
  parts.forEach((g) => g.dispose());
  return merged;
}

function makeSpringGeometry() {
  // helix hanging down from the origin, unit length, so it can be scaled
  const pts = [];
  const turns = 7;
  const steps = 130;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = t * turns * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * 0.2, -t, Math.sin(a) * 0.2));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, 220, 0.045, 6, false);
}

const unitCyl = new THREE.CylinderGeometry(1, 1, 1, 8);

/* ------------------------------------------------------------------ *
 * Decal texture for the flanks
 * ------------------------------------------------------------------ */

function makeDecalTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, c.width, c.height);

  ctx.fillStyle = '#a8271f';
  ctx.fillRect(0, 176, c.width, 26);
  ctx.fillRect(0, 216, c.width, 8);

  ctx.strokeStyle = 'rgba(40,40,40,0.35)';
  ctx.lineWidth = 3;
  for (let i = 1; i < 8; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 128, 0);
    ctx.lineTo(i * 128, 176);
    ctx.stroke();
  }

  ctx.fillStyle = '#2a2a2a';
  ctx.font = 'bold 118px Helvetica, Arial, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText('08', 60, 96);

  ctx.fillStyle = '#a8271f';
  ctx.font = 'bold 46px Helvetica, Arial, sans-serif';
  ctx.fillText('HIGH PASS', 240, 96);

  ctx.fillStyle = 'rgba(30,30,30,0.55)';
  ctx.font = 'bold 26px Helvetica, Arial, sans-serif';
  ctx.fillText('EXPEDITION DIVISION', 244, 146);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/* ------------------------------------------------------------------ *
 * Build the rover
 * ------------------------------------------------------------------ */

export function buildRover() {
  const root = new THREE.Group();
  const pb = new PartBuilder();

  const halfW = 1.78;

  /* ---- chassis rails ---- */
  for (const sx of [-1, 1]) {
    pb.box(0.26, 0.5, 9.9, M.darker, sx * 0.95, -0.42, -0.2);
  }
  for (let i = 0; i < 6; i++) {
    pb.box(2.1, 0.2, 0.24, M.dark, 0, -0.42, -4.3 + i * 1.62);
  }

  /* ---- main body ---- */
  pb.box(halfW * 2, 1.95, 6.6, M.white, 0, 0.92, -0.85);
  pb.box(halfW * 2 + 0.04, 0.62, 6.2, M.red, 0, 0.42, -0.85);
  pb.box(halfW * 2 + 0.02, 0.2, 5.4, M.redDark, 0, 1.72, -0.9);
  pb.box(halfW * 2 - 0.16, 0.12, 6.4, M.whiteDirty, 0, 1.94, -0.85);

  /* ---- roof deck and rails ---- */
  for (const sx of [-1, 1]) {
    pb.box(0.07, 0.1, 6.2, M.metal, sx * 1.5, 2.12, -0.85);
    for (let i = 0; i < 5; i++) {
      pb.cyl(0.045, 0.045, 0.26, 6, M.metal, sx * 1.5, 2.0, -3.5 + i * 1.35);
    }
  }
  pb.box(3.0, 0.08, 0.1, M.metal, 0, 2.14, -3.9);

  /* ---- cab ---- */
  pb.box(3.16, 1.6, 2.6, M.white, 0, 1.42, 3.3);
  pb.box(3.2, 0.12, 2.7, M.whiteDirty, 0, 2.24, 3.3);
  pb.box(3.2, 0.24, 2.66, M.red, 0, 0.68, 3.3);
  // windscreen + side glass
  pb.box(2.78, 1.12, 0.12, M.glass, 0, 1.56, 4.58, -0.2, 0, 0);
  for (const sx of [-1, 1]) {
    pb.box(0.1, 0.86, 1.5, M.glass, sx * 1.56, 1.56, 3.42);
    pb.box(0.12, 0.9, 0.5, M.glass, sx * 1.52, 1.5, 2.24);
  }
  pb.box(2.5, 0.86, 0.1, M.glass, 0, 1.54, 2.06);

  /* ---- nose ---- */
  pb.box(3.2, 0.62, 0.5, M.dark, 0, 0.42, 4.9);
  pb.box(2.9, 0.3, 0.34, M.metal, 0, 0.14, 4.95);
  pb.box(2.3, 0.72, 0.16, M.darker, 0, 1.02, 4.72);
  for (let i = 0; i < 4; i++) {
    pb.box(2.1, 0.07, 0.2, M.metal, 0, 0.78 + i * 0.17, 4.75);
  }
  for (const sx of [-1, 1]) {
    pb.cyl(0.19, 0.19, 0.1, 14, M.lamp, sx * 1.02, 1.02, 4.82, Math.PI / 2, 0, 0);
    pb.cyl(0.12, 0.12, 0.1, 12, M.lampRed, sx * 1.34, 0.55, 4.82, Math.PI / 2, 0, 0);
  }

  /* ---- light bar ---- */
  pb.box(1.5, 0.14, 0.22, M.dark, 0, 2.36, 3.95);
  for (let i = 0; i < 4; i++) {
    pb.cyl(0.1, 0.1, 0.1, 12, M.lamp, -0.52 + i * 0.35, 2.36, 4.02, Math.PI / 2, 0, 0);
  }
  for (const sx of [-1, 1]) {
    pb.box(0.06, 0.24, 0.12, M.metal, sx * 0.7, 2.24, 3.95);
  }

  /* ---- side kit: tanks, boxes, steps ---- */
  for (const sx of [-1, 1]) {
    pb.cyl(0.34, 0.34, 1.75, 14, M.metal, sx * 1.62, -0.05, -2.55, Math.PI / 2, 0, 0);
    pb.cyl(0.36, 0.36, 0.1, 14, M.dark, sx * 1.62, -0.05, -1.6, Math.PI / 2, 0, 0);
    pb.box(0.16, 0.66, 1.5, M.darker, sx * 1.8, 0.12, 0.1);
    pb.box(0.1, 0.5, 1.2, M.red, sx * 1.78, 0.15, 1.5);
    pb.box(0.5, 0.08, 1.1, M.metal, sx * 1.5, -0.6, 1.2);
    // hydraulic ram detail
    pb.cyl(0.08, 0.08, 1.1, 8, M.red, sx * 1.6, 0.75, -1.1, 0.3, 0, 0);
  }

  /* ---- exhaust + antennas ---- */
  pb.cyl(0.13, 0.15, 1.35, 10, M.darker, -1.32, 2.4, -0.1);
  pb.cyl(0.18, 0.18, 0.1, 10, M.dark, -1.32, 3.08, -0.1);
  pb.cyl(0.02, 0.02, 1.3, 6, M.metal, 1.1, 2.75, 0.6);
  pb.cyl(0.02, 0.02, 1.0, 6, M.metal, 0.7, 2.6, 0.2);

  /* ---- cargo on the rear deck ---- */
  pb.box(1.05, 0.72, 1.05, M.whiteDirty, -0.85, 2.42, -3.3);
  pb.box(1.05, 0.08, 1.05, M.red, -0.85, 2.8, -3.3);
  pb.box(0.85, 0.62, 0.85, M.dark, 0.35, 2.38, -3.5);
  pb.cyl(0.33, 0.33, 0.9, 12, M.metal, 0.95, 2.5, -2.3, 0, 0, 0);
  pb.cyl(0.33, 0.33, 0.9, 12, M.red, 0.95, 2.5, -3.3, 0, 0, 0);
  pb.box(2.4, 0.1, 0.1, M.metal, 0, 2.86, -4.1);
  for (const sx of [-1, 1]) {
    pb.box(0.08, 0.5, 0.08, M.metal, sx * 1.15, 2.6, -4.1);
  }

  /* ---- rear deck ---- */
  pb.box(3.1, 0.5, 1.4, M.whiteDirty, 0, 1.72, -4.3);
  pb.cyl(0.2, 0.2, 1.2, 10, M.dark, 0, 1.98, -4.5, 0, 0, Math.PI / 2);
  pb.box(0.9, 0.5, 0.6, M.dark, -0.9, 2.0, -4.3);
  // spare wheel
  pb.cyl(0.62, 0.62, 0.42, 18, M.rubber, 0, 1.1, -5.35, Math.PI / 2, 0, 0);
  pb.cyl(0.3, 0.3, 0.46, 12, M.yellow, 0, 1.1, -5.35, Math.PI / 2, 0, 0);
  // rear bumper + lights
  pb.box(3.2, 0.34, 0.36, M.dark, 0, 0.32, -5.3);
  for (const sx of [-1, 1]) {
    pb.box(0.28, 0.18, 0.1, M.lampRed, sx * 1.2, 0.62, -5.28);
  }
  // ladder
  for (const sx of [-1, 1]) {
    pb.box(0.06, 1.5, 0.06, M.metal, 1.35 + sx * 0.24, 0.9, -5.05);
  }
  for (let i = 0; i < 5; i++) {
    pb.box(0.5, 0.05, 0.05, M.metal, 1.35, 0.32 + i * 0.32, -5.05);
  }

  pb.build(root);

  /* ---- flank decals ---- */
  const decalTex = makeDecalTexture();
  const decalMat = new THREE.MeshStandardMaterial({
    map: decalTex,
    transparent: true,
    roughness: 0.6,
    metalness: 0.1,
    depthWrite: false,
  });
  for (const sx of [-1, 1]) {
    const geo = new THREE.PlaneGeometry(5.4, 1.35);
    const decal = new THREE.Mesh(geo, decalMat);
    decal.position.set(sx * (halfW + 0.012), 1.0, -0.85);
    decal.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
    root.add(decal);
  }

  /* ---- wheels + suspension ---- */
  const tireGeo = makeTireGeometry();
  const rimGeo = makeRimGeometry();
  const springGeo = makeSpringGeometry();

  const wheels = [];
  let index = 0;
  for (let a = 0; a < AXLES.length; a++) {
    const z = AXLES[a];
    const steerable = a === 0 || a === 3;
    for (const sx of [-1, 1]) {
      const mount = new THREE.Vector3(sx * HALF_TRACK, MOUNT_Y, z);

      const steerPivot = new THREE.Group();
      steerPivot.position.copy(mount);
      root.add(steerPivot);

      const wheelGroup = new THREE.Group();
      wheelGroup.position.set(0, -SUSP_REST, 0);
      steerPivot.add(wheelGroup);

      const tire = new THREE.Mesh(tireGeo, M.rubber);
      tire.castShadow = true;
      tire.receiveShadow = true;
      wheelGroup.add(tire);

      const rim = new THREE.Mesh(rimGeo, M.yellow);
      rim.castShadow = true;
      wheelGroup.add(rim);

      // arms (repositioned every frame)
      const lowerArm = new THREE.Mesh(unitCyl, M.red);
      const upperArm = new THREE.Mesh(unitCyl, M.redDark);
      const spring = new THREE.Mesh(springGeo, M.spring);
      const damper = new THREE.Mesh(unitCyl, M.metal);
      for (const m of [lowerArm, upperArm, spring, damper]) {
        m.castShadow = true;
        root.add(m);
      }

      wheels.push({
        index: index++,
        mount,
        steerPivot,
        wheelGroup,
        tire,
        rim,
        lowerArm,
        upperArm,
        spring,
        damper,
        sx,
        z,
        steerable,
        isFront: z > 0,
        suspLen: SUSP_REST,
        spin: 0,
        contact: true,
        // chassis-side arm anchors
        armAnchor: new THREE.Vector3(sx * 1.28, -0.55, z + 0.62),
        armAnchorUpper: new THREE.Vector3(sx * 1.24, 0.18, z - 0.1),
        springAnchor: new THREE.Vector3(sx * 1.62, 0.42, z),
      });
    }
  }

  const _a = new THREE.Vector3();
  const _b = new THREE.Vector3();
  const _dir = new THREE.Vector3();

  function orient(mesh, from, to, radius) {
    _dir.subVectors(to, from);
    const len = _dir.length();
    if (len < 1e-5) return;
    mesh.position.copy(from).addScaledVector(_dir, 0.5);
    mesh.quaternion.setFromUnitVectors(UP, _dir.normalize());
    mesh.scale.set(radius, len, radius);
  }

  function updateWheelVisual(w, suspLen, steerAngle) {
    w.suspLen = suspLen;
    w.steerPivot.rotation.y = steerAngle;
    w.wheelGroup.position.y = -suspLen;

    const hub = _a.set(w.mount.x, w.mount.y - suspLen, w.mount.z);
    const hubInner = _b.set(w.mount.x - w.sx * 0.42, w.mount.y - suspLen + 0.05, w.mount.z);

    orient(w.lowerArm, w.armAnchor, hubInner, 0.085);
    orient(w.upperArm, w.armAnchorUpper, hubInner, 0.07);

    // coil spring from the chassis anchor down to the hub
    const springTop = w.springAnchor;
    const springBottom = new THREE.Vector3(
      w.mount.x - w.sx * 0.12,
      w.mount.y - suspLen + 0.3,
      w.mount.z,
    );
    const springLen = springTop.distanceTo(springBottom);
    w.spring.position.copy(springTop);
    w.spring.scale.set(1, springLen, 1);
    _dir.subVectors(springBottom, springTop).normalize();
    w.spring.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), _dir);

    // damper rod inside the spring
    const dTop = new THREE.Vector3(springTop.x, springTop.y - 0.1, springTop.z);
    orient(w.damper, dTop, springBottom, 0.055);
  }

  function setSpin(w, spin) {
    w.spin = spin;
    w.tire.rotation.x = spin;
    w.rim.rotation.x = spin;
  }

  return { root, wheels, updateWheelVisual, setSpin, materials: M };
}
