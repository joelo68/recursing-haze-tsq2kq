// Firestore listeners terminate after an error. Retry transient failures only,
// and stop every pending callback when the authenticated scope changes.
export function listenToTargetSummary({ subscribe, onSnapshot, onFailure, schedule = setTimeout, cancel = clearTimeout }) {
  let stopped = false;
  let unsubscribe = () => {};
  let timer;
  let failures = 0;
  const delays = [1000, 4000, 10000];
  const start = () => {
    if (stopped) return;
    unsubscribe = subscribe((snapshot) => {
      if (stopped) return;
      failures = 0;
      onSnapshot(snapshot);
    }, (error) => {
      if (stopped) return;
      const code = String(error?.code || '');
      const retry = ['unavailable', 'deadline-exceeded', 'aborted', 'resource-exhausted'].includes(code) && failures < delays.length;
      onFailure(error, retry);
      if (retry) timer = schedule(start, delays[failures++]);
    });
  };
  start();
  return () => { stopped = true; if (timer) cancel(timer); unsubscribe(); };
}
