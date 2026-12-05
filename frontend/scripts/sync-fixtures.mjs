// Copies the canonical contract fixtures into the app bundle (#12), so the mock API
// works fully offline. contracts/ stays the source of truth; never edit the copies.
//
//   node scripts/sync-fixtures.mjs          copy contracts/fixtures → assets/demo
//   node scripts/sync-fixtures.mjs --check  exit 1 if any copy is missing or stale

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const frontend = join(dirname(fileURLToPath(import.meta.url)), '..');
const contracts = join(frontend, '..', 'contracts');
const SETS = [
  { from: join(contracts, 'fixtures'), to: join(frontend, 'assets', 'demo') },
  { from: join(contracts, 'scene', 'fixtures'), to: join(frontend, 'assets', 'demo', 'scene') },
];
const check = process.argv.includes('--check');

let stale = 0;
for (const { from, to } of SETS) {
  const wanted = readdirSync(from).filter((f) => f.endsWith('.json')).sort();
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
    ? readdirSync(to).filter((f) => f.endsWith('.json') && !wanted.includes(f))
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
