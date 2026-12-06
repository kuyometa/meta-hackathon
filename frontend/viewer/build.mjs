// Builds the offline WebView viewer page (#58, ADR-0004 §4).
//
// No bundler is approved for frontend/, so this script inlines the ES modules the page
// needs (three.js core, GLTFLoader, OrbitControls and viewer/src/*) into one HTML string.
// Each module's import specifiers are rewritten to placeholders; at runtime a small boot
// script turns every module into a blob: URL (dependencies first) and imports the entry.
// Nothing is fetched from the network, so the page works in airplane mode.
//
// Output (git-ignored, rebuilt on `npm install` via postinstall):
//   viewer/dist/viewerBundle.js    VIEWER_HTML + SAMPLE_GLB_DATA_URI for the RN app
//   viewer/dist/viewerBundle.d.ts  their types
//   viewer/dist/viewer.html        the same page, for a desktop-browser preview
//
// Usage: node viewer/build.mjs

import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const three = join(root, 'node_modules', 'three');
const out = join(here, 'dist');

/** Modules in dependency order. `deps` maps an import specifier to a module id. */
const MODULES = [
  { id: 'three_core', file: join(three, 'build/three.core.js'), deps: {} },
  {
    id: 'three',
    file: join(three, 'build/three.module.js'),
    deps: { './three.core.js': 'three_core' },
  },
  {
    id: 'buffer_geometry_utils',
    file: join(three, 'examples/jsm/utils/BufferGeometryUtils.js'),
    deps: { three: 'three' },
  },
  {
    id: 'skeleton_utils',
    file: join(three, 'examples/jsm/utils/SkeletonUtils.js'),
    deps: { three: 'three' },
  },
  {
    id: 'gltf_loader',
    file: join(three, 'examples/jsm/loaders/GLTFLoader.js'),
    deps: {
      three: 'three',
      '../utils/BufferGeometryUtils.js': 'buffer_geometry_utils',
      '../utils/SkeletonUtils.js': 'skeleton_utils',
    },
  },
  {
    id: 'orbit_controls',
    file: join(three, 'examples/jsm/controls/OrbitControls.js'),
    deps: { three: 'three' },
  },
  {
    id: 'room_environment',
    file: join(three, 'examples/jsm/environments/RoomEnvironment.js'),
    deps: { three: 'three' },
  },
  { id: 'playback', file: join(here, 'src/playback.js'), deps: {} },
  {
    id: 'viewer',
    file: join(here, 'src/viewer.js'),
    deps: {
      three: 'three',
      'three/addons/loaders/GLTFLoader.js': 'gltf_loader',
      'three/addons/controls/OrbitControls.js': 'orbit_controls',
      'three/addons/environments/RoomEnvironment.js': 'room_environment',
      './playback.js': 'playback',
    },
  },
];
const ENTRY = 'viewer';

/** The Home mascot page (#186): three.js, GLTFLoader and the room environment only. */
const MASCOT_MODULES = [
  ...MODULES.filter((m) => ['three_core', 'three', 'buffer_geometry_utils', 'skeleton_utils', 'gltf_loader', 'room_environment'].includes(m.id)),
  {
    id: 'mascot',
    file: join(here, 'src/mascot.js'),
    deps: {
      three: 'three',
      'three/addons/loaders/GLTFLoader.js': 'gltf_loader',
      'three/addons/environments/RoomEnvironment.js': 'room_environment',
    },
  },
];
const SAMPLE_GLB = join(here, 'assets/sample-lamp.glb');

