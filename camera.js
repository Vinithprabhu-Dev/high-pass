import * as THREE from 'three';
import { clamp, damp } from './utils.js';
import { terrainHeight } from './terrain.js';

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _q = new THREE.Quaternion();

export const CAMERA_MODES = ['chase', 'suspension', 'cinematic', 'cockpit'];

export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.mode = 'chase';
    this.orbit = 0;
    this.pitch = 0.06;
    this.distance = 1;
    this.cinematicAngle = 0;
    this.focus = new THREE.Vector3();
    this.initialised = false;
    this.shake = 0;
  }

  cycle() {
    const i = CAMERA_MODES.indexOf(this.mode);
    this.mode = CAMERA_MODES[(i + 1) % CAMERA_MODES.length];
    this.initialised = false;
    return this.mode;
  }

  setMode(mode) {
    if (CAMERA_MODES.includes(mode)) {
      this.mode = mode;
      this.initialised = false;
    }
  }

  update(dt, body, model, speedNorm) {
    const cam = this.camera;
    const pos = body.position;
    const quat = body.quaternion;

    let desiredPos = _v;
    let lookAt = _v2;

    if (this.mode === 'chase') {
      const back = 16.5 * this.distance;
      const height = 6.2 + this.pitch * 8;
      const offset = new THREE.Vector3(
        Math.sin(this.orbit) * back,
        height,
        -Math.cos(this.orbit) * back,
      ).applyQuaternion(quat);
      desiredPos.copy(pos).add(offset);
      lookAt.copy(pos).add(new THREE.Vector3(0, 1.9, 0).applyQuaternion(quat));
      lookAt.addScaledVector(new THREE.Vector3(0, 0, 1).applyQuaternion(quat), 5.5);
      cam.fov = damp(cam.fov, 52 + speedNorm * 12, 3, dt);
    } else if (this.mode === 'suspension') {
      const w = model.wheels[1];
      const wheelPos = new THREE.Vector3();
      w.wheelGroup.getWorldPosition(wheelPos);
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(quat);
      const back = new THREE.Vector3(0, 0, -1).applyQuaternion(quat);
      desiredPos
        .copy(wheelPos)
        .addScaledVector(right, 7.4 * this.distance)
        .addScaledVector(back, 3.2)
        .addScaledVector(new THREE.Vector3(0, 1, 0), 1.15 + this.pitch * 3);
      lookAt
        .copy(wheelPos)
        .addScaledVector(new THREE.Vector3(0, 1, 0), 0.45)
        .addScaledVector(new THREE.Vector3(0, 0, 1).applyQuaternion(quat), 0.6);
      cam.fov = damp(cam.fov, 44, 3, dt);
    } else if (this.mode === 'cinematic') {
      this.cinematicAngle += dt * 0.16;
      const radius = 20 * this.distance;
      desiredPos.set(
        pos.x + Math.cos(this.cinematicAngle) * radius,
        pos.y + 2.6 + Math.sin(this.cinematicAngle * 0.7) * 1.3,
        pos.z + Math.sin(this.cinematicAngle) * radius,
      );
      lookAt.copy(pos).add(new THREE.Vector3(0, 1.9, 0));
      cam.fov = damp(cam.fov, 38, 3, dt);
    } else {
      // cockpit
      const eye = new THREE.Vector3(0.62, 1.72, 3.95).applyQuaternion(quat).add(pos);
      desiredPos.copy(eye);
      lookAt.copy(pos).add(new THREE.Vector3(0.2, 1.5, 20).applyQuaternion(quat));
      cam.fov = damp(cam.fov, 64, 4, dt);
    }

    if (!this.initialised) {
      cam.position.copy(desiredPos);
      this.focus.copy(lookAt);
      this.initialised = true;
    } else {
      const lambda = this.mode === 'cockpit' ? 26 : this.mode === 'suspension' ? 9 : 4.2;
      cam.position.x = damp(cam.position.x, desiredPos.x, lambda, dt);
      cam.position.y = damp(cam.position.y, desiredPos.y, lambda, dt);
      cam.position.z = damp(cam.position.z, desiredPos.z, lambda, dt);
      this.focus.x = damp(this.focus.x, lookAt.x, 6, dt);
      this.focus.y = damp(this.focus.y, lookAt.y, 6, dt);
      this.focus.z = damp(this.focus.z, lookAt.z, 6, dt);
    }

    // never let the camera end up inside the mountain
    const ground = terrainHeight(cam.position.x, cam.position.z);
    if (cam.position.y < ground + 1.6) cam.position.y = ground + 1.6;

    cam.lookAt(this.focus);
    cam.updateProjectionMatrix();
  }

  addOrbit(dx, dy) {
    this.orbit = clamp(this.orbit + dx * 0.005, -1.2, 1.2);
    this.pitch = clamp(this.pitch + dy * 0.004, -0.3, 1.1);
  }

  zoom(delta) {
    this.distance = clamp(this.distance + delta, 0.55, 2.2);
  }
}
