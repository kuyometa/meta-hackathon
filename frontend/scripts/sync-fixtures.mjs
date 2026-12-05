// Copies the canonical contract fixtures (JSON, and the demo-room GLBs) into the app
// bundle (#12, #36), so the mock API and the 3D viewer work fully offline. contracts/ stays the source of truth; never edit the copies.
//
//   node scripts/sync-fixtures.mjs          copy contracts/fixtures → assets/demo
//   node scripts/sync-fixtures.mjs --check  exit 1 if any copy is missing or stale

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const frontend = join(dirname(fileURLToPath(import.meta.url)), '..');
const contracts = join(frontend, '..', 'contracts');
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
  {
    from: join(contracts, 'fixtures', 'demo35', 'glb'),
    to: join(frontend, 'assets', 'demo', 'meshes'),
    ext: '.glb',
  },
];
const check = process.argv.includes('--check');

let stale = 0;
for (const { from, to, ext, only } of SETS) {
  if (!existsSync(from)) {
    console.log(`skipped (no ${from})`);
    continue;
  }
  const wanted = readdirSync(from)
    .filter((f) => f.endsWith(ext) && (!only || only.includes(f)))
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
