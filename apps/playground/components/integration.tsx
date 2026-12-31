import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { CodeBlock } from "./code-block";
import { CodeExamples } from "./code-examples";
import { Section } from "./section";

const examples = [
  {
    label: "JavaScript",
    file: "vanilla.html",
    note: "A complete page. A bundler such as Vite resolves the package imports.",
  },
  {
    label: "TypeScript",
    file: "typescript.ts",
    note: "One function for a file and one for the microphone, with error handling.",
  },
  {
    label: "React",
    file: "react.tsx",
    note: "Dictation with the useSpeechToText hook.",
  },
  {
    label: "Next.js",
    file: "nextjs.tsx",
    note: "A client component page with the ready-made VoiceInput.",
  },
];

const viteConfig = `export default {
  optimizeDeps: {
    exclude: ["@browser-stt/core", "@browser-stt/tinyasr"],
  },
};`;

const contentSecurityPolicy = `worker-src 'self'
script-src 'self' 'wasm-unsafe-eval'
connect-src 'self' https://huggingface.co https://*.hf.co`;

async function readExample({ label, file, note }: (typeof examples)[number]) {
  const path = join(process.cwd(), "examples", file);
  return { label, note, code: await readFile(path, "utf8") };
}

export async function Integration() {
  return (
    <Section id="integration" title="Integration">
      <p className="max-w-prose border-l-2 border-control pl-4">
        The packages are not on npm yet, so installing them does not work today.
      </p>
      <CodeExamples examples={await Promise.all(examples.map(readExample))} />
      <div className="flex flex-col gap-3">
        <h3 className="font-semibold">Vite</h3>
        <p className="max-w-prose text-muted">
          The Vite 7 dev server needs both packages left out of pre-bundling.
          Vite 8 needs no configuration.
        </p>
        <CodeBlock label="Vite configuration" code={viteConfig} />
      </div>
      <div className="flex flex-col gap-3">
        <h3 className="font-semibold">Content Security Policy</h3>
        <p className="max-w-prose text-muted">
          A page with a policy needs these sources. If you set the policy by
          header, send it with the worker script too.
        </p>
        <CodeBlock
          label="Content Security Policy sources"
          code={contentSecurityPolicy}
        />
      </div>
    </Section>
  );
}
