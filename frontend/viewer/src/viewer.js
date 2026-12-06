// SafeTwin WebView 3D viewer (#58, #36, ADR-0004 §4). Runs inside react-native-webview.
// three.js is bundled into the page by viewer/build.mjs, so nothing loads from the network
// except GLBs the app points at (data: URIs offline, /api/v1/assets/{id} live).
//
// Bridge (typed on the RN side in src/viewer/messages.ts):
//   RN → page: window.__stViewer.receive({ type: 'loadRoom' | 'setMesh' | 'play' | 'pause' |
//              'seek' | 'settings', ... })
//   page → RN: ReactNativeWebView.postMessage(JSON) with type 'ready' | 'loaded' | 'mesh' |
//              'meshesDone' | 'fps' | 'ended' | 'error'
// Frame and units: contracts/scene (y up, metres, origin at the floor centre, +z front).

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

import {
  DOOR_COLOR,
  cameraShake,
  createClock,
  doorState,
  gridSegments,
  groundDisplacement,
  pulseScale,
  roomPalette,
  branchStart,
  sampleQuat,
  sampleVec3,
  startView,
  wallVisibility,
} from './playback.js';

const FPS_WINDOW_MS = 500;
/** Below this a GLB extent is treated as flat: that axis is not stretched to the box. */
const MIN_EXTENT_M = 1e-4;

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
// Calm architectural-diorama look (#136): neutral tone mapping keeps the furniture's own
// colours; soft shadows from one key light; a soft studio environment for the fill.
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1;
renderer.shadowMap.enabled = true;
// PCFSoftShadowMap was removed in r18x; PCFShadowMap with shadow.radius gives the soft edge.
renderer.shadowMap.type = THREE.PCFShadowMap;
// Shadows are re-rendered only when something moved (see frame()), not every frame.
renderer.shadowMap.autoUpdate = false;

const scene = new THREE.Scene();
/** Light or dark room, following the app theme (settings.colorScheme). */
let palette = roomPalette('light');
scene.background = new THREE.Color(palette.background);
{
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = new RoomEnvironment();
  scene.environment = pmrem.fromScene(env, 0.04).texture;
  scene.environmentIntensity = palette.environment;
  env.dispose();
  pmrem.dispose();
}

const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 100);
camera.position.set(0.5, 4.2, 6.8);

const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 0.8, 0);
controls.enableDamping = true;
controls.minDistance = 2;
controls.maxDistance = 14;
controls.maxPolarAngle = Math.PI * 0.49;
controls.update();

const hemisphere = new THREE.HemisphereLight('#ffffff', '#b4b4bd', palette.hemisphere);
scene.add(hemisphere);
/** Key light from the front-left and above, so shadows fall back and to the right. */
const sun = new THREE.DirectionalLight('#ffffff', palette.sun);
const SUN_DIR = new THREE.Vector3(-0.55, 1, 0.7).normalize();
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.radius = 4;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
scene.add(sun);
scene.add(sun.target);

/** A tight shadow camera around the room (plus a margin for the shake). */
function fitSunToRoom(room) {
  const half = 0.5 * Math.hypot(room.width, room.length, room.height) + 0.3;
  sun.target.position.set(0, room.height * 0.3, 0);
  sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, half * 2);
  const cam = sun.shadow.camera;
  cam.left = -half;
  cam.right = half;
  cam.top = half;
  cam.bottom = -half;
  cam.near = 0.1;
  cam.far = half * 4;
  cam.updateProjectionMatrix();
}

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

/** The whole room (floor, walls, objects) moves with the floor offset. */
const roomGroup = new THREE.Group();
scene.add(roomGroup);

/** objectId → { node: Object3D, body: Object3D, twin: [7], size } */
let objects = new Map();
/** objectId → { positions, quaternions } */
let tracks = new Map();
let poseFps = 60;
/** poses.v2 floor offsets (3 per frame), or null. */
let floorPositions = null;
/** scene.v1-style parametric shake, used when there are no floor offsets. */
let ground = null;
/** Hazard markers (poses.v2 `markers`): { objectId, timeSec, mesh }. */
let markers = [];
// `note`: a low rule-check finding (#178), a quieter grey; Earthquake never sends it.
const MARKER_COLOR = { high: '#B3261E', medium: '#B26A00', note: '#8A8F98' };
const markerGeometry = new THREE.SphereGeometry(0.09, 20, 12);

