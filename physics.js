import * as THREE from 'three';
import { terrainHeight, terrainNormal } from './terrain.js';
import { clamp, lerp, smoothstep } from './utils.js';
import { WHEEL_RADIUS, SUSP_REST, SUSP_MIN, SUSP_MAX } from './rover.js';

const GRAVITY = 17.0; // heavier than life, so the machine settles fast
const SPRING_K = 118000;
const SPRING_C = 8200;
const MAX_SPRING_FORCE = 320000;
const ENGINE_FORCE = 4400; // per driven wheel
const BOOST_MULT = 1.85;
const MU = 1.15;
const MAX_SPEED = 33;

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qInv = new THREE.Quaternion();
const _m = new THREE.Matrix4();

export class RoverBody {
  constructor(model) {
    this.model = model;
    this.position = new THREE.Vector3();
    this.quaternion = new THREE.Quaternion();
    this.velocity = new THREE.Vector3();
    this.angularVelocity = new THREE.Vector3();

    this.mass = 8200;
    const w = 4.6;
    const h = 3.4;
    const l = 10.6;
    const m = this.mass;
    this.invInertia = new THREE.Vector3(
      12 / (m * (h * h + l * l)),
      12 / (m * (w * w + l * l)),
      12 / (m * (h * h + w * w)),
    );

    this.wheels = model.wheels.map((w2) => ({
      mount: w2.mount.clone(),
      sx: w2.sx,
      z: w2.z,
      steerable: w2.steerable,
      isFront: w2.isFront,
      suspLen: SUSP_REST,
      contact: false,
      spin: 0,
      compression: 0,
      slip: 0,
    }));

    this.steerAngle = 0;
    this.throttle = 0;
    this.brakeInput = 0;
    this.boost = false;
    this.speed = 0;
    this.forwardSpeed = 0;
    this.grounded = 0;

    this._force = new THREE.Vector3();
    this._torque = new THREE.Vector3();

    this.contacts = []; // for spray fx
  }

