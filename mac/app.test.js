import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

// A copy in a folder with awkward characters, with stand-ins for the Mac-only commands.
const root = join(mkdtempSync(join(tmpdir(), 'amelie-')), `it's "my" folder`);
for (const f of ['api.js', 'auth.js', 'platforms.js', 'server.js', 'package.json', 'public', 'mac/app.sh']) {
  cpSync(join(import.meta.dirname, '..', f), join(root, f), { recursive: true });
}
const bin = join(root, 'bin');
mkdirSync(bin);
for (const name of ['open', 'caffeinate']) {
  writeFileSync(join(bin, name), `#!/bin/sh\necho "$@" >>"${'$'}(dirname "$0")/${name}.log"\n`);
  chmodSync(join(bin, name), 0o755);
}
const env = { ...process.env, PORT: '3198', PATH: `${bin}:${process.env.PATH}` };
delete env.DATA_DIR;
const app = (...args) => spawnSync('/bin/sh', [join(root, 'mac/app.sh'), ...args], { env, encoding: 'utf8' });
const opened = () => readFileSync(join(bin, 'open.log'), 'utf8').trim().split('\n').length;
after(() => app('stop'));

test('the Mac app starts once, reports a running upload, and stops', async () => {
  const missing = app('start', process.execPath);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /\.env file with your keys is missing/);

  writeFileSync(join(root, '.env'), '');
  assert.equal(app('start', process.execPath).status, 0);
  const pid = readFileSync(join(root, 'data/app.pid'), 'utf8');
  assert.equal(app('start', process.execPath).status, 0);
  assert.equal(readFileSync(join(root, 'data/app.pid'), 'utf8'), pid);
  assert.equal(opened(), 2);

  assert.notEqual(app('busy').status, 0);
  writeFileSync(join(root, 'data/posts/x.json'), JSON.stringify({ results: { youtube: { status: 'publishing' } } }, null, 2));
  assert.equal(app('busy').status, 0);

  app('stop');
  await new Promise((r) => setTimeout(r, 300));
  assert.notEqual(app('busy').status, 0);
  await assert.rejects(fetch('http://localhost:3198/accounts'));
  // A leftover number that now belongs to some other program must be left alone.
  writeFileSync(join(root, 'data/app.pid'), String(process.pid));
  app('stop');

  const broken = app('start', '/no/such/node');
  assert.equal(broken.status, 1);
  assert.match(broken.stderr, /could not start/);
});
