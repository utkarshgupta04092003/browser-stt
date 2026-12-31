"use client";

import { useSpeechToText } from "@browser-stt/react";
import { useRef, useState } from "react";
import { useEngine } from "../../hooks/use-engine";
import { useFileTranscription } from "../../hooks/use-file-transcription";
import { errorMessage } from "../../lib/error-message";
import { Section } from "../section";
import { AudioControls } from "./audio-controls";
import { LanguageSelect } from "./language-select";
import { ModelControls } from "./model-controls";
import { Performance } from "./performance";
import { StatusLine } from "./status-line";
import { TranscriptPanel } from "./transcript-panel";

const emptyNotices = {
  recording:
    "No speech was detected. Check that the right microphone is selected and try again.",
  file: "No speech was detected in this file.",
  cancelled: "Recording was cancelled before the microphone opened.",
};

export function Demo() {
  const engine = useEngine();
  const { ai, model, cached, language } = engine;
  const meterRef = useRef<HTMLDivElement>(null);
  const mic = useSpeechToText(ai, {
    language,
    onLevel: (level) => {
      const width = Math.min(1, Math.sqrt(level));
      meterRef.current?.style.setProperty("scale", `${width} 1`);
    },
  });
  const file = useFileTranscription(ai, language);
  const [transcriptLanguage, setTranscriptLanguage] = useState(language);

  const { status } = mic;
  const working = ["starting", "recording", "transcribing", "busy"].includes(
    status,
  );
  const error = mic.error ?? file.error;

  const [lastRun, setLastRun] = useState<keyof typeof emptyNotices | null>(
    null,
  );
  if (status === "transcribing" && lastRun !== "recording") {
    setLastRun("recording");
  }
  const notice =
    lastRun && !error && (lastRun !== "file" || file.result)
      ? emptyNotices[lastRun]
      : undefined;

  const startRecording = () => {
    setLastRun(null);
    file.reset();
    setTranscriptLanguage(language);
    mic.start();
  };

  const stopRecording = () => {
    if (status === "starting") setLastRun("cancelled");
    mic.stop();
  };

  const startFile = (audio: File) => {
    setLastRun("file");
    mic.reset();
    setTranscriptLanguage(language);
    file.start(audio);
  };

  const clear = () => {
    setLastRun(null);
    mic.reset();
    file.reset();
  };

  return (
    <>
      <Section id="demo" title="Transcription">
        <LanguageSelect
          language={language}
          disabled={working}
          onSelect={(code) => {
            setLastRun(null);
            engine.selectLanguage(code);
          }}
        />
        <StatusLine status={status} cached={cached} />
        {!working && (
          <ModelControls
            status={status}
            cached={cached}
            downloadBytes={model.downloadBytes}
            languages={model.languages}
            progress={mic.progress}
            onLoad={mic.initialize}
            onCancel={mic.stop}
            onDelete={() => {
              setLastRun(null);
              engine.deleteCachedModel();
            }}
          />
        )}
        <AudioControls
          status={status}
          fileRunning={file.running}
          meterRef={meterRef}
          onStartRecording={startRecording}
          onStopRecording={stopRecording}
          onFile={startFile}
          onCancelFile={file.cancel}
        />
        {error && (
          <p role="alert" className="max-w-prose text-danger">
            {errorMessage(error)}
          </p>
        )}
        <TranscriptPanel
          text={mic.transcript || file.text}
          partial={mic.partialTranscript}
          language={transcriptLanguage}
          working={working}
          notice={notice}
          onClear={clear}
        />
      </Section>
      <Performance
        model={model}
        cached={cached}
        initializationMs={engine.initializationMs}
        result={file.result?.model === model.id ? file.result : null}
      />
    </>
  );
}
