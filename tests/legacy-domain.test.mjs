import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LEGACY_REDIRECT_SECONDS,
  LEGACY_REDIRECT_TARGET,
  buildLegacyRedirectUrl,
  createLegacyMigrationController,
  dismissLegacyNotice,
  isLegacyDomainHost,
  isLegacyNoticeDismissed,
  shouldPromptLegacyMigration,
} from '../src/legacy-domain.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
  };
}

test('仅在 pages.dev 旧域名或 preview-migrate=1 时提示迁移，新域名不触发', () => {
  const storage = createMemoryStorage();
  assert.equal(isLegacyDomainHost('tuibiji.pages.dev'), true);
  assert.equal(isLegacyDomainHost('abc123.tuibiji.pages.dev'), true);
  assert.equal(isLegacyDomainHost('tuibiji.craster.top'), false);
  assert.equal(isLegacyDomainHost('localhost'), false);

  assert.equal(shouldPromptLegacyMigration({ hostname: 'tuibiji.pages.dev', search: '' }, storage), true);
  assert.equal(shouldPromptLegacyMigration({ hostname: 'tuibiji.craster.top', search: '' }, storage), false);
  assert.equal(shouldPromptLegacyMigration({ hostname: 'localhost', search: '?preview-migrate=1' }, storage), true);

  dismissLegacyNotice(storage);
  assert.equal(isLegacyNoticeDismissed(storage), true);
  assert.equal(shouldPromptLegacyMigration({ hostname: 'tuibiji.pages.dev', search: '' }, storage), false);
  assert.equal(shouldPromptLegacyMigration({ hostname: 'localhost', search: '?preview-migrate=1' }, storage), true);
});

test('跳转地址保留路径、其他参数和锚点，并清理 preview-migrate 参数', () => {
  assert.equal(
    buildLegacyRedirectUrl({ pathname: '/', search: '?cheat=1&preview-migrate=1', hash: '#top' }),
    `${LEGACY_REDIRECT_TARGET}/?cheat=1#top`,
  );
  assert.equal(
    buildLegacyRedirectUrl({ pathname: '/play', search: '?preview-migrate=1', hash: '' }),
    `${LEGACY_REDIRECT_TARGET}/play`,
  );
});

test('倒计时结束自动跳转，点击取消立即停止计时并记录会话内不再弹出', () => {
  const storage = createMemoryStorage();
  let callback = null;
  let cleared = 0;
  const ticks = [];
  const redirected = [];
  const controller = createLegacyMigrationController({
    seconds: 3,
    targetUrl: `${LEGACY_REDIRECT_TARGET}/`,
    storage,
    setIntervalFn: fn => { callback = fn; return 42; },
    clearIntervalFn: id => { if (id === 42) cleared += 1; },
    onTick: remaining => ticks.push(remaining),
    onRedirect: url => redirected.push(url),
  });
  assert.equal(LEGACY_REDIRECT_SECONDS, 8);
  assert.deepEqual(ticks, [3]);
  callback();
  callback();
  assert.deepEqual(ticks, [3, 2, 1]);
  assert.equal(redirected.length, 0);
  callback();
  assert.deepEqual(ticks, [3, 2, 1, 0]);
  assert.deepEqual(redirected, [`${LEGACY_REDIRECT_TARGET}/`]);
  assert.equal(cleared, 1);
  assert.equal(controller.isOpen(), false);

  let canceled = false;
  let cleared2 = 0;
  const controller2 = createLegacyMigrationController({
    seconds: 8,
    targetUrl: `${LEGACY_REDIRECT_TARGET}/`,
    storage,
    setIntervalFn: () => 99,
    clearIntervalFn: id => { if (id === 99) cleared2 += 1; },
    onCancel: () => { canceled = true; },
  });
  controller2.cancel();
  assert.equal(canceled, true);
  assert.equal(cleared2, 1);
  assert.equal(isLegacyNoticeDismissed(storage), true);
});
