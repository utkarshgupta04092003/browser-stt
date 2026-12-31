import type { RefObject } from "react";
import { useEffect, useState } from "react";
import { formatClock } from "../../lib/format";

const TICK_MS = 250;

interface RecordingMeterProps {
  meterRef: RefObject<HTMLDivElement | null>;
}

export function RecordingMeter({ meterRef }: RecordingMeterProps) {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    const startedAt = performance.now();
    const timer = setInterval(
      () => setSeconds(Math.floor((performance.now() - startedAt) / 1000)),
      TICK_MS,
    );
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="flex items-center gap-3">
      <span className="tabular-nums">{formatClock(seconds)}</span>
      <div
        aria-hidden
        className="h-3 w-32 overflow-hidden rounded border border-control"
      >
        <div ref={meterRef} className="h-full origin-left scale-x-0 bg-ink" />
      </div>
    </div>
  );
}