// --- wheelchair routes (#178) ---------------------------------------------------------
// One layered road, like a clearance band, the same for every route (the human, #182):
// a thin red rim (1.0 m), orange out to the wheelchair's width (0.9 m), green in the
// middle (0.5 m). Flat, matte, round ends and joints. Each layer has one material and one
// height for all routes, so where routes share a stretch the road is drawn once (same
// colour, same height, same shading) and the layers never fight. A blocked route stops
// with a red bar across it. With routes, the door is a green threshold mark on the floor.
const ROUTE_LAYERS = [
  { color: '#B3261E', width: 1.0, y: 0.014 },
  { color: '#D9822B', width: 0.9, y: 0.02 },
  { color: '#5E8C61', width: 0.5, y: 0.026 },
];
const ROUTE_END = { color: '#B3261E', depth: 0.08, y: 0.036 };
// A blocked route is a narrow orange branch from where it leaves the clear road (#178).
const ROUTE_BRANCH = { color: '#D9822B', width: 0.15, y: 0.032, barWidth: 0.35 };

const ROUTE_T = 0.004;
let routeGroup = null;

function clearRoutes() {
  for (const d of doors) if (d.group) d.group.visible = true;
  if (!routeGroup) return;
  roomGroup.remove(routeGroup);
  disposeTree(routeGroup);
  routeGroup = null;
}

function flatBox(len, width, x, y, z, angle, material) {
  const box = new THREE.Mesh(new THREE.BoxGeometry(len, ROUTE_T, width), material);
  box.position.set(x, y, z);
  box.rotation.set(0, angle, 0);
  box.receiveShadow = true;
  return box;
}

function flatDisc(radius, x, y, z, material) {
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, ROUTE_T, 40), material);
  disc.position.set(x, y, z);
  disc.receiveShadow = true;
  return disc;
}

