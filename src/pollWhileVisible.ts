/**
 * setInterval that skips its turn while the tab is hidden, so an unused tab stops
 * costing database reads. A skipped turn is caught up as soon as the tab is shown.
 * Returns a cleanup function.
 */
export function pollWhileVisible(fn: () => unknown, ms: number): () => void {
  let missed = false;
  const id = setInterval(() => {
    if (document.hidden) missed = true;
    else fn();
  }, ms);
  const onShow = () => {
    if (document.hidden || !missed) return;
    missed = false;
    fn();
  };
  document.addEventListener("visibilitychange", onShow);
  return () => {
    clearInterval(id);
    document.removeEventListener("visibilitychange", onShow);
  };
}
