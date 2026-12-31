import type { LoadProgress } from "@browser-stt/core";
import type { SpeechToTextStatus } from "@browser-stt/react";
import { Trash2 } from "lucide-react";
import { formatMegabytes } from "../../lib/format";
import { Button } from "../button";

interface ModelControlsProps {
  status: SpeechToTextStatus;
  cached: boolean | null;
  downloadBytes: number;
  progress: LoadProgress | null;
  onLoad: () => void;
  onCancel: () => void;
  onDelete: () => void;
}

export function ModelControls({
  status,
  cached,
  downloadBytes,
  progress,
  onLoad,
  onCancel,
  onDelete,
}: ModelControlsProps) {
  const loading = status === "downloading" || status === "initializing";
  const loadable = status === "idle" && cached !== null;
  const deletable = cached && (status === "idle" || status === "ready");
  const loadLabel = cached ? "Load model" : "Download model";

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        {(loading || loadable) && (
          <Button primary={loadable} onClick={loading ? onCancel : onLoad}>
            {loading ? "Cancel" : loadLabel}
          </Button>
        )}
        {loadable && !cached && (
          <span className="text-sm text-muted">
            {formatMegabytes(downloadBytes)}
          </span>
        )}
        {deletable && (
          <Button onClick={onDelete}>
            <Trash2 aria-hidden size={16} />
            Delete cached model
          </Button>
        )}
      </div>
      {progress?.phase === "downloading" && (
        <DownloadProgress
          loadedBytes={progress.loadedBytes}
          totalBytes={progress.totalBytes ?? downloadBytes}
        />
      )}
    </div>
  );
}

interface DownloadProgressProps {
  loadedBytes: number;
  totalBytes: number;
}

function DownloadProgress({ loadedBytes, totalBytes }: DownloadProgressProps) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <progress
        aria-label="Model download"
        value={loadedBytes}
        max={totalBytes}
        className="h-3 w-full max-w-sm appearance-none overflow-hidden rounded border border-control bg-surface [&::-moz-progress-bar]:bg-ink [&::-webkit-progress-bar]:bg-surface [&::-webkit-progress-value]:bg-ink"
      />
      <span className="text-sm text-muted tabular-nums">
        {formatMegabytes(loadedBytes)} of {formatMegabytes(totalBytes)}
      </span>
    </div>
  );
}