function setRoutes(list) {
  clearRoutes();
  if (!list || !list.length) return;
  routeGroup = new THREE.Group();
  routeGroup.name = 'routes';
  const layers = ROUTE_LAYERS.map((l) => ({ ...l, material: new THREE.MeshStandardMaterial({ color: l.color, roughness: 0.95 }) }));
  const endMaterial = new THREE.MeshStandardMaterial({ color: ROUTE_END.color, roughness: 0.9 });
  const floorPoints = (route) =>
    // Points are [x, z] on the floor; anything else is ignored, so nothing leaves the floor.
    (route.points || []).filter((p) => Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]));
  const clear = list.filter((r) => r.status !== 'blocked').map(floorPoints).filter((pts) => pts.length >= 2);
  // Clear routes: the full layered road, round ends and joints.
  for (const pts of clear) {
    for (const layer of layers) {
      for (let i = 0; i < pts.length - 1; i += 1) {
        const [x0, z0] = pts[i];
        const [x1, z1] = pts[i + 1];
        const len = Math.hypot(x1 - x0, z1 - z0);
        if (len < 1e-3) continue;
        routeGroup.add(flatBox(len, layer.width, (x0 + x1) / 2, layer.y, (z0 + z1) / 2, -Math.atan2(z1 - z0, x1 - x0), layer.material));
      }
      for (const [x, z] of pts) routeGroup.add(flatDisc(layer.width / 2, x, layer.y, z, layer.material));
    }
  }
  // Blocked routes: only the branch after they leave the clear road, as a narrow orange
  // strip on top of it, with the red stop bar at its own end, so the two never merge.
  const branchMaterial = new THREE.MeshStandardMaterial({ color: ROUTE_BRANCH.color, roughness: 0.95 });
  for (const route of list.filter((r) => r.status === 'blocked')) {
    const all = floorPoints(route);
    if (all.length < 2) continue;
    const pts = all.slice(branchStart(all, clear));
    for (let i = 0; i < pts.length - 1; i += 1) {
      const [x0, z0] = pts[i];
      const [x1, z1] = pts[i + 1];
      const len = Math.hypot(x1 - x0, z1 - z0);
      if (len < 1e-3) continue;
      routeGroup.add(flatBox(len, ROUTE_BRANCH.width, (x0 + x1) / 2, ROUTE_BRANCH.y, (z0 + z1) / 2, -Math.atan2(z1 - z0, x1 - x0), branchMaterial));
    }
    for (let i = 0; i < pts.length - 1; i += 1) routeGroup.add(flatDisc(ROUTE_BRANCH.width / 2, pts[i][0], ROUTE_BRANCH.y, pts[i][1], branchMaterial));
    const [xa, za] = pts[pts.length - 2];
    const [xb, zb] = pts[pts.length - 1];
    routeGroup.add(flatBox(ROUTE_END.depth, ROUTE_BRANCH.barWidth, xb, ROUTE_END.y, zb, -Math.atan2(zb - za, xb - xa), endMaterial));
  }
  // The door as a green threshold mark on the floor, in place of the standing frame.
  const threshold = new THREE.MeshStandardMaterial({ color: ROUTE_LAYERS[2].color, roughness: 0.9 });
  for (const d of doors) {
    if (!d.group) continue;
    d.group.visible = false;
    const mark = new THREE.Mesh(new THREE.BoxGeometry((d.widthM || 0.9) + 0.1, ROUTE_T, 0.1), threshold);
    mark.position.set(d.group.position.x, ROUTE_END.y, d.group.position.z);
    mark.rotation.set(0, d.group.rotation.y, 0);
    routeGroup.add(mark);
  }
  roomGroup.add(routeGroup);
  shadowsDirty = true;
}
const markerBox = new THREE.Box3();
/** Doors drawn as outlines: green while clear, red once a fallen object blocks them. */
let doors = [];
/** The pose set's raw markers (doors read their path_obstructed events). */
let rawMarkers = [];
/** iOS Reduce Motion (the app sends it): no camera follow, no pulses. */
let reduceMotion = false;
const camShake = [0, 0, 0];
const lastShake = new THREE.Vector3();
/** Per-frame scratch for applyCameraShake, so the shake allocates nothing. */
const floorScratch = [0, 0, 0];
const shakeDelta = new THREE.Vector3();

/** The room's side walls, hidden while the camera is behind them (dollhouse cut-away). */
let walls = null;
let currentRoom = null;
const camLocal = new THREE.Vector3();
/** Set when the scene changed without the clock moving (room or mesh loaded). */
let shadowsDirty = true;
let lastShadowT = -1;

/** Bumped by every loadRoom, so late GLBs from an old room are dropped. */
let roomGeneration = 0;
const clock = createClock(0);

function disposeTree(node) {
  node.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      [].concat(o.material).forEach((m) => {
        for (const key of Object.keys(m)) {
          if (m[key] && m[key].isTexture) m[key].dispose();
        }
        m.dispose();
      });
    }
  });
}

const GRID_CELL_M = 0.5;
/** The current room's shell materials, recoloured when the theme changes. */
const roomMaterials = { floor: null, wall: null, grid: null };

/** The app theme and the current room's own shell colours, if any (#155). */
let colorSchemeNow = 'light';
let shellNow = null;

/** Applies the light or dark palette to the background, lights and the room shell. */
function applyPalette(colorScheme = colorSchemeNow) {
  colorSchemeNow = colorScheme;
  palette = roomPalette(colorScheme, shellNow);
  scene.background.set(palette.background);
  scene.environmentIntensity = palette.environment;
  hemisphere.intensity = palette.hemisphere;
  sun.intensity = palette.sun;
  if (roomMaterials.floor) roomMaterials.floor.color.set(palette.floor);
  if (roomMaterials.wall) roomMaterials.wall.color.set(palette.wall);
  if (roomMaterials.grid) {
    roomMaterials.grid.color.set(palette.grid);
    roomMaterials.grid.opacity = palette.gridOpacity;
  }
}

