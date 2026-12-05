import { SAMPLE_GLB_DATA_URI, VIEWER_HTML } from '../../../viewer/dist/viewerBundle';

interface InlinedModule {
  id: string;
  deps: string[];
  src: string;
}

function modulesOf(html: string): InlinedModule[] {
  const m = /<script type="application\/json" id="st-modules">([\s\S]*?)<\/script>/.exec(html);
  if (!m) throw new Error('no st-modules block');
  return JSON.parse(m[1]);
}

describe('inlined viewer bundle (viewer/build.mjs)', () => {
  const modules = modulesOf(VIEWER_HTML);

  it('inlines three.js, the loaders and the viewer, entry last', () => {
    expect(modules.map((m) => m.id)).toEqual([
      'three_core',
      'three',
      'buffer_geometry_utils',
      'skeleton_utils',
      'gltf_loader',
      'orbit_controls',
      'room_environment',
      'playback',
      'viewer',
    ]);
  });

  it('only imports earlier inlined modules (no network, no bare specifiers)', () => {
    const seen = new Set<string>();
    const importRe = /^[ \t]*(?:import|export)\b[^;'"]*?\bfrom\s*(['"])([^'"]+)\1/gm;
    for (const m of modules) {
      for (const d of m.deps) expect(seen.has(d)).toBe(true);
      for (const [, , spec] of m.src.matchAll(importRe)) {
        expect(spec).toMatch(/^__ST_MODULE_[a-z_]+__$/);
      }
      seen.add(m.id);
    }
    expect(VIEWER_HTML).not.toMatch(/<script[^>]+src=/);
  });

  it('ships the sample GLB (≤ 1 MB) as a data URI', () => {
    const prefix = 'data:model/gltf-binary;base64,';
    expect(SAMPLE_GLB_DATA_URI.startsWith(prefix)).toBe(true);
    const b64 = SAMPLE_GLB_DATA_URI.slice(prefix.length);
    // First 4 bytes are the glTF magic; 'Z2xURg' is base64 of 'glTF'.
    expect(b64.startsWith('Z2xURg')).toBe(true);
    expect((b64.length * 3) / 4).toBeLessThanOrEqual(1024 * 1024);
  });
});
