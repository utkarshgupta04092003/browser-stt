import type { LoadProgress } from "@browser-stt/core";
import type { SpeechToTextStatus } from "@browser-stt/react";
import { Trash2 } from "lucide-react";
import { useId } from "react";
import { formatMegabytes } from "../../lib/format";
import { languageNames } from "../../lib/models";
import { Button } from "../button";

const languageList = new Intl.ListFormat("en");

interface ModelControlsProps {
  status: SpeechToTextStatus;
  cached: boolean | null;
  downloadBytes: number;
  languages: readonly string[];
  progress: LoadProgress | null;
  onLoad: () => void;
  onCancel: () => void;
  onDelete: () => void;
}

export function ModelControls({
  status,
  cached,
  downloadBytes,
  languages,
  progress,
  onLoad,
  onCancel,
  onDelete,
}: ModelControlsProps) {
  const loading = status === "downloading" || status === "initializing";
  const loadable = status === "idle" && cached !== null;
  const deletable = cached && (status === "idle" || status === "ready");
  const loadLabel = cached ? "Load model" : "Download model";
  const sharedModel = languages.length > 1;
  const deleteNoteId = useId();
  const affectedLanguages = deletable
    ? languageList.format(
        languages.map((code) => languageNames.of(code) ?? code),
      )
    : "";

  const confirmDelete = () => {
    const message = `Delete this cached model?\n\nYou'll need to download it again to use ${affectedLanguages} offline.`;
    if (window.confirm(message)) onDelete();
  };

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
          <Button
            onClick={confirmDelete}
            describedBy={sharedModel ? deleteNoteId : undefined}
          >
            <Trash2 aria-hidden size={16} />
            {sharedModel ? "Delete shared model" : "Delete cached model"}
          </Button>
        )}
      </div>
      {deletable && sharedModel && (
        <p id={deleteNoteId} className="text-sm text-muted">
          Deleting this model removes offline access for {affectedLanguages}.
        </p>
      )}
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