function addRoomShell(room) {
  const floorMat = new THREE.MeshStandardMaterial({ color: palette.floor, roughness: 0.92 });
  const wallMat = new THREE.MeshStandardMaterial({ color: palette.wall, roughness: 0.95 });
  roomMaterials.floor = floorMat;
  roomMaterials.wall = wallMat;
  const t = 0.06;
  const shell = [
    // floor
    [room.width, t, room.length, 0, -t / 2, 0, floorMat],
    // back wall (−z), left wall (−x), right wall (+x); the front (+z) stays open
    [room.width, room.height, t, 0, room.height / 2, -room.length / 2 - t / 2, wallMat],
    [t, room.height, room.length, -room.width / 2 - t / 2, room.height / 2, 0, wallMat],
    [t, room.height, room.length, room.width / 2 + t / 2, room.height / 2, 0, wallMat],
  ];
  const meshes = shell.map(([w, h, d, x, y, z, mat]) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.receiveShadow = true; // walls take shadows but cast none into the room
    roomGroup.add(m);
    return m;
  });
  walls = { back: meshes[1], left: meshes[2], right: meshes[3] };
  addGrid(room);
}

/** Fine, low-contrast floor grid inside the footprint; it moves with the floor. */
function addGrid(room) {
  const segs = gridSegments(room.width, room.length, GRID_CELL_M);
  const pts = new Float32Array(segs.length * 6);
  segs.forEach(([x0, z0, x1, z1], i) => pts.set([x0, 0.002, z0, x1, 0.002, z1], i * 6));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pts, 3));
  const material = new THREE.LineBasicMaterial({ color: palette.grid, transparent: true, opacity: palette.gridOpacity });
  roomMaterials.grid = material;
  const grid = new THREE.LineSegments(geometry, material);
  grid.name = 'grid';
  roomGroup.add(grid);
}

/** Hides each side wall while the camera is behind it, so no wall blocks the room. */
function applyWalls() {
  if (!walls || !currentRoom) return;
  roomGroup.worldToLocal(camLocal.copy(camera.position));
  const v = wallVisibility([camLocal.x, camLocal.y, camLocal.z], currentRoom);
  walls.back.visible = v.back;
  walls.left.visible = v.left;
  walls.right.visible = v.right;
}

const DOOR_BAR_M = 0.025;

/** A door frame of 3 bars (sides and top) on its wall, slightly in front of it. */
function addDoors(room) {
  doors = [];
  for (const d of room.openings || []) {
    const h = d.heightM || 2.0;
    const onSide = Math.abs(Math.abs(d.position[0]) - room.width / 2) < Math.abs(Math.abs(d.position[2]) - room.length / 2);
    // Thin and slightly see-through: the door is often on the open front, nearest the camera.
    const material = new THREE.MeshBasicMaterial({ color: DOOR_COLOR.clear, transparent: true, opacity: 0.8 });
    const group = new THREE.Group();
    group.name = `door:${d.id}`;
    const bars = [
      [DOOR_BAR_M, h, -d.widthM / 2, h / 2],
      [DOOR_BAR_M, h, d.widthM / 2, h / 2],
      [d.widthM + DOOR_BAR_M, DOOR_BAR_M, 0, h],
    ];
    for (const [bw, bh, along, y] of bars) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, DOOR_BAR_M), material);
      bar.position.set(along, y, 0);
      group.add(bar);
    }
    // Local x runs along the wall; pull it 3 cm into the room.
    const inset = 0.03;
    if (onSide) {
      group.rotation.y = Math.PI / 2;
      group.position.set(Math.sign(d.position[0]) * (room.width / 2 - inset), 0, d.position[2]);
    } else {
      group.position.set(d.position[0], 0, Math.sign(d.position[2]) * (room.length / 2 - inset));
    }
    roomGroup.add(group);
    doors.push({ id: d.id, material, state: 'clear', group, widthM: d.widthM });
  }
}

function applyDoors(t) {
  for (const d of doors) {
    const state = doorState(rawMarkers, d.id, t);
    if (state !== d.state) {
      d.material.color.set(DOOR_COLOR[state]);
      d.state = state;
    }
  }
}