  reset(x, z, heading = 0) {
    const y = terrainHeight(x, z) + 2.6;
    this.position.set(x, y, z);
    this.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), heading);
    this.velocity.set(0, 0, 0);
    this.angularVelocity.set(0, 0, 0);
    this.steerAngle = 0;
    this.wheels.forEach((w) => {
      w.suspLen = SUSP_REST;
      w.spin = 0;
    });
  }

  setInput({ throttle, brake, steer, boost }) {
    this.throttle = throttle;
    this.brakeInput = brake;
    this.boost = boost;
    this.steerInput = steer;
  }

  /* -------- ground sampling along the chassis-down axis -------- */
  _groundAlong(mount, down) {
    let t = SUSP_REST + WHEEL_RADIUS;
    for (let i = 0; i < 3; i++) {
      const px = mount.x + down.x * t;
      const pz = mount.z + down.z * t;
      const gy = terrainHeight(px, pz);
      t = (gy - mount.y) / Math.min(down.y, -0.25);
      if (t < 0) t = 0;
    }
    return t;
  }

  update(dt) {
    const steps = Math.min(6, Math.max(1, Math.ceil(dt / (1 / 120))));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) this._substep(h);
    this.model.root.position.copy(this.position);
    this.model.root.quaternion.copy(this.quaternion);
    this.speed = this.velocity.length();
  }

  _substep(dt) {
    const f = this._force.set(0, -GRAVITY * this.mass, 0);
    const tq = this._torque.set(0, 0, 0);

    _q.copy(this.quaternion);
    _qInv.copy(_q).invert();

    const up = _v.set(0, 1, 0).applyQuaternion(_q);
    const down = _v2.set(0, -1, 0).applyQuaternion(_q);
    const forwardBase = _v3.set(0, 0, 1).applyQuaternion(_q);

    // steering
    const speedFactor = clamp(this.speed / 26, 0, 1);
    const maxSteer = lerp(0.46, 0.15, speedFactor);
    const targetSteer = (this.steerInput || 0) * maxSteer;
    this.steerAngle = lerp(this.steerAngle, targetSteer, 1 - Math.exp(-9 * dt));

    let grounded = 0;
    this.contacts.length = 0;

    for (let i = 0; i < this.wheels.length; i++) {
      const w = this.wheels[i];
      const mount = w.mount.clone().applyQuaternion(_q).add(this.position);

      const t = this._groundAlong(mount, down);
      const suspLen = t - WHEEL_RADIUS;
      w.suspLen = suspLen;

      const contact = suspLen <= SUSP_MAX && suspLen > -0.4;
      w.contact = contact;

      // velocity of the mount point
      const rMount = mount.clone().sub(this.position);
      const vMount = this.velocity.clone().add(this.angularVelocity.clone().cross(rMount));

      if (contact) {
        grounded++;
        const compression = clamp(SUSP_REST - suspLen, 0, SUSP_REST - SUSP_MIN + 0.3);
        w.compression = compression;
        const closing = vMount.dot(down); // positive while compressing
        let springF = SPRING_K * compression + SPRING_C * closing;
        springF = clamp(springF, 0, MAX_SPRING_FORCE);

        // push the chassis up along -down at the mount
        const upF = down.clone().multiplyScalar(-springF);
        f.add(upF);
        tq.add(rMount.clone().cross(upF));

        // contact frame
        const groundN = terrainNormal(mount.x + down.x * suspLen, mount.z + down.z * suspLen).clone();
        const contactPoint = mount.clone().addScaledVector(down, suspLen);

        // steering angle: front axle steers, rear axle counter-steers a little
        let steer = 0;
        if (w.steerable) steer = w.isFront ? this.steerAngle : -this.steerAngle * 0.55;

        const fwd = forwardBase.clone().applyAxisAngle(up, steer);
        fwd.addScaledVector(groundN, -fwd.dot(groundN)).normalize();

        const rContact = contactPoint.clone().sub(this.position);
        const vContact = this.velocity.clone().add(this.angularVelocity.clone().cross(rContact));

        const vFwd = vContact.dot(fwd);
        this.forwardSpeed = vFwd;

        const gripMax = MU * springF;

        // drive
        let drive = 0;
        const boosting = this.boost ? BOOST_MULT : 1;
        if (this.throttle > 0 && vFwd < MAX_SPEED) {
          drive = this.throttle * ENGINE_FORCE * boosting;
        } else if (this.throttle < 0) {
          drive = this.throttle * ENGINE_FORCE * 0.8; // reverse
        }
        if (this.brakeInput > 0) {
          drive += -Math.sign(vFwd) * ENGINE_FORCE * 1.4 * this.brakeInput;
        }
        // hold still on a slope when nobody is asking it to move
        if (this.throttle === 0 && this.brakeInput === 0 && Math.abs(vFwd) < 2.5) {
          drive += -vFwd * 2600;
        }
        drive = clamp(drive, -gripMax, gripMax);

        const driveF = fwd.clone().multiplyScalar(drive);
        f.add(driveF);
        tq.add(rContact.clone().cross(driveF));

        // lateral friction: kill sideways sliding
        const lateral = vContact.clone().addScaledVector(groundN, -vContact.dot(groundN));
        lateral.addScaledVector(fwd, -lateral.dot(fwd));
        const latSpeed = lateral.length();
        if (latSpeed > 0.001) {
          const latDir = lateral.clone().normalize();
          const latF = clamp(latSpeed * 4200, 0, gripMax * 0.95);
          const lf = latDir.multiplyScalar(-latF);
          f.add(lf);
          tq.add(rContact.clone().cross(lf));
        }
        w.slip = Math.max(0, latSpeed - 1.2) + Math.max(0, Math.abs(vFwd) - 12) * 0.15;

        // rolling resistance
        const roll = -Math.sign(vFwd) * Math.min(Math.abs(vFwd) * 90, 1400);
        const rf = fwd.clone().multiplyScalar(roll);
        f.add(rf);

        this.contacts.push({
          x: contactPoint.x,
          y: contactPoint.y,
          z: contactPoint.z,
          slip: w.slip,
          index: i,
        });
      } else {
        w.compression = 0;
        w.slip = 0;
      }

      // wheel spin from ground speed
      const spinSpeed = w.contact ? vMount.dot(forwardBase) / WHEEL_RADIUS : this.throttle * 6;
      w.spin += spinSpeed * dt;
    }

    this.grounded = grounded;

    // chassis probes so the body cannot sink through the ground
    const probes = [
      [1.55, -0.62, 4.9],
      [-1.55, -0.62, 4.9],
      [1.55, -0.62, -5.1],
      [-1.55, -0.62, -5.1],
      [0, -0.62, 0],
    ];
    for (const p of probes) {
      const wp = new THREE.Vector3(p[0], p[1], p[2]).applyQuaternion(_q).add(this.position);
      const gy = terrainHeight(wp.x, wp.z);
      const pen = gy - wp.y;
      if (pen > 0) {
        const vp = this.velocity.clone().add(
          this.angularVelocity.clone().cross(wp.clone().sub(this.position)),
        );
        const push = Math.min(pen * 260000 - vp.y * 9000, 400000);
        if (push > 0) {
          const pf = new THREE.Vector3(0, push, 0);
          f.add(pf);
          tq.add(wp.clone().sub(this.position).cross(pf));
          // scrub horizontal velocity so it does not rocket along the surface
          this.velocity.x *= 1 - Math.min(0.5, dt * 8);
          this.velocity.z *= 1 - Math.min(0.5, dt * 8);
        }
      }
    }

    // integrate
    this.velocity.addScaledVector(f, dt / this.mass);
    this.velocity.multiplyScalar(1 - Math.min(0.3, 0.06 * dt));

    const tLocal = tq.clone().applyQuaternion(_qInv);
    tLocal.multiply(this.invInertia);
    const dOmega = tLocal.applyQuaternion(_q);
    this.angularVelocity.addScaledVector(dOmega, dt);
    this.angularVelocity.multiplyScalar(1 - Math.min(0.4, 0.9 * dt));
    const maxOmega = 6;
    if (this.angularVelocity.length() > maxOmega) {
      this.angularVelocity.setLength(maxOmega);
    }

    this.position.addScaledVector(this.velocity, dt);

    // integrate orientation
    const w4 = this.angularVelocity;
    const dq = new THREE.Quaternion(w4.x * 0.5 * dt, w4.y * 0.5 * dt, w4.z * 0.5 * dt, 0);
    dq.multiply(this.quaternion);
    this.quaternion.x += dq.x;
    this.quaternion.y += dq.y;
    this.quaternion.z += dq.z;
    this.quaternion.w += dq.w;
    this.quaternion.normalize();

    // keep it inside the world
    const limit = 400;
    if (Math.abs(this.position.x) > limit || Math.abs(this.position.z) > limit) {
      this.position.x = clamp(this.position.x, -limit, limit);
      this.position.z = clamp(this.position.z, -limit, limit);
      this.velocity.multiplyScalar(0.2);
    }
  }

  syncVisuals() {
    for (let i = 0; i < this.wheels.length; i++) {
      const w = this.wheels[i];
      const vw = this.model.wheels[i];
      let steer = 0;
      if (w.steerable) steer = w.isFront ? this.steerAngle : -this.steerAngle * 0.55;
      this.model.updateWheelVisual(vw, clamp(w.suspLen, SUSP_MIN, SUSP_MAX + 0.25), steer);
      this.model.setSpin(vw, w.spin);
    }
  }

  get altitude() {
    return terrainHeight(this.position.x, this.position.z);
  }
}
