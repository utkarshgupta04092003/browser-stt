import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createBrowserSTT } from "../../core/src/index";
import { fakeProvider, installBrowserAudio } from "../../core/test/fakes";
import { VoiceInput } from "../src/index";

describe("VoiceInput on the server", () => {
  it("renders the button without loading the model or opening the microphone", () => {
    const browser = installBrowserAudio();
    const { provider } = fakeProvider();
    const ai = createBrowserSTT({ speech: provider });

    const html = renderToString(<VoiceInput ai={ai} onTranscript={() => {}} />);

    expect(html).toContain("<button");
    expect(html).toContain("Start recording");
    expect(provider.initialize).not.toHaveBeenCalled();
    expect(browser.getUserMedia).not.toHaveBeenCalled();
  });
});