/** The camera follows the floor gently (#129); the user's orbit is kept. */
function applyCameraShake() {
  floorScratch[0] = roomGroup.position.x;
  floorScratch[1] = roomGroup.position.y;
  floorScratch[2] = roomGroup.position.z;
  cameraShake(floorScratch, reduceMotion, camShake);
  shakeDelta.set(camShake[0], camShake[1], camShake[2]).sub(lastShake);
  camera.position.add(shakeDelta);
  controls.target.add(shakeDelta);
  lastShake.set(camShake[0], camShake[1], camShake[2]);
}

/** Opens on a three-quarter view from above (front-right corner), framed to fit. */
function frameRoom(room) {
  const view = startView(room, camera.fov, camera.aspect);
  controls.target.fromArray(view.target);
  camera.position.fromArray(view.position);
  controls.minDistance = view.distance * 0.3;
  controls.maxDistance = view.distance * 2;
  controls.update();
}

function makeBox(o) {
  const { width, height, depth } = o.size;
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(width, height, depth),
    new THREE.MeshStandardMaterial({ color: o.color || '#9C9CA6', roughness: 0.7 }),
  );
  mesh.position.y = height / 2; // object origin = base-footprint centre
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Fits a GLB to the object's box (contracts/README "Mesh scale"): its bounding box is
 * scaled per axis to `size` and moved so its base-footprint centre is the origin.
 */
function fitToSize(model, size) {
  const box = new THREE.Box3().setFromObject(model);
  const extent = box.getSize(new THREE.Vector3());
  const centre = box.getCenter(new THREE.Vector3());
  model.position.set(-centre.x, -box.min.y, -centre.z);
  const fitted = new THREE.Group();
  fitted.add(model);
  const sx = extent.x > MIN_EXTENT_M ? size.width / extent.x : 1;
  const sy = extent.y > MIN_EXTENT_M ? size.height / extent.y : 1;
  const sz = extent.z > MIN_EXTENT_M ? size.depth / extent.z : 1;
  fitted.scale.set(sx, sy, sz);
  return fitted;
}

function countTriangles(node) {
  let n = 0;
  node.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    const g = o.geometry;
    n += (g.index ? g.index.count : g.attributes.position.count) / 3;
  });
  return Math.round(n);
}

const gltfLoader = new GLTFLoader();

async function loadMesh(o, generation) {
  const t0 = performance.now();
  try {
    const gltf = await gltfLoader.loadAsync(o.mesh.uri);
    const entry = objects.get(o.id);
    if (generation !== roomGeneration || !entry) {
      disposeTree(gltf.scene);
      return { ok: false, stale: true };
    }
    const fitted = fitToSize(gltf.scene, o.size);
    fitted.traverse((n) => {
      if (n.isMesh) {
        n.castShadow = true;
        n.receiveShadow = true;
      }
    });
    entry.node.remove(entry.body);
    disposeTree(entry.body);
    entry.node.add(fitted);
    entry.body = fitted;
    warmUp();
    const ms = Math.round(performance.now() - t0);
    post({ type: 'mesh', objectId: o.id, ok: true, ms, triangles: countTriangles(fitted) });
    return { ok: true };
  } catch (err) {
    if (generation !== roomGeneration) return { ok: false, stale: true };
    const ms = Math.round(performance.now() - t0);
    post({ type: 'mesh', objectId: o.id, ok: false, ms });
    postError('GLB load failed for ' + o.id + ', keeping its box', err && err.message);
    return { ok: false };
  }
}

