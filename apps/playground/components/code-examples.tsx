"use client";

import { useState } from "react";
import { Button } from "./button";
import { CodeBlock } from "./code-block";
import { CopyButton } from "./copy-button";

export interface CodeExample {
  label: string;
  note: string;
  code: string;
}

export function CodeExamples({ examples }: { examples: CodeExample[] }) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const { label, note, code } = examples[selectedIndex]!;

  return (
    <div className="flex flex-col gap-4">
      <div role="group" aria-label="Example" className="flex flex-wrap gap-2">
        {examples.map((example, index) => (
          <Button
            key={example.label}
            pressed={index === selectedIndex}
            onClick={() => setSelectedIndex(index)}
          >
            {example.label}
          </Button>
        ))}
      </div>
      <p className="max-w-prose text-muted">{note}</p>
      <CodeBlock label={`${label} example`} code={code} />
      <div className="flex flex-wrap gap-3">
        <CopyButton key={label} text={code} label="Copy code" />
      </div>
    </div>
  );
}
