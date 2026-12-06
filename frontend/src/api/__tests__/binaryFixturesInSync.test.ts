// The demo room the app bundles (#128, #155) must equal contracts/fixtures/demo-v3 byte for
// byte (`npm run sync:fixtures`), and match its SHA256SUMS. Skipped without contracts/.
type Fs = {
  existsSync(path: string): boolean;
  readdirSync(path: string): string[];
  readFileSync(path: string, enc?: string): Uint8Array & string;
};
const fs = jest.requireActual<Fs>('fs');
const crypto = jest.requireActual<{
  createHash(alg: string): { update(b: Uint8Array): { digest(enc: string): string } };
}>('crypto');

const frontend = process.cwd();
const contracts = `${frontend}/../contracts/fixtures/demo-v3`;
const pairs: [string, string, string][] = [
  [`${contracts}/glb`, `${frontend}/assets/demo/meshes`, '.glb'],
  [contracts, `${frontend}/assets/demo/demo-v3`, '.json'],
  [`${contracts}/agent`, `${frontend}/assets/demo/demo-v3/agent`, '.json'],
];
const sha = (b: Uint8Array) => crypto.createHash('sha256').update(b).digest('hex');

describe('bundled demo room matches contracts/fixtures/demo-v3', () => {
  const available = fs.existsSync(contracts);

  (available ? it : it.skip)('meshes and JSON are byte-identical (report.json not bundled)', () => {
    for (const [from, to, ext] of pairs) {
      // Child Safety's runs are bundled in their own folder (#168).
      const wanted = fs.readdirSync(from).filter((f) => f.endsWith(ext) && f !== 'report.json' && !f.startsWith('child_safety.') && !f.startsWith('accessibility.'));
      expect(fs.readdirSync(to).filter((f) => f.endsWith(ext)).sort()).toEqual(wanted.sort());
      for (const f of wanted) expect(sha(fs.readFileSync(`${to}/${f}`))).toBe(sha(fs.readFileSync(`${from}/${f}`)));
    }
  });

  (available ? it : it.skip)('every bundled copy matches SHA256SUMS', () => {
    const sums = (fs.readFileSync(`${contracts}/SHA256SUMS`, 'utf8') as string)
      .split('\n')
      .map((l) => l.match(/^([0-9a-f]{64})\s+\*?(.+)$/))
      .filter((m): m is RegExpMatchArray => !!m);
    let checked = 0;
    for (const [, hash, name] of sums) {
      const file = name.trim();
      const copy = file.startsWith('glb/')
        ? `${frontend}/assets/demo/meshes/${file.slice(4)}`
        : `${frontend}/assets/demo/demo-v3/${file}`;
      if (!fs.existsSync(copy)) continue; // README / report.json are not bundled
      expect(sha(fs.readFileSync(copy))).toBe(hash);
      checked += 1;
    }
    // 57 JSON (twin, levels.json, 15 requests, 15 runs, 10 compares, 15 poses), 7 agent
    // (index.json and 6 Glimmer recordings, #161) and 9 GLB.
    expect(checked).toBe(73);
  });

  it('bundles exactly the 9 demo-v3 GLBs (no obj_08: the duplicate rug was dropped), each glTF and ≤ 2 MB', () => {
    const dir = `${frontend}/assets/demo/meshes`;
    const glbs = fs.readdirSync(dir).filter((f) => f.endsWith('.glb'));
    expect(glbs.sort()).toEqual(['01', '02', '03', '04', '05', '06', '07', '09', '10'].map((n) => `obj_${n}.glb`));
    for (const f of glbs) {
      const b = fs.readFileSync(`${dir}/${f}`);
      expect(String.fromCharCode(b[0], b[1], b[2], b[3])).toBe('glTF');
      expect(b.length).toBeLessThanOrEqual(2 * 1024 * 1024);
    }
  });
});
