// The heart mascot on Home (#186): a small, separate three.js page in a WebView (ADR-0004),
// built by viewer/build.mjs as MASCOT_HTML. Transparent background (the app's colours show
// through), soft light, no glow, a slow turn (still when Reduce Motion is on).
//
// Bridge: RN → page window.__stMascot.receive({ type: 'load', uri } | { type: 'settings',
// reduceMotion }); page → RN { type: 'ready' | 'loaded' | 'error' }.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const TURN_RAD_PER_SEC = (Math.PI * 2) / 14;

function post(event) {
  const json = JSON.stringify(event);
  if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(json);
  else console.log(json);
}

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c'), antialias: true, alpha: true });
} catch (err) {
  post({ type: 'error', message: 'WebGL unavailable', detail: String((err && err.message) || err) });
  throw err;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setClearColor(0x000000, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.7;
scene.add(new THREE.HemisphereLight(0xffffff, 0xe8e2dc, 0.8));
const key = new THREE.DirectionalLight(0xffffff, 0.9);
key.position.set(1.5, 2, 3);
scene.add(key);

const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 50);
camera.position.set(0, 0, 4);
const turntable = new THREE.Group();
scene.add(turntable);
let reduceMotion = false;
let loaded = false;

function resize() {
  const w = window.innerWidth || 1;
  const h = window.innerHeight || 1;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

async function load(uri) {
  try {
    const gltf = await new GLTFLoader().loadAsync(uri);
    const model = gltf.scene;
    // The source's thin axis is x: turn its broad side to the camera, then centre it.
    model.rotation.y = -Math.PI / 2;
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const centre = box.getCenter(new THREE.Vector3());
    model.position.sub(centre);
    turntable.add(model);
    const radius = Math.max(size.x, size.y, size.z) * 0.62;
    camera.position.set(0, 0, radius / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    camera.lookAt(0, 0, 0);
    loaded = true;
    post({ type: 'loaded' });
  } catch (err) {
    post({ type: 'error', message: 'mascot load failed', detail: String((err && err.message) || err) });
  }
}

function receive(msg) {
  if (!msg) return;
  if (msg.type === 'load') load(msg.uri);
  else if (msg.type === 'settings') reduceMotion = !!msg.reduceMotion;
}
window.__stMascot = { receive };

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (loaded && !reduceMotion) turntable.rotation.y += TURN_RAD_PER_SEC * dt;
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
post({ type: 'ready' });
