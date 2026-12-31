"use client";

import { createBrowserSTT } from "@browser-stt/core";
import { tinyASR } from "@browser-stt/tinyasr";
import { VoiceInput } from "@browser-stt/react";
import { useState } from "react";

const ai = createBrowserSTT({ speech: tinyASR({ language: "en" }) });

export default function Page() {
  const [transcript, setTranscript] = useState("");

  return (
    <main>
      <VoiceInput ai={ai} language="en" onTranscript={setTranscript} />
      <p>{transcript}</p>
    </main>
  );
}
