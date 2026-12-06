// Shrinks the heart mascot GLB for the app (#186): ~1.9M triangles and 13 MB of textures in,
// about 20k triangles and textures of at most 1024 px out (the room-mesh budget, #57).
//
// No new package: meshoptimizer's simplifier is already installed (a dependency of
// @types/three), and macOS `sips` resizes the textures. Run once on a Mac; the output is
// committed, the 68 MB original never is.
//
// Usage: node viewer/tools/shrink-mascot.mjs <in.glb> <out.glb> [targetTriangles=20000]

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MeshoptSimplifier } from 'meshoptimizer';

const [, , input, output, targetArg] = process.argv;
if (!input || !output) {
  console.error('usage: node viewer/tools/shrink-mascot.mjs <in.glb> <out.glb> [targetTriangles]');
  process.exit(1);
}
const TARGET_TRIANGLES = Number(targetArg ?? 20000);
const TEXTURE_MAX = 1024;

// --- read the GLB ---------------------------------------------------------------------------
const glb = readFileSync(input);
if (glb.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB');
const jsonLen = glb.readUInt32LE(12);
const gltf = JSON.parse(glb.subarray(20, 20 + jsonLen).toString('utf8'));
const binStart = 20 + jsonLen + 8;
const bin = glb.subarray(binStart, binStart + glb.readUInt32LE(20 + jsonLen));

const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
function accessor(i) {
  const a = gltf.accessors[i];
  const view = gltf.bufferViews[a.bufferView];
  const n = COMPONENTS[a.type];
  if (view.byteStride && view.byteStride !== n * 4) throw new Error('interleaved buffers are not supported');
  const start = bin.byteOffset + (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const buf = bin.buffer;
  if (a.componentType === 5126) return new Float32Array(buf.slice(start, start + a.count * n * 4));
  if (a.componentType === 5125) return new Uint32Array(buf.slice(start, start + a.count * 4));
  if (a.componentType === 5123) return Uint32Array.from(new Uint16Array(buf.slice(start, start + a.count * 2)));
  throw new Error('unsupported component type ' + a.componentType);
}
function imageBytes(i) {
  const view = gltf.bufferViews[gltf.images[i].bufferView];
  const start = view.byteOffset ?? 0;
  return bin.subarray(start, start + view.byteLength);
}

if (gltf.meshes.length !== 1) throw new Error('expected one mesh');
const prims = gltf.meshes[0].primitives;
const attrs = prims[0].attributes;
for (const p of prims) {
  for (const k of ['POSITION', 'NORMAL', 'TEXCOORD_0']) {
    if (p.attributes[k] !== attrs[k]) throw new Error('primitives must share one vertex buffer');
  }
}
const positions = accessor(attrs.POSITION);
const normals = accessor(attrs.NORMAL);
const uvs = accessor(attrs.TEXCOORD_0);
const vertexCount = positions.length / 3;

// --- simplify each primitive, keeping its share of the triangle budget --------------------
await MeshoptSimplifier.ready;
const sourceIndices = prims.map((p) => accessor(p.indices));
const totalTriangles = sourceIndices.reduce((s, ix) => s + ix.length / 3, 0);
// Normals and UVs as attributes, so shading and texture seams survive.
const attributes = new Float32Array(vertexCount * 5);
for (let v = 0; v < vertexCount; v += 1) {
  attributes.set(normals.subarray(v * 3, v * 3 + 3), v * 5);
  attributes.set(uvs.subarray(v * 2, v * 2 + 2), v * 5 + 3);
}
const simplified = sourceIndices.map((ix) => {
  const target = Math.max(300, Math.round((TARGET_TRIANGLES * ix.length) / 3 / totalTriangles)) * 3;
  const [out, error] = MeshoptSimplifier.simplifyWithAttributes(
    ix, positions, 3, attributes, 5, [0.5, 0.5, 0.5, 1, 1], null, target, 0.05, ['Prune'],
  );
  console.log(`primitive: ${ix.length / 3} → ${out.length / 3} triangles (error ${error.toFixed(4)})`);
  return out;
});

// --- compact the shared vertex buffer to the vertices still used --------------------------
const remap = new Int32Array(vertexCount).fill(-1);
let kept = 0;
for (const ix of simplified) for (const v of ix) if (remap[v] < 0) remap[v] = kept++;
const P = new Float32Array(kept * 3);
const N = new Float32Array(kept * 3);
const T = new Float32Array(kept * 2);
for (let v = 0; v < vertexCount; v += 1) {
  const r = remap[v];
  if (r < 0) continue;
  P.set(positions.subarray(v * 3, v * 3 + 3), r * 3);
  N.set(normals.subarray(v * 3, v * 3 + 3), r * 3);
  T.set(uvs.subarray(v * 2, v * 2 + 2), r * 2);
}
const Index = kept < 65536 ? Uint16Array : Uint32Array;
const indices = simplified.map((ix) => Index.from(ix, (v) => remap[v]));

// --- textures: at most 1024 px, JPEG ------------------------------------------------------
const tmp = mkdtempSync(join(tmpdir(), 'mascot-'));
const images = gltf.images.map((im, i) => {
  const ext = im.mimeType === 'image/png' ? 'png' : 'jpg';
  const src = join(tmp, `in${i}.${ext}`);
  const dst = join(tmp, `out${i}.jpg`);
  writeFileSync(src, imageBytes(i));
  execFileSync('sips', ['-Z', String(TEXTURE_MAX), '-s', 'format', 'jpeg', '-s', 'formatOptions', '82', src, '--out', dst], { stdio: 'ignore' });
  return readFileSync(dst);
});

// --- write the new GLB --------------------------------------------------------------------
const chunks = [];
const views = [];
let offset = 0;
function addView(bytes, target) {
  const pad = (4 - (offset % 4)) % 4;
  if (pad) {
    chunks.push(Buffer.alloc(pad));
    offset += pad;
  }
  views.push({ buffer: 0, byteOffset: offset, byteLength: bytes.byteLength, ...(target ? { target } : {}) });
  chunks.push(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  offset += bytes.byteLength;
  return views.length - 1;
}
const bounds = (arr) => {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < arr.length; i += 3) {
    for (let k = 0; k < 3; k += 1) {
      min[k] = Math.min(min[k], arr[i + k]);
      max[k] = Math.max(max[k], arr[i + k]);
    }
  }
  return { min, max };
};
const accessors = [
  { bufferView: addView(P, 34962), componentType: 5126, count: kept, type: 'VEC3', ...bounds(P) },
  { bufferView: addView(N, 34962), componentType: 5126, count: kept, type: 'VEC3' },
  { bufferView: addView(T, 34962), componentType: 5126, count: kept, type: 'VEC2' },
];
const primitives = prims.map((p, i) => {
  accessors.push({
    bufferView: addView(indices[i], 34963),
    componentType: Index === Uint16Array ? 5123 : 5125,
    count: indices[i].length,
    type: 'SCALAR',
  });
  return { attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: accessors.length - 1, material: p.material, mode: 4 };
});
const outImages = images.map((bytes) => ({ bufferView: addView(bytes), mimeType: 'image/jpeg' }));
const pad = (4 - (offset % 4)) % 4;
if (pad) chunks.push(Buffer.alloc(pad));
const binOut = Buffer.concat(chunks);

const outJson = {
  asset: { version: '2.0', generator: 'SafeTwin shrink-mascot (meshoptimizer)' },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [{ name: 'mascot', mesh: 0 }],
  meshes: [{ name: 'mascot', primitives }],
  materials: gltf.materials,
  textures: gltf.textures,
  ...(gltf.samplers ? { samplers: gltf.samplers } : {}),
  images: outImages,
  accessors,
  bufferViews: views,
  buffers: [{ byteLength: binOut.length }],
};
let jsonBuf = Buffer.from(JSON.stringify(outJson), 'utf8');
jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc((4 - (jsonBuf.length % 4)) % 4, 0x20)]);
const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546c67, 0);
header.writeUInt32LE(2, 4);
header.writeUInt32LE(12 + 8 + jsonBuf.length + 8 + binOut.length, 8);
const chunkHead = (len, type) => {
  const b = Buffer.alloc(8);
  b.writeUInt32LE(len, 0);
  b.writeUInt32LE(type, 4);
  return b;
};
writeFileSync(
  output,
  Buffer.concat([header, chunkHead(jsonBuf.length, 0x4e4f534a), jsonBuf, chunkHead(binOut.length, 0x004e4942), binOut]),
);
const triangles = indices.reduce((s, ix) => s + ix.length / 3, 0);
console.log(
  `mascot: ${triangles} triangles, ${kept} vertices, textures ${images.map((b) => Math.round(b.length / 1024) + ' KB').join(', ')}, ` +
    `GLB ${(Buffer.byteLength(readFileSync(output)) / 1048576).toFixed(2)} MB`,
);
