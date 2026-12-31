import type { ReactNode } from "react";

interface SectionProps {
  id: string;
  title: string;
  children: ReactNode;
}

export function Section({ id, title, children }: SectionProps) {
  const titleId = `${id}-title`;
  return (
    <section
      id={id}
      aria-labelledby={titleId}
      className="flex flex-col gap-6 border-t border-line py-12"
    >
      <h2 id={titleId} className="text-2xl font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}
