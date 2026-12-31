import { primaryStyle, secondaryStyle } from "./button";

const reasons = [
  "Audio stays in the page. It is never uploaded.",
  "There is no speech server to run. The app serves static files, and the models come from Hugging Face or your own host.",
  "Once a model is cached it needs no network, so an app that also caches its own files works offline.",
];

const steps = [
  "Create an instance with a speech provider.",
  "The model downloads once, is checked against its SHA-256 and is cached in the browser.",
  "Audio is decoded from a file or captured from the microphone, then transcribed in a Web Worker with WebAssembly.",
  "The text comes back live, while the audio is still being processed.",
];

export function Landing() {
  return (
    <div className="flex flex-col gap-12 py-12">
      <div className="flex flex-col gap-6">
        <h1 className="max-w-2xl text-4xl font-semibold text-balance">
          Speech-to-text that runs in the browser
        </h1>
        <p className="max-w-prose text-lg text-muted">
          Browser STT turns audio files and microphone input into text on the
          user&apos;s own device. Only English transcription has been checked so
          far.
        </p>
        <div className="flex flex-wrap gap-3">
          <a href="#demo" className={primaryStyle}>
            Try the demo
          </a>
          <a
            href="https://github.com/utkarshgupta04092003/browser-stt#readme"
            className={secondaryStyle}
          >
            View documentation
          </a>
          <a
            href="https://github.com/utkarshgupta04092003/browser-stt"
            className={secondaryStyle}
          >
            View on GitHub
          </a>
        </div>
      </div>
      <div className="grid gap-8 md:grid-cols-2">
        <div className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">Why on-device</h2>
          <ul className="flex max-w-prose list-disc flex-col gap-2 pl-5">
            {reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </div>
        <div className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">How it works</h2>
          <ol className="flex max-w-prose list-decimal flex-col gap-2 pl-5">
            {steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </div>
      </div>
      <div className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">How to integrate</h2>
        <p className="max-w-prose">
          See the{" "}
          <a href="#integration" className="underline underline-offset-4">
            JavaScript, TypeScript, React and Next.js examples
          </a>
          .
        </p>
      </div>
    </div>
  );
}
