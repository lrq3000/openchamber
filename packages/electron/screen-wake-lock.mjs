export function createScreenWakeLock({ blocker }) {
  const holders = new Map();
  let blockerId = null;
  let disposed = false;
  const active = () => blockerId !== null && blocker.isStarted(blockerId);
  const apply = () => {
    const hold = !disposed && holders.size > 0;
    if (hold) {
      if (!active()) blockerId = blocker.start('prevent-display-sleep');
      return;
    }
    if (blockerId !== null) {
      if (active()) blocker.stop(blockerId);
      blockerId = null;
    }
  };
  const release = (key) => {
    const cleanup = holders.get(key);
    if (!cleanup) return false;
    holders.delete(key);
    cleanup();
    apply();
    return true;
  };
  return {
    has: (key) => holders.has(key),
    acquire(key, cleanup = () => {}) {
      if (disposed) {
        cleanup();
        return false;
      }
      if (!holders.has(key)) holders.set(key, cleanup);
      apply();
      return true;
    },
    release,
    status: () => ({ active: active() }),
    dispose() {
      if (disposed) return;
      disposed = true;
      const cleanups = [...holders.values()];
      holders.clear();
      for (const cleanup of cleanups) {
        try {
          cleanup();
        } catch {
        }
      }
      apply();
    },
  };
}

export function setWebContentsScreenWakeLock(lock, contents, enabled) {
  if (!contents || contents.isDestroyed?.()) return lock.status();
  const key = contents.id;
  if (!enabled) {
    lock.release(key);
    return lock.status();
  }
  if (!lock.has(key)) {
    const release = () => { lock.release(key); };
    const releaseOnNavigation = (details, _url, isInPlace, isMainFrame) => {
      const mainFrame = details?.isMainFrame ?? isMainFrame;
      const sameDocument = details?.isSameDocument ?? isInPlace;
      if (mainFrame && !sameDocument) release();
    };
    contents.once('destroyed', release);
    contents.once('render-process-gone', release);
    contents.on('did-start-navigation', releaseOnNavigation);
    lock.acquire(key, () => {
      contents.removeListener('destroyed', release);
      contents.removeListener('render-process-gone', release);
      contents.removeListener('did-start-navigation', releaseOnNavigation);
    });
  }
  return lock.status();
}
