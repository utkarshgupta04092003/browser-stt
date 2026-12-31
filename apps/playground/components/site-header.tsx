const anchors = ["Demo", "Performance", "Privacy", "Integration"];

export function SiteHeader() {
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-6 py-4">
      <span className="font-semibold">Browser STT</span>
      <nav
        aria-label="Page sections"
        className="flex flex-wrap gap-x-4 text-sm"
      >
        {anchors.map((name) => (
          <a
            key={name}
            href={`#${name.toLowerCase()}`}
            className="inline-flex min-h-10 items-center text-muted underline-offset-4 hover:underline"
          >
            {name}
          </a>
        ))}
      </nav>
    </header>
  );
}
