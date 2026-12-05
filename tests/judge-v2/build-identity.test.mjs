import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { getBuildIdentity } from '../../server/buildIdentity.ts';

test('readiness identity tracks runtime and served assets without depending on .git or index HTML changes', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'nasih-build-identity-'));
  const other = mkdtempSync(path.join(tmpdir(), 'nasih-private-build-'));
  try {
    mkdirSync(path.join(root, 'dist/assets'), { recursive: true });
    mkdirSync(path.join(root, 'server'));
    writeFileSync(path.join(root, 'server.ts'), 'runtime-v1');
    writeFileSync(path.join(root, 'dist/index.html'), '<script src="/assets/app.js"></script>');
    writeFileSync(path.join(root, 'dist/assets/app.js'), 'client-v1');
    const first = getBuildIdentity({ root, production: true });
    assert.equal(first.gitCommit, null);
    assert.equal(first.gitDirty, null);
    assert.match(first.sourceSha256, /^[a-f0-9]{64}$/);
    assert.match(first.clientSha256, /^[a-f0-9]{64}$/);
    assert.equal(getBuildIdentity({ root, production: true }).id, first.id);

    writeFileSync(path.join(root, 'dist/assets/app.js'), 'client-v2');
    const client = getBuildIdentity({ root, production: true });
    assert.equal(client.sourceSha256, first.sourceSha256);
    assert.notEqual(client.clientSha256, first.clientSha256);
    assert.notEqual(client.id, first.id);
    writeFileSync(path.join(root, 'server.ts'), 'runtime-v2');
    const runtime = getBuildIdentity({ root, production: true });
    assert.notEqual(runtime.sourceSha256, client.sourceSha256);
    assert.equal(runtime.clientSha256, client.clientSha256);
    assert.notEqual(runtime.id, client.id);

    mkdirSync(path.join(root, 'docs'));
    writeFileSync(path.join(root, 'docs/results.json'), 'test report');
    writeFileSync(path.join(root, '.env'), 'SECRET=must-not-be-read');
    writeFileSync(path.join(other, 'secret'), 'private-file');
    symlinkSync(other, path.join(root, 'server/private-link'));
    assert.deepEqual(getBuildIdentity({ root, production: true }), runtime);
    const dev = getBuildIdentity({ root, production: false });
    assert.equal(dev.clientSha256, null);
    assert.equal(dev.mode, 'development');
    assert.doesNotMatch(JSON.stringify(dev), /must-not-be-read|private-file/);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(other, { recursive: true, force: true });
  }
});
