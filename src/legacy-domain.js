/** 旧版 pages.dev 域名迁移至新主域名 tuibiji.craster.top 的判定与倒计时跳转逻辑。 */

export const LEGACY_REDIRECT_TARGET = 'https://tuibiji.craster.top';
export const LEGACY_REDIRECT_SECONDS = 8;
export const LEGACY_DISMISS_STORAGE_KEY = 'coin-pusher.legacy-domain-dismissed.v1';

export function isLegacyDomainHost(hostname) {
  if (typeof hostname !== 'string') return false;
  const host = hostname.trim().toLowerCase();
  return host === 'tuibiji.pages.dev' || host.endsWith('.pages.dev');
}

export function hasPreviewMigrateParam(search) {
  if (typeof search !== 'string' || !search) return false;
  try {
    return new URLSearchParams(search).get('preview-migrate') === '1';
  } catch {
    return false;
  }
}

export function isLegacyNoticeDismissed(storage = typeof sessionStorage !== 'undefined' ? sessionStorage : null) {
  try {
    return storage?.getItem(LEGACY_DISMISS_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function dismissLegacyNotice(storage = typeof sessionStorage !== 'undefined' ? sessionStorage : null) {
  try {
    storage?.setItem(LEGACY_DISMISS_STORAGE_KEY, '1');
  } catch {
    // 隐私模式或存储受限时忽略持久化错误，仍允许当前页面关闭弹窗。
  }
}

export function shouldPromptLegacyMigration(
  locationLike = typeof window !== 'undefined' ? window.location : null,
  storage = typeof sessionStorage !== 'undefined' ? sessionStorage : null,
) {
  if (!locationLike) return false;
  if (hasPreviewMigrateParam(locationLike.search ?? '')) return true;
  if (!isLegacyDomainHost(locationLike.hostname ?? '')) return false;
  return !isLegacyNoticeDismissed(storage);
}

/** 构造迁移目标地址，保留路径、其他查询参数与锚点，并移除预览触发参数。 */
export function buildLegacyRedirectUrl(locationLike, targetOrigin = LEGACY_REDIRECT_TARGET) {
  const pathname = typeof locationLike?.pathname === 'string' && locationLike.pathname ? locationLike.pathname : '/';
  const rawSearch = typeof locationLike?.search === 'string' ? locationLike.search : '';
  const hash = typeof locationLike?.hash === 'string' ? locationLike.hash : '';
  let search = '';
  if (rawSearch) {
    try {
      const params = new URLSearchParams(rawSearch);
      params.delete('preview-migrate');
      const serialized = params.toString();
      if (serialized) search = `?${serialized}`;
    } catch {
      search = rawSearch;
    }
  }
  return `${targetOrigin.replace(/\/+$/, '')}${pathname.startsWith('/') ? pathname : `/${pathname}`}${search}${hash}`;
}

/**
 * 托管迁移弹窗的倒计时、取消与立即跳转。
 * 若首屏内联脚本已经提前挂载同一弹窗，可传入已有控制器同步文案与生命周期。
 */
export function createLegacyMigrationController({
  seconds = LEGACY_REDIRECT_SECONDS,
  targetUrl,
  onTick,
  onCancel,
  onRedirect,
  storage = typeof sessionStorage !== 'undefined' ? sessionStorage : null,
  setIntervalFn = globalThis.setInterval,
  clearIntervalFn = globalThis.clearInterval,
  isPreview = false,
}) {
  let remaining = Math.max(1, Math.floor(seconds));
  let closed = false;
  let timer = null;

  const stop = () => {
    if (timer !== null) {
      clearIntervalFn(timer);
      timer = null;
    }
  };

  const redirectNow = () => {
    if (closed) return;
    closed = true;
    stop();
    onRedirect?.(targetUrl);
  };

  const cancel = () => {
    if (closed) return;
    closed = true;
    stop();
    if (!isPreview) dismissLegacyNotice(storage);
    onCancel?.();
  };

  onTick?.(remaining, seconds);
  timer = setIntervalFn(() => {
    if (closed) return;
    remaining -= 1;
    if (remaining <= 0) {
      onTick?.(0, seconds);
      redirectNow();
      return;
    }
    onTick?.(remaining, seconds);
  }, 1000);

  return {
    getRemaining: () => remaining,
    isOpen: () => !closed,
    cancel,
    redirectNow,
    dispose: stop,
  };
}
