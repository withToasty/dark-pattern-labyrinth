// Shared by the browser viewer (viewer/index.html) and the Remotion video (video/src).
// Pure three.js: no React. Everything is driven by t in [0, 1] so a frame always looks the same.
import * as THREE from 'three';

export const DURATION_S = 15;
export const FPS = 30;

export function parsePoints(buffer) {
  const n = buffer.byteLength / 16;
  const f = new Float32Array(buffer);
  const u = new Uint8Array(buffer);
  const positions = new Float32Array(n * 3);
  const colors = new Uint8Array(n * 3);
  for (let i = 0; i < n; i++) {
    positions[i * 3] = f[i * 4];
    positions[i * 3 + 1] = f[i * 4 + 1];
    positions[i * 3 + 2] = f[i * 4 + 2];
    colors[i * 3] = u[i * 16 + 12];
    colors[i * 3 + 1] = u[i * 16 + 13];
    colors[i * 3 + 2] = u[i * 16 + 14];
  }
  return { positions, colors, count: n };
}

// pointsFile: 'points.bin' (raw) or 'points.b64.txt' (same bytes as base64, for hosts that refuse .bin)
export async function loadSceneData(base, pointsFile = 'points.bin') {
  const [scene, buf] = await Promise.all([
    fetch(`${base}/scene.json`).then((r) => r.json()),
    pointsFile.endsWith('.txt')
      ? fetch(`${base}/${pointsFile}`).then((r) => r.text())
          .then((t) => Uint8Array.from(atob(t.trim()), (c) => c.charCodeAt(0)).buffer)
      : fetch(`${base}/${pointsFile}`).then((r) => r.arrayBuffer()),
  ]);
  return { ...scene, points: parsePoints(buf) };
}

export const DEFAULT_LOOK = {
  pointSize: 0.1,         // world units
  trailColor: 0xff2a2a,
  frustumSize: 0.55,
  startRadius: 1.5,       // x fitted distance
  endRadius: 1.0,
  startElevation: 10,     // degrees
  endElevation: 89.5,
  azimuthStart: -35,      // degrees
  azimuthSweep: 200,
  topDownFrom: 0.78,      // last ~3 s: hold overhead plan view
};

const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const ease2 = (x) => ease(ease(x));

function makePointMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uSize: { value: 0.06 }, uScale: { value: 1000 } },
    vertexShader: /* glsl */ `
      uniform float uSize; uniform float uScale;
      attribute vec3 color; varying vec3 vColor;
      void main() {
        vColor = color;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(uSize * uScale / -mv.z, 1.5, 24.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      void main() {
        vec2 d = gl_PointCoord - 0.5;
        float r = length(d);
        if (r > 0.5) discard;
        gl_FragColor = vec4(vColor * (1.15 - r * 0.6), 1.0);
      }`,
  });
}

function frustumGeometry(fovY, aspect, depth) {
  // COLMAP camera coords: x right, y down, z forward
  const h = Math.tan((fovY * Math.PI) / 360) * depth;
  const w = h * aspect;
  const c = [
    [0, 0, 0],
    [-w, -h, depth], [w, -h, depth], [w, h, depth], [-w, h, depth],
  ];
  const edges = [0, 1, 0, 2, 0, 3, 0, 4, 1, 2, 2, 3, 3, 4, 4, 1];
  const lines = new THREE.BufferGeometry().setAttribute(
    'position', new THREE.Float32BufferAttribute(edges.flatMap((i) => c[i]), 3));
  const faces = [0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1];
  const fill = new THREE.BufferGeometry().setAttribute(
    'position', new THREE.Float32BufferAttribute(faces.flatMap((i) => c[i]), 3));
  // little "up" triangle marks the top edge (y down => -h is top)
  return { lines, fill };
}

