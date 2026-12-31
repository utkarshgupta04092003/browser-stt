import { Section } from "./section";

const facts = [
  "Audio is processed in this page and never uploaded.",
  "Models are downloaded from Hugging Face. It sees that request, including the IP address and browser, like any web host.",
  "Models stay in this browser's storage until you delete them or the browser evicts them. Deleting a model keeps the 1.9 MB voice activity detection file that all models share.",
  "This page has no analytics.",
];

export function Privacy() {
  return (
    <Section id="privacy" title="Privacy">
      <ul className="flex max-w-prose list-disc flex-col gap-2 pl-5">
        {facts.map((fact) => (
          <li key={fact}>{fact}</li>
        ))}
      </ul>
    </Section>
  );
}
