import { useEffect, useRef, useState } from "react";

/**
 * Counts down to `deadline` and calls `onExpire` exactly once when it passes.
 *
 * Returns the number of full seconds left, or `0` when nothing is pending.
 * The callback is stored in a ref so a re-render never restarts the timer.
 */
export function useDeadline(deadline: number | null, onExpire: () => void): number {
  const handler = useRef(onExpire);
  handler.current = onExpire;
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (deadline === null) {
      return;
    }
    setNow(Date.now());
    const timer = window.setTimeout(() => handler.current(), Math.max(0, deadline - Date.now()));
    const ticker = window.setInterval(() => setNow(Date.now()), 250);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(ticker);
    };
  }, [deadline]);

  if (deadline === null) {
    return 0;
  }
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}
