import type { BrowserSTT } from "@browser-stt/core";
import { useEffect, useRef } from "react";
import { useSpeechToText } from "./use-speech-to-text";
import type { SpeechToTextStatus } from "./use-speech-to-text";

export interface VoiceInputProps {
  ai: BrowserSTT;
  language?: string;
  onTranscript: (transcript: string) => void;
  className?: string;
}

interface StatusDisplay {
  label: string;
  message: string;
  action?: "start" | "stop";
}

const displays: Record<SpeechToTextStatus, StatusDisplay> = {
  idle: { label: "Start recording", message: "", action: "start" },
  ready: { label: "Start recording", message: "", action: "start" },
  downloading: {
    label: "Cancel",
    message: "Downloading speech model",
    action: "stop",
  },
  initializing: {
    label: "Cancel",
    message: "Preparing speech model",
    action: "stop",
  },
  starting: {
    label: "Cancel",
    message: "Waiting for the microphone",
    action: "stop",
  },
  recording: { label: "Stop recording", message: "Recording", action: "stop" },
  transcribing: { label: "Stop recording", message: "Transcribing" },
  busy: { label: "Start recording", message: "Speech engine is in use" },
  disposed: { label: "Start recording", message: "" },
};

export function VoiceInput({
  ai,
  language,
  onTranscript,
  className,
}: VoiceInputProps) {
  const speech = useSpeechToText(ai, { language });
  const { transcript, progress, error } = speech;
  const { label, message, action } = displays[speech.status];
  const onTranscriptRef = useRef(onTranscript);
  const reportedTranscriptRef = useRef(transcript);

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
  });

  useEffect(() => {
    if (transcript === reportedTranscriptRef.current) return;
    reportedTranscriptRef.current = transcript;
    onTranscriptRef.current(transcript);
  }, [transcript]);

  return (
    <div className={className}>
      <button
        type="button"
        aria-disabled={!action}
        onClick={(event) => {
          if (action && event.detail <= 1) speech[action]();
        }}
      >
        {label}
      </button>
      <p role="status">{message}</p>
      {progress?.phase === "downloading" && (
        <progress
          aria-label="Speech model download"
          value={progress.totalBytes ? progress.loadedBytes : undefined}
          max={progress.totalBytes}
        />
      )}
      {error && <p role="alert">{error.message}</p>}
    </div>
  );
}
