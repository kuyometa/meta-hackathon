// SafeTwin WebView 3D viewer (#58, ADR-0004 §4). Runs inside react-native-webview.
// three.js is bundled into the page by viewer/build.mjs, so nothing loads from the network.
//
// Bridge (typed on the RN side in src/viewer/messages.ts):
//   RN → page: window.__stViewer.receive({ type: 'loadRoom' | 'play' | 'pause' | 'seek', ... })
//   page → RN: ReactNativeWebView.postMessage(JSON) with type 'ready' | 'loaded' | 'fps' |
//              'ended' | 'error'
// Frame and units: contracts/scene (y up, metres, origin at the floor centre, +z front).

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

import { createClock, groundDisplacement, samplePose } from './playback.js';

const FPS_WINDOW_MS = 500;

function post(event) {
  const json = JSON.stringify(event);
  if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(json);
  else console.log('[viewer]', json); // desktop preview
}

function postError(message, detail) {
  post({ type: 'error', message: String(message), detail: detail ? String(detail) : undefined });
}

window.addEventListener('error', (e) => postError(e.message, e.filename + ':' + e.lineno));
window.addEventListener('unhandledrejection', (e) => postError('unhandled rejection', e.reason));

// --- renderer, camera, controls -------------------------------------------------------

const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#EEF2F5');

const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 100);
camera.position.set(0.5, 4.2, 6.8);

const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 0.8, 0);
controls.enableDamping = true;
controls.minDistance = 2;
controls.maxDistance = 14;
controls.maxPolarAngle = Math.PI * 0.49;
controls.update();

scene.add(new THREE.HemisphereLight('#ffffff', '#8a8f99', 1.6));
const sun = new THREE.DirectionalLight('#ffffff', 1.8);
sun.position.set(3, 6, 4);
scene.add(sun);

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / Math.max(1, h);
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// --- room -------------------------------------------------------------------------------

/** The whole room (floor, walls, objects) moves with the ground shake. */
const roomGroup = new THREE.Group();
scene.add(roomGroup);

/** objectId → { node: Object3D, twin: [7] } */
let objects = new Map();
/** objectId → flat pose array */
let tracks = new Map();
let poseFps = 60;
let ground = null;
const clock = createClock(0);

function disposeTree(node) {
  node.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) [].concat(o.material).forEach((m) => m.dispose());
  });
}

function addRoomShell(room) {
  const floorMat = new THREE.MeshStandardMaterial({ color: '#D9D4CC', roughness: 0.9 });
  const wallMat = new THREE.MeshStandardMaterial({ color: '#F7F5F2', roughness: 1 });
  const t = 0.06;
  const shell = [
    // floor
    [room.width, t, room.length, 0, -t / 2, 0, floorMat],
    // back wall (−z), left wall (−x), right wall (+x); the front (+z) stays open
    [room.width, room.height, t, 0, room.height / 2, -room.length / 2 - t / 2, wallMat],
    [t, room.height, room.length, -room.width / 2 - t / 2, room.height / 2, 0, wallMat],
    [t, room.height, room.length, room.width / 2 + t / 2, room.height / 2, 0, wallMat],
  ];
  for (const [w, h, d, x, y, z, mat] of shell) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    roomGroup.add(m);
  }
}

function makeBox(o) {
  const { width, height, depth } = o.size;
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(width, height, depth),
    new THREE.MeshStandardMaterial({ color: o.color || '#9AA5AD', roughness: 0.7 }),
  );
  mesh.position.y = height / 2; // object origin = base-footprint centre
  return mesh;
}

const gltfLoader = new GLTFLoader();

async function loadRoom(msg) {
  const t0 = performance.now();
  for (const child of [...roomGroup.children]) {
    roomGroup.remove(child);
    disposeTree(child);
  }
  objects = new Map();
  tracks = new Map();
  ground = null;
  clock.pause();
  clock.setDuration(0);

  addRoomShell(msg.room);

  let meshes = 0;
  const meshErrors = [];
  await Promise.all(
    msg.objects.map(async (o) => {
      const node = new THREE.Group();
      node.name = o.id;
      let body = null;
      if (o.mesh && o.mesh.uri) {
        try {
          const gltf = await gltfLoader.loadAsync(o.mesh.uri);
          body = gltf.scene; // same frame as the contract: metres, base-footprint origin
          meshes += 1;
        } catch (err) {
          meshErrors.push(o.id);
          postError('GLB load failed for ' + o.id + ', using its box', err && err.message);
        }
      }
      node.add(body || makeBox(o));
      const twin = [...o.position, ...o.quaternion];
      node.position.fromArray(o.position);
      node.quaternion.fromArray(o.quaternion);
      roomGroup.add(node);
      objects.set(o.id, { node, twin });
    }),
  );

  post({
    type: 'loaded',
    ms: Math.round(performance.now() - t0),
    objectCount: objects.size,
    meshCount: meshes,
    meshErrors,
  });
}

// --- playback ---------------------------------------------------------------------------

const scratch = new Array(7);

function applyPoses(t) {
  const d = groundDisplacement(ground, t);
  roomGroup.position.set(d[0], d[1], d[2]);
  for (const [id, { node, twin }] of objects) {
    const poses = tracks.get(id);
    const p = poses ? samplePose(poses, poseFps, t, scratch) : twin;
    if (!p) continue;
    node.position.set(p[0], p[1], p[2]);
    node.quaternion.set(p[3], p[4], p[5], p[6]);
  }
}

function setPoses(set) {
  poseFps = set.fps;
  ground = set.ground || null;
  tracks = new Map(set.tracks.map((tr) => [tr.objectId, tr.poses]));
  clock.setDuration(set.durationSec);
  clock.seek(0);
}

function receive(msg) {
  try {
    switch (msg && msg.type) {
      case 'loadRoom':
        loadRoom(msg).catch((err) => postError('loadRoom failed', err && err.message));
        break;
      case 'play':
        if (msg.poses) setPoses(msg.poses);
        clock.play();
        break;
      case 'pause':
        clock.pause();
        break;
      case 'seek':
        clock.seek(msg.t);
        break;
      default:
        postError('unknown message type', msg && msg.type);
    }
  } catch (err) {
    postError('receive failed', err && err.message);
  }
}

window.__stViewer = { receive };

// --- render loop + FPS ------------------------------------------------------------------

let frames = 0;
let windowStart = performance.now();

function frame(now) {
  if (clock.tick(now)) post({ type: 'ended', t: clock.t });
  applyPoses(clock.t);
  controls.update();
  renderer.render(scene, camera);

  frames += 1;
  if (now - windowStart >= FPS_WINDOW_MS) {
    post({
      type: 'fps',
      fps: Math.round((frames * 1000) / (now - windowStart)),
      t: Math.round(clock.t * 1000) / 1000,
      playing: clock.playing,
    });
    frames = 0;
    windowStart = now;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

function gpuName() {
  const gl = renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
}

post({
  type: 'ready',
  threeRevision: THREE.REVISION,
  bootMs: Math.round(performance.now()),
  webgl2: renderer.capabilities.isWebGL2,
  gpu: String(gpuName()),
});
