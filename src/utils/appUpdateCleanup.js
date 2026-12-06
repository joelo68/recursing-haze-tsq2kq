// Limit cleanup to this application's worker scope and Workbox caches.
const withTimeout = async (work, timeoutMs) => {
  let timer;
  try {
    return await Promise.race([work, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('update_cleanup_timeout')), timeoutMs); })]);
  } finally { clearTimeout(timer); }
};
export async function clearAppUpdateCaches({ navigatorRef = navigator, cachesRef = globalThis.caches, origin = location.origin, basePath = import.meta.env?.BASE_URL || '/', timeoutMs = 10000 } = {}) {
  const appScope = new URL(basePath, origin).href;
  if (navigatorRef?.serviceWorker?.getRegistrations) {
    const registrations = await withTimeout(navigatorRef.serviceWorker.getRegistrations(), timeoutMs);
    const matching = registrations.filter(r => r.scope === appScope);
    const results = await withTimeout(Promise.all(matching.map(r => r.unregister())), timeoutMs);
    if (results.some(result => result === false)) throw new Error('worker_unregister_failed');
  }
  if (cachesRef?.keys) {
    const names = await withTimeout(cachesRef.keys(), timeoutMs);
    const matches = names.filter(name => name.startsWith('workbox-') && name.includes(appScope));
    await withTimeout(Promise.all(matches.map(name => cachesRef.delete(name))), timeoutMs);
  }
}
export function updateTargetKey(marker) {
  return [marker?.version || '', marker?.entryAsset || '', marker?.releaseSourceCommit || '', marker?.revision || 0].join('|');
}
