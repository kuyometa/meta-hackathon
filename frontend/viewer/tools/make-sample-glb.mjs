// Writes viewer/assets/sample-lamp.glb (#58): a small floor lamp built from three.js
// primitives, so the viewer spike has a real glTF mesh that is not a box.
// Frame matches contracts/scene: metres, y up, origin at the base-footprint centre.
// The output is committed; rerun only to change the sample: node viewer/tools/make-sample-glb.mjs

import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CylinderGeometry } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const here = dirname(fileURLToPath(import.meta.url));

function part(geometry, y) {
  geometry.translate(0, y, 0);
  return geometry;
}

// Total height 1.6 m: base disc, pole, open shade.
const metal = mergeGeometries([
  part(new CylinderGeometry(0.16, 0.17, 0.03, 32), 0.015),
  part(new CylinderGeometry(0.015, 0.015, 1.32, 12), 0.03 + 0.66),
]);
const shade = part(new CylinderGeometry(0.1, 0.2, 0.26, 32, 1, true), 1.6 - 0.13);

const primitives = [
  { geometry: metal, color: [0.08, 0.08, 0.09, 1], metallic: 0.8, roughness: 0.35 },
  { geometry: shade, color: [0.92, 0.82, 0.62, 1], metallic: 0, roughness: 0.9, doubleSided: true },
];

const chunks = [];
let byteLength = 0;
const bufferViews = [];
const accessors = [];

function addView(typed, target) {
  const pad = (4 - (byteLength % 4)) % 4;
  if (pad) {
    chunks.push(Buffer.alloc(pad));
    byteLength += pad;
  }
  const buf = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
  bufferViews.push({ buffer: 0, byteOffset: byteLength, byteLength: buf.length, target });
  chunks.push(buf);
  byteLength += buf.length;
  return bufferViews.length - 1;
}

function addAccessor(typed, type, componentType, count, extra = {}, target) {
  accessors.push({ bufferView: addView(typed, target), componentType, count, type, ...extra });
  return accessors.length - 1;
}

const gltfPrimitives = primitives.map((p, material) => {
  const pos = p.geometry.getAttribute('position');
  const nrm = p.geometry.getAttribute('normal');
  p.geometry.computeBoundingBox();
  const { min, max } = p.geometry.boundingBox;
  const position = addAccessor(new Float32Array(pos.array), 'VEC3', 5126, pos.count, {
    min: [min.x, min.y, min.z],
    max: [max.x, max.y, max.z],
  }, 34962);
  const normal = addAccessor(new Float32Array(nrm.array), 'VEC3', 5126, nrm.count, {}, 34962);
  const idx = p.geometry.getIndex();
  const indices = addAccessor(new Uint16Array(idx.array), 'SCALAR', 5123, idx.count, {}, 34963);
  return { attributes: { POSITION: position, NORMAL: normal }, indices, material };
});

const gltf = {
  asset: { version: '2.0', generator: 'safetwin make-sample-glb' },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [{ mesh: 0, name: 'floor_lamp' }],
  meshes: [{ name: 'floor_lamp', primitives: gltfPrimitives }],
  materials: primitives.map((p, i) => ({
    name: i === 0 ? 'metal' : 'shade',
    pbrMetallicRoughness: {
      baseColorFactor: p.color,
      metallicFactor: p.metallic,
      roughnessFactor: p.roughness,
    },
    doubleSided: Boolean(p.doubleSided),
  })),
  accessors,
  bufferViews,
  buffers: [{ byteLength }],
};

function padTo4(buf, fill) {
  const pad = (4 - (buf.length % 4)) % 4;
  return pad ? Buffer.concat([buf, Buffer.alloc(pad, fill)]) : buf;
}

const json = padTo4(Buffer.from(JSON.stringify(gltf)), 0x20);
const bin = padTo4(Buffer.concat(chunks), 0);
const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546c67, 0); // 'glTF'
header.writeUInt32LE(2, 4);
header.writeUInt32LE(12 + 8 + json.length + 8 + bin.length, 8);
const chunkHeader = (len, type) => {
  const b = Buffer.alloc(8);
  b.writeUInt32LE(len, 0);
  b.writeUInt32LE(type, 4);
  return b;
};
const glb = Buffer.concat([
  header,
  chunkHeader(json.length, 0x4e4f534a), // JSON
  json,
  chunkHeader(bin.length, 0x004e4942), // BIN
  bin,
]);
const target = join(here, '..', 'assets', 'sample-lamp.glb');
writeFileSync(target, glb);
console.log(`wrote ${target} (${glb.length} bytes)`);
