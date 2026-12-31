import { useSpeechToText, VoiceInput } from "@browser-stt/react";
import { useState } from "react";
import { ai } from "./ai";

function Dictation() {
  const { transcript, partialTranscript, status, error, start, stop } =
    useSpeechToText(ai);
  const canStart = ["idle", "ready"].includes(status);
  const canStop = [
    "downloading",
    "initializing",
    "starting",
    "recording",
  ].includes(status);

  return (
    <>
      <button type="button" disabled={!canStart} onClick={start}>
        Start
      </button>
      <button type="button" disabled={!canStop} onClick={stop}>
        Stop
      </button>
      <p id="dictation-status">{status}</p>
      <p id="dictation-transcript">
        {transcript}
        <em>{partialTranscript}</em>
      </p>
      {error && <p role="alert">{error.message}</p>}
    </>
  );
}

export function App() {
  const [voiceTranscript, setVoiceTranscript] = useState("");

  return (
    <main>
      <section>
        <h2>VoiceInput</h2>
        <VoiceInput ai={ai} onTranscript={setVoiceTranscript} />
        <p id="voice-input-transcript">{voiceTranscript}</p>
      </section>
      <section>
        <h2>useSpeechToText</h2>
        <Dictation />
      </section>
    </main>
  );
}