export function createPointCloudScene(data, look = {}) {
  const L = { ...DEFAULT_LOOK, ...look };
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(data.points.positions, 3));
  g.setAttribute('color', new THREE.BufferAttribute(data.points.colors, 3, true));
  const mat = makePointMaterial();
  mat.uniforms.uSize.value = L.pointSize;
  scene.add(new THREE.Points(g, mat));

  const cams = data.cameras;
  const trailPos = new Float32Array((cams.length + 1) * 3);
  const trailGeom = new THREE.BufferGeometry();
  trailGeom.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
  const trail = new THREE.Line(trailGeom, new THREE.LineBasicMaterial({ color: L.trailColor }));
  trail.frustumCulled = false;
  scene.add(trail);

  const fr = frustumGeometry(cams[0].fovY, cams[0].aspect, L.frustumSize);
  const frustum = new THREE.Group();
  frustum.add(new THREE.LineSegments(fr.lines, new THREE.LineBasicMaterial({ color: L.trailColor })));
  frustum.add(new THREE.Mesh(fr.fill, new THREE.MeshBasicMaterial({
    color: L.trailColor, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false })));
  frustum.matrixAutoUpdate = false;
  scene.add(frustum);

  const b = data.bounds;
  const target = new THREE.Vector3(0, (b.max[1] - b.min[1]) * 0.3, 0);
  const halfDiag = 0.5 * Math.hypot(b.max[0] - b.min[0], b.max[2] - b.min[2]);
  const videoDuration = data.video_duration || cams[cams.length - 1].time + 0.3;
  const tmpM = new THREE.Matrix4();

  function cameraState(t, aspect, fovY) {
    const hfov = 2 * Math.atan(Math.tan((fovY * Math.PI) / 360) * aspect);
    const fit = (halfDiag * 1.08) / Math.tan(Math.min(hfov, (fovY * Math.PI) / 180) / 2);
    const k = ease2(Math.min(1, t / L.topDownFrom));
    const az = THREE.MathUtils.degToRad(L.azimuthStart + L.azimuthSweep * k);
    const el = THREE.MathUtils.degToRad(
      THREE.MathUtils.lerp(L.startElevation, L.endElevation, ease(Math.min(1, Math.max(0, (t - 0.2) / (L.topDownFrom - 0.2))))));
    const r = fit * THREE.MathUtils.lerp(L.startRadius, L.endRadius, k);
    const pos = new THREE.Vector3(
      target.x + r * Math.cos(el) * Math.sin(az),
      target.y + r * Math.sin(el),
      target.z + r * Math.cos(el) * Math.cos(az));
    // up vector: world Y, blending toward "away from camera" as we go overhead (avoids flip)
    const away = new THREE.Vector3(-Math.sin(az), 0, -Math.cos(az));
    const w = ease(Math.min(1, Math.max(0, (THREE.MathUtils.radToDeg(el) - 45) / 40)));
    const up = new THREE.Vector3(0, 1, 0).lerp(away, w).normalize();
    return { pos, up };
  }

  function update(t, camera) {
    const st = cameraState(t, camera.aspect, camera.fov);
    camera.position.copy(st.pos);
    camera.up.copy(st.up);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();

    // where the phone was at this moment of the original video
    const vt = t * videoDuration;
    let i = 0;
    while (i < cams.length - 1 && cams[i + 1].time <= vt) i++;
    const j = Math.min(i + 1, cams.length - 1);
    const span = cams[j].time - cams[i].time;
    const a = span > 0 ? Math.min(1, Math.max(0, (vt - cams[i].time) / span)) : 0;
    const ci = new THREE.Vector3(...cams[i].center), cj = new THREE.Vector3(...cams[j].center);
    const cur = ci.clone().lerp(cj, a);
    for (let n = 0; n <= i; n++) trailPos.set(cams[n].center, n * 3);
    trailPos.set([cur.x, cur.y, cur.z], (i + 1) * 3);
    trailGeom.attributes.position.needsUpdate = true;
    trailGeom.setDrawRange(0, i + 2);

    const R = a < 0.5 ? cams[i].R : cams[j].R;
    tmpM.set(
      R[0][0], R[0][1], R[0][2], cur.x,
      R[1][0], R[1][1], R[1][2], cur.y,
      R[2][0], R[2][1], R[2][2], cur.z,
      0, 0, 0, 1);
    frustum.matrix.copy(tmpM);

    return { frameIndex: cams[i].index, totalFrames: data.total_frames, videoTime: vt };
  }

  function setViewportHeight(px, camera) {
    mat.uniforms.uScale.value = px / 2 / Math.tan((camera.fov * Math.PI) / 360);
  }

  return { scene, update, setViewportHeight, videoDuration };
}

export const fmtPoints = (n) => `${n.toLocaleString('en-US')} points`;
export const fmtFrame = (i, total) => `${String(i).padStart(3, '0')} / ${String(total).padStart(3, '0')}`;
