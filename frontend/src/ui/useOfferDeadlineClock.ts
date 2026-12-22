import { useCallback, useEffect, useState } from "react";

// Only the next visible offer deadline needs a timer. Wake promptly after a
// cached/back-forward or backgrounded view becomes visible again.
export function useOfferDeadlineClock(deadlines: readonly (number | undefined | null)[], inheritedNow?: number) {
  const [readTime, setReadTime] = useState(Date.now);
  const update = useCallback((timestamp = Date.now()) => {
    setReadTime((previous) => Math.max(previous, timestamp));
  }, []);
  const now = inheritedNow ?? Math.max(readTime, Date.now());
  let next = Infinity;
  if (inheritedNow === undefined) {
    for (const deadline of deadlines) {
      if (deadline !== null && deadline !== undefined && deadline > now && deadline < next) next = deadline;
    }
  }
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sync = () => {
      clearTimeout(timer);
      const timestamp = Date.now();
      update(timestamp);
      if (timestamp < next) timer = setTimeout(sync, Math.min(2_147_483_647, next - timestamp));
    };
    sync();
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("focus", sync);
    window.addEventListener("pageshow", sync);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("focus", sync);
      window.removeEventListener("pageshow", sync);
    };
  }, [next, update]);
  return { now, update };
}
