import { createBrowserSTT, joinWords } from "@browser-stt/core";
import type {
  LoadProgress,
  Recording,
  SpeechState,
  TranscriptionResult,
  Word,
} from "@browser-stt/core";
import { tinyASR } from "@browser-stt/tinyasr";

const fileInput = document.querySelector<HTMLInputElement>("#file")!;
const recordButton = document.querySelector<HTMLButtonElement>("#record")!;
const statusLine = document.querySelector("#status")!;
const transcript = document.querySelector("#transcript")!;

const ai = createBrowserSTT({ speech: tinyASR({ language: "en" }) });
let recording: Recording | undefined;

function showState(state: SpeechState) {
  statusLine.textContent = state;
  if (state === "transcribing") recordButton.disabled = true;
}

function showProgress(progress: LoadProgress) {
  if (progress.phase !== "downloading" || !progress.totalBytes) return;
  const ratio = progress.loadedBytes / progress.totalBytes;
  statusLine.textContent = `downloading ${Math.floor(ratio * 100)}%`;
}

async function run(job: () => Promise<TranscriptionResult>) {
  fileInput.disabled = true;
  recordButton.disabled = true;
  transcript.textContent = "";
  try {
    await ai.speech.initialize({ onProgress: showProgress });
    const { text } = await job();
    transcript.textContent = text;
  } catch (error) {
    statusLine.textContent = (error as Error).message;
  } finally {
    fileInput.disabled = false;
    recordButton.disabled = false;
  }
}

async function record() {
  const committed: Word[] = [];
  recording = await ai.speech.record({
    onEvent: (event) => {
      if (event.type !== "commit" && event.type !== "partial") return;
      transcript.textContent = joinWords([...committed, ...event.words]);
      if (event.type === "commit") committed.push(...event.words);
    },
  });
  recordButton.textContent = "Stop";
  recordButton.disabled = false;
  try {
    return await recording.result;
  } finally {
    recording = undefined;
    recordButton.textContent = "Record";
  }
}

fileInput.addEventListener("change", () => {
  const file = fileInput.files?.[0];
  fileInput.value = "";
  if (file) run(() => ai.speech.transcribe(file));
});

recordButton.addEventListener("click", () => {
  if (recording) recording.stop();
  else run(record);
});

ai.speech.subscribe(showState);
showState(ai.speech.state);
