import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';

test('source and deployed HTML allow the dynamic timeline CSS but keep scripts restricted', async () => {
  for (const file of ['src/index.html', 'index.html']) {
    const html = await readFile(resolve(process.cwd(), file), 'utf8');
    const policy = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
    assert.ok(policy, `missing CSP in ${file}`);
    assert.match(policy, /style-src 'self' 'unsafe-inline'/, file);
    assert.match(policy, /script-src 'self'/, file);
    assert.doesNotMatch(policy, /script-src[^;]*unsafe-inline/, file);
  }
});
