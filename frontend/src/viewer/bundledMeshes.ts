// The demo-room SAM 3D meshes bundled with the app (#36, #128: from contracts/fixtures/demo-v2/glb
// via scripts/sync-fixtures.mjs). Metro bundles them as assets (metro.config.js), and
// expo-asset (approved on #36) gives a local file. The viewer page is an HTML string and
// cannot read app files, so the bytes are read here and handed over as a data: URI.

import { Asset } from 'expo-asset';

import { glbDataUri } from './base64';

/* eslint-disable @typescript-eslint/no-require-imports -- Metro asset modules */
const MESHES: Record<string, number> = {
  obj_01: require('../../assets/demo/meshes/obj_01.glb'),
  obj_02: require('../../assets/demo/meshes/obj_02.glb'),
  obj_03: require('../../assets/demo/meshes/obj_03.glb'),
  obj_04: require('../../assets/demo/meshes/obj_04.glb'),
  obj_05: require('../../assets/demo/meshes/obj_05.glb'),
  obj_06: require('../../assets/demo/meshes/obj_06.glb'),
  obj_07: require('../../assets/demo/meshes/obj_07.glb'),
  obj_08: require('../../assets/demo/meshes/obj_08.glb'),
  obj_09: require('../../assets/demo/meshes/obj_09.glb'),
  obj_10: require('../../assets/demo/meshes/obj_10.glb'),
};
/* eslint-enable @typescript-eslint/no-require-imports */

function readBytes(uri: string): Promise<Uint8Array> {
  // XMLHttpRequest with arraybuffer works for file:// (release) and Metro http (dev).
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', uri);
    xhr.responseType = 'arraybuffer';
    xhr.onload = () =>
      xhr.status === 0 || (xhr.status >= 200 && xhr.status < 300)
        ? resolve(new Uint8Array(xhr.response as ArrayBuffer))
        : reject(new Error(`HTTP ${xhr.status} for ${uri}`));
    xhr.onerror = () => reject(new Error(`cannot read ${uri}`));
    xhr.send();
  });
}

/** objectId → loader that resolves to the mesh as a data: URI. */
export const bundledMeshLoaders: Record<string, () => Promise<string>> = Object.fromEntries(
  Object.entries(MESHES).map(([objectId, moduleId]) => [
    objectId,
    async () => {
      const asset = Asset.fromModule(moduleId);
      await asset.downloadAsync();
      return glbDataUri(await readBytes(asset.localUri ?? asset.uri));
    },
  ]),
);

/**
 * The same loaders keyed by the twin's `asset.url`, so a bundled mesh is only used for
 * the object it was made for (the scanned room's SAM 3D assets).
 */
export function bundledLoadersByAssetUrl(
  twinObjects: { id: string; asset: { url: string | null } }[],
): Record<string, () => Promise<string>> {
  const out: Record<string, () => Promise<string>> = {};
  for (const o of twinObjects) {
    if (o.asset.url && bundledMeshLoaders[o.id]) out[o.asset.url] = bundledMeshLoaders[o.id];
  }
  return out;
}
