import * as THREE from 'three';

export const SUN_DIR = new THREE.Vector3(0.62, 0.30, 0.72).normalize();

export function createSky() {
  const geo = new THREE.SphereGeometry(4200, 32, 20);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x3d6ca6) },
      midColor: { value: new THREE.Color(0x9fbfdd) },
      horizonColor: { value: new THREE.Color(0xf6efe0) },
      sunDir: { value: SUN_DIR.clone() },
      sunColor: { value: new THREE.Color(0xfff2d6) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      uniform vec3 topColor, midColor, horizonColor, sunColor, sunDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, -1.0, 1.0);
        vec3 col = mix(horizonColor, midColor, smoothstep(-0.02, 0.28, h));
        col = mix(col, topColor, smoothstep(0.2, 0.85, h));
        float s = max(dot(d, normalize(sunDir)), 0.0);
        col += sunColor * pow(s, 900.0) * 2.2;
        col += sunColor * pow(s, 24.0) * 0.30;
        col += sunColor * pow(s, 3.0) * 0.06;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const sky = new THREE.Mesh(geo, mat);
  sky.frustumCulled = false;
  sky.renderOrder = -1;
  return sky;
}

export function createLights(scene) {
  const sun = new THREE.DirectionalLight(0xffe9c8, 4.4);
  sun.position.copy(SUN_DIR).multiplyScalar(180);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 320;
  const s = 34;
  sun.shadow.camera.left = -s;
  sun.shadow.camera.right = s;
  sun.shadow.camera.top = s;
  sun.shadow.camera.bottom = -s;
  sun.shadow.bias = -0.0007;
  sun.shadow.normalBias = 0.045;
  scene.add(sun);
  scene.add(sun.target);

  const hemi = new THREE.HemisphereLight(0xb4d2f0, 0x7d7466, 0.72);
  scene.add(hemi);

  const fill = new THREE.DirectionalLight(0xbcd4ef, 0.38);
  fill.position.set(90, 40, -120);
  scene.add(fill);

  return { sun, hemi, fill };
}

export function updateSunTarget(sun, focus) {
  sun.target.position.copy(focus);
  sun.position.copy(focus).addScaledVector(SUN_DIR, 170);
  sun.target.updateMatrixWorld();
  sun.updateMatrixWorld();
}