/** Static `import … from '…'` / `export … from '…'` at the start of a line. */
const IMPORT_RE = /^([ \t]*(?:import|export)\b[^;'"]*?\bfrom\s*)(['"])([^'"]+)\2/gm;
/** Side-effect imports and dynamic import() are not supported by this inliner. */
const UNSUPPORTED_RE = /^[ \t]*import\s*['"(]/m;

const placeholder = (id) => `__ST_MODULE_${id}__`;

function rewrite(mod) {
  const src = readFileSync(mod.file, 'utf8');
  if (UNSUPPORTED_RE.test(src)) {
    throw new Error(`${mod.file}: side-effect or dynamic import is not supported`);
  }
  const used = new Set();
  const code = src.replace(IMPORT_RE, (_m, head, q, spec) => {
    const dep = mod.deps[spec];
    if (!dep) throw new Error(`${mod.file}: unresolved import '${spec}'`);
    used.add(dep);
    return `${head}${q}${placeholder(dep)}${q}`;
  });
  for (const dep of Object.values(mod.deps)) {
    if (!used.has(dep)) throw new Error(`${mod.file}: expected an import of '${dep}'`);
  }
  return { id: mod.id, deps: [...used], src: code };
}

/** JSON that is safe inside an inline <script>. */
function scriptJson(value) {
  return JSON.stringify(value)
    .replace(/<\//g, '<\\/')
    .replace(/<!--/g, '<\\!--')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

const boot = (entry) => `(function () {
  function fail(e) {
    var msg = JSON.stringify({ type: 'error', message: 'viewer boot failed', detail: String((e && e.message) || e) });
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(msg);
    else console.error(msg);
  }
  try {
    var modules = JSON.parse(document.getElementById('st-modules').textContent);
    var urls = {};
    modules.forEach(function (m) {
      var src = m.src;
      m.deps.forEach(function (d) {
        src = src.split('__ST_MODULE_' + d + '__').join(urls[d]);
      });
      urls[m.id] = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    });
    import(urls['${entry}']).catch(fail);
  } catch (e) {
    fail(e);
  }
})();`;

function buildHtml(modules, entry = ENTRY, background = '#EEF2F5') {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<title>SafeTwin viewer</title>
<style>
  html, body { margin: 0; height: 100%; overflow: hidden; background: ${background}; }
  #c { display: block; width: 100%; height: 100%; touch-action: none; }
</style>
</head>
<body>
<canvas id="c"></canvas>
<script type="application/json" id="st-modules">${scriptJson(modules)}</script>
<script>${boot(entry)}</script>
</body>
</html>
`;
}

function main() {
  const modules = MODULES.map(rewrite);
  const html = buildHtml(modules);
  const mascotHtml = buildHtml(MASCOT_MODULES.map(rewrite), 'mascot', 'transparent');
  const glb = readFileSync(SAMPLE_GLB);
  if (glb.length > 1024 * 1024) throw new Error('sample GLB is over 1 MB');
  const glbUri = `data:model/gltf-binary;base64,${glb.toString('base64')}`;

  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'viewer.html'), html);
  writeFileSync(join(out, 'mascot.html'), mascotHtml);
  writeFileSync(
    join(out, 'viewerBundle.js'),
    `// Generated by viewer/build.mjs. Do not edit.\n` +
      `export const VIEWER_HTML = ${JSON.stringify(html)};\n` +
      `export const SAMPLE_GLB_DATA_URI = ${JSON.stringify(glbUri)};\n` +
      `export const MASCOT_HTML = ${JSON.stringify(mascotHtml)};\n`,
  );
  writeFileSync(
    join(out, 'viewerBundle.d.ts'),
    `// Generated by viewer/build.mjs. Do not edit.\n` +
      `/** Self-contained viewer page (three.js inlined, no network). */\n` +
      `export declare const VIEWER_HTML: string;\n` +
      `/** viewer/assets/sample-lamp.glb as a data: URI. */\n` +
      `export declare const SAMPLE_GLB_DATA_URI: string;\n` +
      `/** The Home mascot page (#186), same inlining, transparent background. */\n` +
      `export declare const MASCOT_HTML: string;\n`,
  );
  const kb = (f) => Math.round(statSync(join(out, f)).size / 1024);
  console.log(
    `viewer: ${modules.length} modules inlined, viewer.html ${kb('viewer.html')} KB, ` +
      `sample GLB ${Math.round(glb.length / 1024)} KB, mascot.html ${kb('mascot.html')} KB`,
  );
}

main();