function loadRoom(msg) {
  const t0 = performance.now();
  roomGeneration += 1;
  const generation = roomGeneration;
  for (const child of [...roomGroup.children]) {
    roomGroup.remove(child);
    disposeTree(child);
  }
  objects = new Map();
  tracks = new Map();
  markers = [];
  routeGroup = null;
  shellNow = msg.room.shell ?? null;
  applyPalette();
  floorPositions = null;
  ground = null;
  clock.pause();
  clock.setDuration(0);

  currentRoom = msg.room;
  addRoomShell(msg.room);
  addDoors(msg.room);
  fitSunToRoom(msg.room);
  shadowsDirty = true;
  rawMarkers = [];
  lastShake.set(0, 0, 0);
  frameRoom(msg.room);

  // Boxes first, so the room is complete at once; GLBs replace them as they arrive.
  for (const o of msg.objects) {
    const node = new THREE.Group();
    node.name = o.id;
    const body = makeBox(o);
    node.add(body);
    node.position.fromArray(o.position);
    node.quaternion.fromArray(o.quaternion);
    roomGroup.add(node);
    objects.set(o.id, { node, body, twin: [...o.position, ...o.quaternion], size: o.size });
  }
  const withMesh = msg.objects.filter((o) => o.mesh && o.mesh.uri);
  meshQueue = [];
  meshStats = { t0, count: 0, errors: [] };
  post({
    type: 'loaded',
    ms: Math.round(performance.now() - t0),
    objectCount: objects.size,
    meshPending: withMesh.length,
  });
  for (const o of withMesh) enqueueMesh(o, generation);
}

// GLBs load one at a time (low peak memory on phones; boxes turn into meshes in order).
// They come from loadRoom (URLs the page fetches) or from setMesh (bytes the app streams
// in, e.g. bundled demo meshes as data: URIs).
let meshQueue = [];
let meshRunning = false;
let meshStats = { t0: 0, count: 0, errors: [] };

function enqueueMesh(o, generation) {
  meshQueue.push({ o, generation });
  if (!meshRunning) {
    drainMeshes().catch((err) => postError('mesh loading failed', err && err.message));
  }
}

async function drainMeshes() {
  meshRunning = true;
  try {
    while (meshQueue.length > 0) {
      const { o, generation } = meshQueue.shift();
      if (generation !== roomGeneration) continue;
      const r = await loadMesh(o, generation);
      if (generation !== roomGeneration || r.stale) continue;
      if (r.ok) meshStats.count += 1;
      else meshStats.errors.push(o.id);
    }
  } finally {
    meshRunning = false;
  }
  post({
    type: 'meshesDone',
    ms: Math.round(performance.now() - meshStats.t0),
    meshCount: meshStats.count,
    meshErrors: meshStats.errors,
    triangles: countTriangles(roomGroup),
    textures: renderer.info.memory.textures,
  });
}

function setMesh(msg) {
  const entry = objects.get(msg.objectId);
  if (!entry) {
    postError('setMesh for an object not in the room', msg.objectId);
    return;
  }
  enqueueMesh({ id: msg.objectId, size: entry.size, mesh: { uri: msg.uri } }, roomGeneration);
}

// --- playback ---------------------------------------------------------------------------

const pos = [0, 0, 0];
const quat = [0, 0, 0, 1];

function applyPoses(t) {
  if (floorPositions) {
    sampleVec3(floorPositions, poseFps, t, pos);
    roomGroup.position.set(pos[0], pos[1], pos[2]);
  } else {
    const d = groundDisplacement(ground, t);
    roomGroup.position.set(d[0], d[1], d[2]);
  }
  for (const [id, { node, twin }] of objects) {
    const track = tracks.get(id);
    if (track && sampleVec3(track.positions, poseFps, t, pos) && sampleQuat(track.quaternions, poseFps, t, quat)) {
      node.position.set(pos[0], pos[1], pos[2]);
      node.quaternion.set(quat[0], quat[1], quat[2], quat[3]);
    } else {
      node.position.set(twin[0], twin[1], twin[2]);
      node.quaternion.set(twin[3], twin[4], twin[5], twin[6]);
    }
  }
}

function clearMarkers() {
  for (const m of markers) {
    roomGroup.remove(m.mesh);
    m.mesh.material.dispose();
  }
  markers = [];
}

/**
 * One marker per object, coloured by the worst high / medium hazard reached so far, so a
 * later minor event never hides an earlier serious one. Low events get no marker.
 */
/**
 * Compiles every shader the playback will need and renders the shadow map once, so the
 * shake doesn't stall on a first-use compile (#136, iPhone min-FPS dip). Hidden markers
 * are shown for the compile, because compile() skips invisible objects.
 */
