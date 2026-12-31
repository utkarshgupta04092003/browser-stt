const credits = [
  {
    role: "Engine",
    name: "TinyASR",
    licence: "Apache-2.0",
    href: "https://github.com/dkaraush/tinyasr",
  },
  {
    role: "Models",
    name: "TinyASR models",
    licence: "Apache-2.0",
    href: "https://huggingface.co/TelegramMessenger/TinyASR",
  },
  {
    role: "Voice activity detection",
    name: "Silero VAD",
    licence: "MIT",
    href: "https://github.com/snakers4/silero-vad",
  },
  {
    role: "Models trained primarily on",
    name: "YODAS v3",
    licence: "CC BY 3.0",
    href: "https://huggingface.co/datasets/espnet/yodas3",
  },
];

export function SiteFooter() {
  return (
    <footer className="border-t border-line py-8 text-sm text-muted">
      <ul>
        {credits.map(({ role, name, licence, href }) => (
          <li key={name} className="flex min-h-10 flex-wrap items-center gap-1">
            {role}:
            <a
              href={href}
              className="inline-flex min-h-10 items-center underline underline-offset-4"
            >
              {name}
            </a>
            ({licence})
          </li>
        ))}
      </ul>
    </footer>
  );
}
