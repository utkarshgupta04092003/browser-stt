import type { SpeechToTextStatus } from "@browser-stt/react";
import { Mic, Square, Upload, X } from "lucide-react";
import type { RefObject } from "react";
import { Button, secondaryStyle } from "../button";
import { RecordingMeter } from "./recording-meter";

interface AudioControlsProps {
  status: SpeechToTextStatus;
  fileRunning: boolean;
  meterRef: RefObject<HTMLDivElement | null>;
  onStartRecording: () => void;
  onStopRecording: () => void;
  onFile: (file: File) => void;
  onCancelFile: () => void;
}

export function AudioControls({
  status,
  fileRunning,
  meterRef,
  onStartRecording,
  onStopRecording,
  onFile,
  onCancelFile,
}: AudioControlsProps) {
  const ready = status === "ready";
  const starting = status === "starting";
  const capturing = starting || status === "recording";
  const RecordIcon = starting ? X : capturing ? Square : Mic;
  const recordLabel = starting
    ? "Cancel"
    : capturing
      ? "Stop recording"
      : "Start recording";

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        disabled={!ready && !capturing}
        onClick={capturing ? onStopRecording : onStartRecording}
      >
        <RecordIcon aria-hidden size={16} />
        {recordLabel}
      </Button>
      {status === "recording" && <RecordingMeter meterRef={meterRef} />}
      <label className={`relative ${secondaryStyle}`}>
        <input
          type="file"
          accept="audio/*"
          disabled={!ready}
          onChange={({ target }) => {
            const file = target.files?.[0];
            target.value = "";
            if (file) onFile(file);
          }}
          className="sr-only"
        />
        <Upload aria-hidden size={16} />
        Choose audio file
      </label>
      {fileRunning && (
        <Button onClick={onCancelFile}>Cancel transcription</Button>
      )}
    </div>
  );
}
