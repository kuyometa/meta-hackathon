// Bytes → base64 for data: URIs (#36). Uses the global btoa (React Native ≥ 0.74,
// browsers, Node) on 3-byte-aligned chunks, so a multi-MB GLB never builds one giant
// intermediate string of char codes.

const CHUNK = 3 * 0x2000; // a multiple of 3, so chunks encode without padding in between

export function bytesToBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const slice = bytes.subarray(i, Math.min(i + CHUNK, bytes.length));
    let bin = '';
    for (let j = 0; j < slice.length; j++) bin += String.fromCharCode(slice[j]);
    parts.push(btoa(bin));
  }
  return parts.join('');
}

export function glbDataUri(bytes: Uint8Array): string {
  return `data:model/gltf-binary;base64,${bytesToBase64(bytes)}`;
}
