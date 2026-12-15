// Every package in the lockfile that runs an install script must be pinned in
// package.json "allowScripts" (npm 11), or a clean reinstall skips its setup.
// onnxruntime-node, protobufjs and sharp are what Kokoro (the Oracle's voice) needs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const pkg = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
const lock = JSON.parse(readFileSync(new URL('package-lock.json', root), 'utf8'));

const withScripts = Object.entries(lock.packages || {})
  .filter(([path, p]) => path && p.hasInstallScript)
  .map(([path, p]) => `${path.replace(/.*node_modules\//, '')}@${p.version}`);

test('every lockfile install script is pinned in allowScripts', () => {
  const allowed = pkg.allowScripts || {};
  const missing = withScripts.filter((id) => allowed[id] === undefined);
  assert.deepEqual(missing, [], `add to package.json allowScripts: ${missing.join(', ')}`);
});

test('the voice packages are allowed to run their setup', () => {
  const allowed = pkg.allowScripts || {};
  for (const name of ['onnxruntime-node', 'sharp']) {
    const id = withScripts.find((x) => x.startsWith(name + '@'));
    assert.ok(id, `${name} is in the lockfile with an install script`);
    assert.equal(allowed[id], true, `${id} allowed`);
  }
});
