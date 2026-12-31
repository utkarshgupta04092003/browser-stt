"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "./button";

const COPIED_MS = 2000;

interface CopyButtonProps {
  text: string;
  label: string;
  disabled?: boolean;
}

export function CopyButton({ text, label, disabled }: CopyButtonProps) {
  const [outcome, setOutcome] = useState<"copied" | "failed" | null>(null);

  useEffect(() => {
    if (outcome !== "copied") return;
    const timer = setTimeout(() => setOutcome(null), COPIED_MS);
    return () => clearTimeout(timer);
  }, [outcome]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setOutcome("copied");
    } catch {
      setOutcome("failed");
    }
  };

  const copied = outcome === "copied";
  const Icon = copied ? Check : Copy;

  return (
    <>
      <Button onClick={copy} disabled={disabled}>
        <Icon aria-hidden size={16} />
        {copied ? "Copied" : label}
      </Button>
      {outcome === "failed" && (
        <p role="alert" className="self-center text-sm text-danger">
          Could not copy. Select the text and copy it yourself.
        </p>
      )}
    </>
  );
}
