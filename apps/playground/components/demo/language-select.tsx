import { formatMegabytes } from "../../lib/format";
import { models } from "../../lib/models";

const languageNames = new Intl.DisplayNames("en", { type: "language" });

interface LanguageSelectProps {
  language: string;
  disabled: boolean;
  onSelect: (language: string) => void;
}

export function LanguageSelect({
  language,
  disabled,
  onSelect,
}: LanguageSelectProps) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <label htmlFor="language" className="font-medium">
        Language
      </label>
      <select
        id="language"
        aria-describedby="language-note"
        value={language}
        disabled={disabled}
        onChange={({ target }) => onSelect(target.value)}
        className="min-h-10 max-w-full rounded border border-control bg-canvas px-3 disabled:border-line disabled:text-muted"
      >
        {models.map(({ id, languages, downloadBytes }) => (
          <optgroup key={id} label={`${id}, ${formatMegabytes(downloadBytes)}`}>
            {languages.map((code) => (
              <option key={code} value={code}>
                {`${languageNames.of(code)}, ${code}`}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      <p id="language-note" className="text-sm text-muted">
        Only English has been checked so far.
      </p>
    </div>
  );
}
