import { Download, X } from "lucide-react";
import { saveText } from "../../lib/save-text";
import { Button } from "../button";
import { CopyButton } from "../copy-button";

interface TranscriptPanelProps {
  text: string;
  partial: string;
  language: string;
  working: boolean;
  notice?: string;
  onClear: () => void;
}

export function TranscriptPanel({
  text,
  partial,
  language,
  working,
  notice = "Load the model, then record or choose an audio file. The text appears here.",
  onClear,
}: TranscriptPanelProps) {
  const disabled = !text || working;

  return (
    <section aria-label="Transcript" className="flex flex-col gap-3">
      <div className="min-h-40 rounded border border-line bg-surface p-4">
        <p
          data-testid="transcript"
          lang={language}
          dir="auto"
          className="max-w-prose wrap-break-word whitespace-pre-wrap"
        >
          <span aria-live="polite">{text}</span>
          <span className="text-muted">{partial}</span>
        </p>
        {!text && !working && <p className="text-muted">{notice}</p>}
      </div>
      <div className="flex flex-wrap gap-3">
        <CopyButton text={text} label="Copy" disabled={disabled} />
        <Button disabled={disabled} onClick={onClear}>
          <X aria-hidden size={16} />
          Clear
        </Button>
        <Button
          disabled={disabled}
          onClick={() => saveText(text, "transcript.txt")}
        >
          <Download aria-hidden size={16} />
          Download .txt
        </Button>
      </div>
    </section>
  );
}
