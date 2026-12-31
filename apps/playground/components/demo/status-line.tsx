import type { SpeechToTextStatus } from "@browser-stt/react";
import { CircleCheck } from "lucide-react";

const CHECKING = "Checking model cache";

const labels: Record<Exclude<SpeechToTextStatus, "idle">, string> = {
  downloading: "Downloading model",
  initializing: "Loading model",
  ready: "Ready",
  starting: "Waiting for the microphone. If the browser asks, allow access.",
  recording: "Recording",
  transcribing: "Transcribing",
  busy: "Transcribing",
  disposed: CHECKING,
};

function idleLabel(cached: boolean | null): string {
  if (cached === null) return CHECKING;
  return cached ? "Model cached, not loaded" : "Model not downloaded";
}

interface StatusLineProps {
  status: SpeechToTextStatus;
  cached: boolean | null;
}

export function StatusLine({ status, cached }: StatusLineProps) {
  return (
    <p
      role="status"
      data-testid="status"
      className="flex items-center gap-2 font-medium"
    >
      {status === "ready" && <CircleCheck aria-hidden size={20} />}
      {status === "idle" ? idleLabel(cached) : labels[status]}
    </p>
  );
}
