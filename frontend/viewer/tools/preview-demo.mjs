// Desktop preview of demo rooms in the real viewer page (#151). Throw-away, not merged.
//
//   node viewer/tools/preview-demo.mjs <out-dir> <name>=<fixture-dir>[@<objId>:<yawDeg>,...] ...
//
// `@obj_02:180` turns an object about its vertical axis, in place; `@obj_06:90:0.2:0` also
// moves it 0.2 m in x and 0 m in z (preview only: a what-if
// for the human, the fixture is not changed; the poses are the recorded run's).
//
// Writes <out-dir>/<name>/index.html (the bundled viewer page plus a small control strip),
// the room's GLBs and its poses.v2 files, and <out-dir>/index.html with every room side by
// side. Serve <out-dir> on localhost (GLBs load over http, not file://).

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const viewerHtml = readFileSync(join(here, '..', 'dist', 'viewer.html'), 'utf8');
const [outDir, ...specs] = process.argv.slice(2);
if (!outDir || specs.length === 0) {
  console.error('usage: preview-demo.mjs <out-dir> <name>=<fixture-dir> ...');
  process.exit(1);
}

const HARNESS = `(${harness.toString()})();`;
const RUNS = ['baseline', 'anchor-bookshelf', 'fixed'];
const names = [];

for (const spec of specs) {
  const [name, rest] = spec.split('=');
  const [dir, yawSpec] = rest.split('@');
  const edits = (yawSpec ? yawSpec.split(',') : []).map((y) => y.split(':'));
  const yaw = Object.fromEntries(edits.map(([id, deg]) => [id, Number(deg)]));
  const shift = Object.fromEntries(edits.map(([id, , dx = 0, dz = 0]) => [id, [Number(dx), Number(dz)]]));
  names.push(name);
  const out = join(outDir, name);
  mkdirSync(join(out, 'glb'), { recursive: true });
  mkdirSync(join(out, 'runs'), { recursive: true });
  const session = JSON.parse(readFileSync(join(dir, 'room-session.json'), 'utf8'));
  for (const f of readdirSync(join(dir, 'glb'))) copyFileSync(join(dir, 'glb', f), join(out, 'glb', f));
  const runs = {};
  for (const key of RUNS) {
    const file = join(dir, `earthquake.run.strong.${key}.json`);
    if (!existsSync(file)) continue;
    const run = JSON.parse(readFileSync(file, 'utf8'));
    const poses = basename(run.playback.keyframesUrl);
    copyFileSync(join(dir, poses), join(out, 'runs', poses));
    runs[key] = { runId: run.runId, poses: `runs/${poses}`, engine: run.engine };
  }
  const glbs = new Set(readdirSync(join(out, 'glb')));
  const config = { name, session, runs, glbs: [...glbs], yaw, shift };
  const harness = `<script>window.__preview = ${JSON.stringify(config)};</script>\n<script>${HARNESS}</script>\n`;
  writeFileSync(join(out, 'index.html'), viewerHtml.replace('</body>', `${harness}</body>`));
  console.log(`${name}: ${session.objects.length} objects, ${glbs.size} GLBs, runs ${Object.keys(runs).join(', ')}`);
}

writeFileSync(
  join(outDir, 'index.html'),
  `<!DOCTYPE html><html><head><meta charset="utf-8"><title>SafeTwin demo rooms, side by side (#151)</title>
<style>body{margin:0;font:14px -apple-system,system-ui,sans-serif;background:#111;color:#eee}
.row{display:flex;height:100vh}.col{flex:1;display:flex;flex-direction:column;border-right:1px solid #333}
.col h2{margin:0;padding:6px 10px;font-size:14px;font-weight:600}.col a{color:#9cf;margin-left:8px;font-weight:400}
iframe{flex:1;border:0;width:100%}</style></head><body><div class="row">
${names.map((n) => `<div class="col"><h2>${n}<a href="${n}/" target="_blank">open alone</a></h2><iframe src="${n}/"></iframe></div>`).join('\n')}
</div></body></html>`,
);
console.log(`side by side: ${join(outDir, 'index.html')}`);