function warmUp() {
  const hidden = markers.filter((m) => !m.mesh.visible);
  for (const m of hidden) m.mesh.visible = true;
  try {
    renderer.compile(scene, camera);
  } catch (err) {
    postError('shader warm-up failed', err && err.message);
  }
  for (const m of hidden) m.mesh.visible = false;
  shadowsDirty = true;
}

function setMarkers(list) {
  clearMarkers();
  const byObject = new Map();
  for (const m of list || []) {
    if (!MARKER_COLOR[m.severity] || !objects.has(m.objectId)) continue;
    if (!byObject.has(m.objectId)) byObject.set(m.objectId, []);
    byObject.get(m.objectId).push({ timeSec: m.timeSec, severity: m.severity });
  }
  for (const [objectId, events] of byObject) {
    events.sort((x, y) => x.timeSec - y.timeSec);
    const material = new THREE.MeshStandardMaterial({ emissiveIntensity: 0.5 });
    const mesh = new THREE.Mesh(markerGeometry, material);
    mesh.name = `marker:${objectId}`;
    mesh.visible = false;
    roomGroup.add(mesh);
    markers.push({ objectId, events, mesh, shown: null, pulseAt: null });
  }
}

const RANK = { note: 0, medium: 1, high: 2 };

/** Shows each marker from its first event, above its object's current (precise) top. */
function applyMarkers(t) {
  for (const m of markers) {
    let worst = null;
    let worstAt = null;
    for (const e of m.events) {
      if (e.timeSec > t) break;
      if (!worst || RANK[e.severity] > RANK[worst]) {
        worst = e.severity;
        worstAt = e.timeSec;
      }
    }
    const entry = objects.get(m.objectId);
    if (!worst || !entry) {
      m.mesh.visible = false;
      continue;
    }
    if (m.shown !== worst) {
      m.mesh.material.color.set(MARKER_COLOR[worst]);
      m.mesh.material.emissive.set(MARKER_COLOR[worst]);
      m.shown = worst;
    }
    // One pulse when it appears or turns red; static with reduced motion.
    m.mesh.scale.setScalar(pulseScale(t, worstAt, reduceMotion));
    m.mesh.visible = false; // keep the marker out of its own bounding box
    markerBox.setFromObject(entry.node); // geometry bounds, not every vertex: cheap per frame
    m.mesh.visible = true;
    m.mesh.position.set(
      (markerBox.min.x + markerBox.max.x) / 2 - roomGroup.position.x,
      markerBox.max.y + 0.18 - roomGroup.position.y,
      (markerBox.min.z + markerBox.max.z) / 2 - roomGroup.position.z,
    );
  }
}

function setPoses(set) {
  poseFps = set.fps;
  floorPositions = set.floor && set.floor.length >= 3 ? set.floor : null;
  ground = set.ground || null;
  tracks = new Map(
    set.tracks.map((tr) => [tr.objectId, { positions: tr.positions, quaternions: tr.quaternions }]),
  );
  setMarkers(set.markers);
  setRoutes(set.routes);
  rawMarkers = set.markers || [];
  warmUp();
  const unknown = set.tracks.filter((tr) => !objects.has(tr.objectId)).map((tr) => tr.objectId);
  if (unknown.length) postError('tracks for objects not in the room', unknown.join(', '));
  clock.setDuration(set.durationSec);
  clock.seek(0);
}

function receive(msg) {
  try {
    switch (msg && msg.type) {
      case 'loadRoom':
        loadRoom(msg);
        break;
      case 'setMesh':
        setMesh(msg);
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
      case 'settings':
        reduceMotion = !!msg.reduceMotion;
        applyPalette(msg.colorScheme);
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
  applyMarkers(clock.t);
  applyDoors(clock.t);
  applyCameraShake();
  controls.update();
  applyWalls();
  // Static shadows: re-render the shadow map only when objects moved or the scene changed.
  if (shadowsDirty || clock.t !== lastShadowT) {
    renderer.shadowMap.needsUpdate = true;
    shadowsDirty = false;
    lastShadowT = clock.t;
  }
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
