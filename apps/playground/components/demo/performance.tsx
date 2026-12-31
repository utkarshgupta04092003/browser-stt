import type { TranscriptionResult } from "@browser-stt/core";
import type { ModelInfo } from "@browser-stt/tinyasr";
import { useSyncExternalStore } from "react";
import { formatMegabytes, formatSeconds } from "../../lib/format";
import { Section } from "../section";

const NOT_MEASURED = "–";

const notes = [
  "Real-time factor is processing time divided by audio length. Lower is faster.",
  "Live recordings are not measured, because processing runs alongside speech.",
  "Initialization excludes the download. For a cached model it includes reading and checking the stored files.",
];

const subscribeToNothing = () => () => {};

function useBrowserValue(read: () => string): string | null {
  return useSyncExternalStore(subscribeToNothing, read, () => null);
}

interface PerformanceProps {
  model: ModelInfo;
  cached: boolean | null;
  initializationMs: number | null;
  result: TranscriptionResult | null;
}

export function Performance({
  model,
  cached,
  initializationMs,
  result,
}: PerformanceProps) {
  const browser = useBrowserValue(() => navigator.userAgent);
  const cores = useBrowserValue(() => String(navigator.hardwareConcurrency));

  const rows = {
    "Model download size": formatMegabytes(model.downloadBytes),
    "Model cached": cached === null ? null : cached ? "Yes" : "No",
    "Initialization time":
      initializationMs === null ? null : formatSeconds(initializationMs),
    "File audio length": result && formatSeconds(result.audioDurationMs),
    "File processing time":
      result && formatSeconds(result.processingDurationMs),
    "Real-time factor":
      result &&
      (result.processingDurationMs / result.audioDurationMs).toFixed(3),
    Browser: browser,
    "Logical CPU cores": cores,
  };

  return (
    <Section id="performance" title="Performance">
      <dl className="flex flex-col">
        {Object.entries(rows).map(([term, value]) => (
          <div
            key={term}
            className="grid gap-x-6 border-b border-line py-2 sm:grid-cols-[14rem_1fr]"
          >
            <dt className="text-muted">{term}</dt>
            <dd className="min-w-0 wrap-break-word tabular-nums">
              {value ?? NOT_MEASURED}
            </dd>
          </div>
        ))}
      </dl>
      <ul className="flex max-w-prose list-disc flex-col gap-1 pl-5 text-sm text-muted">
        {notes.map((note) => (
          <li key={note}>{note}</li>
        ))}
      </ul>
    </Section>
  );
}