// Runs in the page: the app's side of the bridge (RoomViewer + runScene), minus React Native.
function harness() {
  const P = window.__preview;
  const BOX = ['#B07A4F', '#6B7C85', '#8C6A9E', '#7D9A6B', '#C9B48A', '#5F8FA8', '#A86B6B'];
  const quat = ([x, y, z]) => {
    const c1 = Math.cos(x / 2), c2 = Math.cos(y / 2), c3 = Math.cos(z / 2);
    const s1 = Math.sin(x / 2), s2 = Math.sin(y / 2), s3 = Math.sin(z / 2);
    return [s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 + s1 * s2 * c3, c1 * c2 * c3 - s1 * s2 * s3];
  };
  const s = P.session;
  // q * yaw(deg): a turn about the object's own vertical axis (preview what-if).
  const turn = (q, id) => {
    const deg = P.yaw[id];
    if (!deg) return q;
    const h = (deg * Math.PI) / 360, by = Math.sin(h), bw = Math.cos(h);
    const [x, y, z, w] = q;
    return [x * bw - z * by, y * bw + w * by, z * bw + x * by, w * bw - y * by];
  };
  const objects = s.objects.map((o, i) => ({
    id: o.id,
    label: o.displayName,
    position: P.shift[o.id] ? [o.transform.position[0] + P.shift[o.id][0], o.transform.position[1], o.transform.position[2] + P.shift[o.id][1]] : [...o.transform.position],
    quaternion: turn(quat(o.transform.rotation), o.id),
    size: { width: o.dimensionsM.width, height: o.dimensionsM.height, depth: o.dimensionsM.depth },
    color: BOX[i % BOX.length],
    mesh: P.glbs.includes(`${o.id}.glb`) ? { uri: new URL(`glb/${o.id}.glb`, location.href).href } : undefined,
  }));
  const { width, length, height } = s.room.dimensionsM;
  const room = {
    width, length, height,
    openings: s.openings.filter((o) => o.kind === 'door').map((o) => ({ id: o.id, position: o.position, widthM: o.widthM, heightM: o.heightM })),
  };
  const expected = objects.filter((o) => o.mesh).length;
  const send = (c) => window.__stViewer.receive(c);
  let scheme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  let meshes = 0, meshesReady, started = false;
  const meshesDone = new Promise((r) => (meshesReady = r));
  const status = (t) => (document.getElementById('pv-status').textContent = t);

  window.ReactNativeWebView = {
    postMessage(json) {
      const e = JSON.parse(json);
      if (e.type === 'ready') boot();
      if (e.type === 'mesh' && ++meshes >= expected) meshesReady();
      if (e.type === 'meshesDone') meshesReady();
      if (e.type === 'ended') status('ended: Replay to watch again');
      if (e.type === 'error') status(`error: ${e.message}`);
    },
  };

  async function poses(key) {
    const doc = await (await fetch(P.runs[key].poses)).json();
    return {
      fps: doc.fps, durationSec: doc.durationSec, floor: doc.floor.positions,
      tracks: doc.tracks.map((t) => {
        if (!P.yaw[t.objectId]) return { objectId: t.objectId, positions: t.positions, quaternions: t.quaternions };
        const q = t.quaternions.slice();
        for (let i = 0; i < q.length; i += 4) q.splice(i, 4, ...turn(q.slice(i, i + 4), t.objectId));
        const [dx, dz] = P.shift[t.objectId] || [0, 0];
        const pos = t.positions.map((v, i) => v + (i % 3 === 0 ? dx : i % 3 === 2 ? dz : 0));
        return { objectId: t.objectId, positions: pos, quaternions: q };
      }),
      markers: (doc.markers || []).map((m) => ({ objectId: m.objectId, timeSec: m.timeSec, severity: m.severity, event: m.event, ...(m.targetId ? { targetId: m.targetId } : {}) })),
    };
  }
  async function play(key) {
    document.querySelectorAll('#pv button[data-run]').forEach((b) => (b.style.fontWeight = b.dataset.run === key ? '700' : '400'));
    status(`${key}: ${P.runs[key].runId}, loading poses…`);
    const p = await poses(key);
    send({ type: 'play', poses: p });
    status(`${key}: ${P.runs[key].runId} (${p.durationSec.toFixed(1)} s, ${p.markers.length} markers)`);
  }
  let current = 'baseline';
  async function boot() {
    if (started) return;
    if (!window.__stViewer) return void setTimeout(boot, 100);
    started = true;
    send({ type: 'settings', reduceMotion: false, colorScheme: scheme });
    send({ type: 'loadRoom', room, objects });
    status(`loading ${expected} meshes…`);
    await Promise.race([meshesDone, new Promise((r) => setTimeout(r, 12000))]);
    play(current);
  }

  const bar = document.createElement('div');
  bar.id = 'pv';
  bar.style.cssText = 'position:fixed;left:8px;right:8px;bottom:8px;display:flex;flex-wrap:wrap;gap:6px;align-items:center;font:13px -apple-system,system-ui,sans-serif;background:rgba(0,0,0,.6);color:#fff;padding:6px 8px;z-index:9';
  const btn = (label, on, run) => {
    const b = document.createElement('button');
    b.textContent = label;
    if (run) b.dataset.run = run;
    b.style.cssText = 'font:inherit;padding:4px 10px;border:1px solid #fff;background:transparent;color:#fff;cursor:pointer';
    b.onclick = on;
    bar.appendChild(b);
  };
  const title = document.createElement('strong');
  title.textContent = `${P.name} · ${s.objects.length} objects${Object.keys(P.yaw).length ? ' · what-if: ' + Object.entries(P.yaw).map(([k, v]) => k + ' turned ' + v + '°' + (P.shift[k] && (P.shift[k][0] || P.shift[k][1]) ? ' moved ' + P.shift[k].join('/') + ' m' : '')).join(', ') : ''}`;
  bar.appendChild(title);
  for (const key of Object.keys(P.runs)) btn(key, () => play((current = key)), key);
  btn('Replay', () => play(current));
  btn('Light / dark', () => {
    scheme = scheme === 'dark' ? 'light' : 'dark';
    send({ type: 'settings', reduceMotion: false, colorScheme: scheme });
  });
  const st = document.createElement('span');
  st.id = 'pv-status';
  bar.appendChild(st);
  document.body.appendChild(bar);
  // The page may already have reported ready before this script ran.
  setTimeout(boot, 300);
}
