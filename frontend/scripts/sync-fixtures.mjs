// Copies the canonical contract fixtures (JSON, and the demo-room GLBs) into the app
// bundle (#12, #36), so the mock API and the 3D viewer work fully offline. contracts/ stays the source of truth; never edit the copies.
//
//   node scripts/sync-fixtures.mjs          copy contracts/fixtures → assets/demo
//   node scripts/sync-fixtures.mjs --check  exit 1 if any copy is missing or stale

import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const frontend = join(dirname(fileURLToPath(import.meta.url)), '..');
const contracts = join(frontend, '..', 'contracts');
const CHILD_SAFETY = [
  'child_safety.run-request.baseline.json',
  'child_safety.run-request.fixed.json',
  'child_safety.run.baseline.json',
  'child_safety.run.fixed.json',
];
const ACCESSIBILITY = [
  'accessibility.run-request.baseline.json',
  'accessibility.run-request.fixed.json',
  'accessibility.run.baseline.json',
  'accessibility.run.fixed.json',
];
const SETS = [
  { from: join(contracts, 'fixtures'), to: join(frontend, 'assets', 'demo'), ext: '.json' },
  {
    from: join(contracts, 'scene', 'fixtures'),
    to: join(frontend, 'assets', 'demo', 'scene'),
    ext: '.json',
  },
  // The demo room from the one fal run (#35, #77): its twin, its run and the SAM 3D meshes.
  {
    from: join(contracts, 'fixtures', 'demo35'),
    to: join(frontend, 'assets', 'demo', 'demo35'),
    ext: '.json',
    only: ['room-session.json', 'earthquake.run.json'],
  },
  // The scanned demo room's poses.v2 (#98).
  {
    from: join(contracts, 'scene', 'fixtures', 'scanned-room'),
    to: join(frontend, 'assets', 'demo', 'scene', 'scanned-room'),
    ext: '.json',
  },
  // The scanned demo room (#80, #97): the metric twin and its runs.
  {
    from: join(contracts, 'fixtures', 'scanned-room'),
    to: join(frontend, 'assets', 'demo', 'scanned-room'),
    ext: '.json',
  },
  // The demo room (#155): demo-v3, its twin and the runs, compares and poses.v2 at every
  // intensity stop (levels.json).
  {
    from: join(contracts, 'fixtures', 'demo-v3'),
    to: join(frontend, 'assets', 'demo', 'demo-v3'),
    ext: '.json',
    exclude: ['report.json', ...CHILD_SAFETY, ...ACCESSIBILITY],
  },
  // Child Safety (beta, #165, #168): the static_rules runs on the demo room.
  {
    from: join(contracts, 'fixtures', 'demo-v3'),
    to: join(frontend, 'assets', 'demo', 'child-safety'),
    ext: '.json',
    only: CHILD_SAFETY,
  },
  // Accessibility (beta, #175, #178): the reach_and_path runs on the demo room.
  {
    from: join(contracts, 'fixtures', 'demo-v3'),
    to: join(frontend, 'assets', 'demo', 'accessibility'),
    ext: '.json',
    only: ACCESSIBILITY,
  },
  // Muse Glimmer's recorded advice for six of its runs (#160, #161), with index.json.
  {
    from: join(contracts, 'fixtures', 'demo-v3', 'agent'),
    to: join(frontend, 'assets', 'demo', 'demo-v3', 'agent'),
    ext: '.json',
  },
  // Its SAM 3D meshes are the only GLBs in the app bundle (#128, #155).
  {
    from: join(contracts, 'fixtures', 'demo-v3', 'glb'),
    to: join(frontend, 'assets', 'demo', 'meshes'),
    ext: '.glb',
  },
  // The office lobby (#194, #195): a second recorded room, laid out like demo-v3; its
  // Child Safety and Accessibility runs stay next to its earthquake runs.
  {
    from: join(contracts, 'fixtures', 'demo-lobby'),
    to: join(frontend, 'assets', 'demo', 'demo-lobby'),
    ext: '.json',
    exclude: ['report.json'],
  },
  {
    from: join(contracts, 'fixtures', 'demo-lobby', 'glb'),
    to: join(frontend, 'assets', 'demo', 'meshes-lobby'),
    ext: '.glb',
  },
];

/** The demo room ships SHA256SUMS (#122): refuse to copy a file that doesn't match it. */
function verifySums(dir) {
  const sums = join(dir, 'SHA256SUMS');
  if (!existsSync(sums)) return 0;
  let bad = 0;
  for (const line of readFileSync(sums, 'utf8').split('\n')) {
    const m = line.match(/^([0-9a-f]{64})\s+\*?(.+)$/);
    if (!m) continue;
    const file = join(dir, m[2].trim());
    const got = existsSync(file) ? createHash('sha256').update(readFileSync(file)).digest('hex') : 'missing';
    if (got !== m[1]) {
      bad += 1;
      console.error(`checksum mismatch: ${file}`);
    }
  }
  return bad;
}
for (const room of ['demo-v3', 'demo-lobby']) {
  if (verifySums(join(contracts, 'fixtures', room)) > 0) {
    console.error(`contracts/fixtures/${room} does not match its SHA256SUMS; not syncing.`);
    process.exit(1);
  }
}
const check = process.argv.includes('--check');

let stale = 0;
for (const { from, to, ext, only, exclude } of SETS) {
  if (!existsSync(from)) {
    console.log(`skipped (no ${from})`);
    continue;
  }
  const wanted = readdirSync(from)
    .filter((f) => f.endsWith(ext) && (!only || only.includes(f)) && !(exclude ?? []).includes(f))
    .sort();
  if (!check) mkdirSync(to, { recursive: true });
  for (const name of wanted) {
    const src = join(from, name);
    const dst = join(to, name);
    const same = existsSync(dst) && readFileSync(src).equals(readFileSync(dst));
    if (same) continue;
    stale += 1;
    if (check) console.error(`stale: ${dst}`);
    else copyFileSync(src, dst);
  }
  // Copies whose contract fixture was removed.
  const extra = existsSync(to)
    ? readdirSync(to).filter((f) => f.endsWith(ext) && !wanted.includes(f))
    : [];
  for (const name of extra) {
    stale += 1;
    if (check) console.error(`extra: ${join(to, name)}`);
    else rmSync(join(to, name));
  }
}

if (check && stale > 0) {
  console.error(`${stale} fixture copies out of date; run: npm run sync:fixtures`);
  process.exit(1);
}
console.log(check ? 'fixtures in sync' : `fixtures synced (${stale} updated)`);
