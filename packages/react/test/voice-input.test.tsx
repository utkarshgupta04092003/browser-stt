// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  at,
  deferred,
  installBrowserAudio,
  readyAI,
} from "../../core/test/fakes";
import { VoiceInput } from "../src/index";

let browser: ReturnType<typeof installBrowserAudio>;

beforeEach(() => {
  browser = installBrowserAudio();
});

afterEach(cleanup);

const button = (name: string) => screen.getByRole("button", { name });
const statusText = () => screen.getByRole("status").textContent;

describe("VoiceInput", () => {
  it("records from its button and reports the transcript", async () => {
    const { ai, sessions } = await readyAI();
    const onTranscript = vi.fn();
    render(<VoiceInput ai={ai} onTranscript={onTranscript} />);
    expect(statusText()).toBe("");

    fireEvent.click(button("Start recording"));
    await vi.waitFor(() => expect(button("Stop recording")).toBeDefined());
    expect(statusText()).toBe("Recording");
    const session = at(sessions, 0);
    session.options.onEvent({
      type: "commit",
      words: [{ text: "hello", start: 0, end: 1 }],
    });
    await vi.waitFor(() =>
      expect(onTranscript).toHaveBeenLastCalledWith("hello"),
    );

    const port = browser.port();
    port.onPost = () => queueMicrotask(() => port.emit("flushed"));
    session.finished.resolve({ text: "Hello." });
    fireEvent.click(button("Stop recording"));

    await vi.waitFor(() =>
      expect(onTranscript).toHaveBeenLastCalledWith("Hello."),
    );
    await vi.waitFor(() => expect(button("Start recording")).toBeDefined());
    expect(statusText()).toBe("");
  });

  it("reports each change of the transcript, also to empty, but not on mount", async () => {
    const { ai, sessions } = await readyAI();
    const onTranscript = vi.fn();
    render(
      <StrictMode>
        <VoiceInput ai={ai} onTranscript={onTranscript} />
      </StrictMode>,
    );
    expect(onTranscript).not.toHaveBeenCalled();

    const startRecording = async () => {
      fireEvent.click(button("Start recording"));
      await vi.waitFor(() => expect(button("Stop recording")).toBeDefined());
    };
    const stopRecording = async (text: string) => {
      const port = browser.port();
      port.onPost = () => queueMicrotask(() => port.emit("flushed"));
      at(sessions, sessions.length - 1).finished.resolve({ text });
      fireEvent.click(button("Stop recording"));
      await vi.waitFor(() => expect(button("Start recording")).toBeDefined());
    };

    await startRecording();
    at(sessions, 0).options.onEvent({
      type: "commit",
      words: [{ text: "hello", start: 0, end: 1 }],
    });
    await vi.waitFor(() =>
      expect(onTranscript).toHaveBeenLastCalledWith("hello"),
    );
    await stopRecording("hello");
    await startRecording();
    await stopRecording("");

    expect(onTranscript).toHaveBeenLastCalledWith("");
    expect(
      onTranscript.mock.calls.filter(([text]) => text === ""),
    ).toHaveLength(1);
  });

  it("ignores the second click of a double click", async () => {
    const { ai } = await readyAI();
    const permission = deferred<typeof browser.stream>();
    browser.getUserMedia.mockReturnValueOnce(permission.promise);
    render(<VoiceInput ai={ai} onTranscript={() => {}} />);

    fireEvent.click(button("Start recording"), { detail: 1 });
    await vi.waitFor(() => expect(browser.getUserMedia).toHaveBeenCalled());
    await vi.waitFor(() =>
      expect(statusText()).toBe("Waiting for the microphone"),
    );
    fireEvent.click(button("Cancel"), { detail: 2 });
    permission.resolve(browser.stream);

    await vi.waitFor(() => expect(button("Stop recording")).toBeDefined());
  });

  it("shows an alert when the microphone is denied", async () => {
    const { ai } = await readyAI();
    browser.getUserMedia.mockRejectedValueOnce(
      new DOMException("Permission denied", "NotAllowedError"),
    );
    render(<VoiceInput ai={ai} onTranscript={() => {}} />);

    fireEvent.click(button("Start recording"));

    await vi.waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        "Permission denied",
      ),
    );
  });
});
