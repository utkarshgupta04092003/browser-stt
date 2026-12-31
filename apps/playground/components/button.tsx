import type { ReactNode } from "react";

const baseStyle =
  "inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded border px-4 text-sm font-medium";

export const primaryStyle = `${baseStyle} border-ink bg-ink text-canvas`;

export const secondaryStyle = `${baseStyle} border-control aria-disabled:cursor-not-allowed aria-disabled:border-line aria-disabled:text-muted aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-canvas has-disabled:cursor-not-allowed has-disabled:border-line has-disabled:text-muted`;

interface ButtonProps {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
  primary?: boolean;
  describedBy?: string;
}

export function Button({
  children,
  onClick,
  disabled = false,
  pressed,
  primary = false,
  describedBy,
}: ButtonProps) {
  return (
    <button
      type="button"
      aria-disabled={disabled}
      aria-describedby={describedBy}
      aria-pressed={pressed}
      onClick={({ detail }) => {
        if (!disabled && detail <= 1) onClick();
      }}
      className={primary ? primaryStyle : secondaryStyle}
    >
      {children}
    </button>
  );
}
