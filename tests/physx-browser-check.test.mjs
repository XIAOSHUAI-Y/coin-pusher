import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { fixPhysxBrowserCheck } from '../tools/build.mjs';

test('PhysX 浏览器检查区分安卓 WebView 与 Safari', async () => {
  const source = fixPhysxBrowserCheck(await readFile(new URL('../node_modules/physx-js-webidl/physx-js-webidl.mjs', import.meta.url), 'utf8'));
  const check = source.split('// include: minimum_runtime_check.js')[1].split('// end include: minimum_runtime_check.js')[0];
  const run = userAgent => runInNewContext(check, { navigator: { userAgent } });
  assert.doesNotThrow(() => run('Mozilla/5.0 (Linux; Android 13) Version/4.0 Chrome/119.0.0.0 Mobile Safari/537.36 MicroMessenger/8.0'));
  assert.throws(() => run('Mozilla/5.0 (Linux; Android 9) Version/4.0 Chrome/80.0.0.0 Mobile Safari/537.36'), /requires Chrome v85/);
  assert.throws(() => run('Mozilla/5.0 (iPhone) Version/14.0 Mobile Safari/604.1'), /requires Safari v15/);
  assert.doesNotThrow(() => run('Mozilla/5.0 (iPhone) Version/17.0 Mobile Safari/604.1'));
  assert.throws(() => fixPhysxBrowserCheck('changed dependency'), /浏览器检查已变更/);
});
