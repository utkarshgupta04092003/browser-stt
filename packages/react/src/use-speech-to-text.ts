import { joinWords } from "@browser-stt/core";
import type {
  LiveEvent,
  LoadProgress,
  BrowserSTT,
  BrowserSTTError,
  Recording,
  SpeechState,
  Word,
} from "@browser-stt/core";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

export type SpeechToTextStatus =
  | "idle"
  | "downloading"
  | "initializing"
  | "ready"
  | "starting"
  | "recording"
  | "transcribing"
  | "busy"
  | "disposed";

export interface SpeechToTextOptions {
  language?: string;
  onLevel?: (level: number) => void;
}

export interface SpeechToText {
  transcript: string;
  partialTranscript: string;
  status: SpeechToTextStatus;
  progress: LoadProgress | null;
  error: BrowserSTTError | null;
  start: () => void;
  stop: () => void;
  reset: () => void;
  initialize: () => void;
}

interface View {
  transcript: string;
  partialTranscript: string;
  progress: LoadProgress | null;
  error: BrowserSTTError | null;
  active: boolean;
  live: boolean;
}

interface Session {
  controller: AbortController;
  preload: boolean;
  recording?: Recording;
}

const inactive = {
  partialTranscript: "",
  progress: null,
  active: false,
  live: false,
};

const initialView: View = { ...inactive, transcript: "", error: null };

function appendWords(text: string, words: Word[]): string {
  return joinWords(text ? [{ text }, ...words] : words);
}

function applyEvent(view: View, event: LiveEvent): Partial<View> {
  switch (event.type) {
    case "commit":
      return {
        transcript: appendWords(view.transcript, event.words),
        partialTranscript: "",
      };
    case "partial":
      return {
        partialTranscript: appendWords(view.transcript, event.words).slice(
          view.transcript.length,
        ),
      };
    default:
      return {};
  }
}

function toStatus(
  state: SpeechState,
  { active, live }: View,
): SpeechToTextStatus {
  if (state === "disposed" || state === "ready") return state;
  if (!active) {
    return state === "recording" || state === "transcribing" ? "busy" : "idle";
  }
  if (state === "recording" && !live) return "starting";
  return state === "error" ? "idle" : state;
}

export function useSpeechToText(
  ai: BrowserSTT,
  options: SpeechToTextOptions = {},
): SpeechToText {
  const state = useSyncExternalStore<SpeechState>(
    ai.speech.subscribe,
    () => ai.speech.state,
    () => "idle",
  );
  const [view, setView] = useState(initialView);
  const sessionRef = useRef<Session | null>(null);
  const runRef = useRef<Promise<void>>(undefined);
  const optionsRef = useRef(options);

  useEffect(() => {
    optionsRef.current = options;
  });

  const cancel = useCallback(() => {
    const session = sessionRef.current;
    if (!session) return;
    sessionRef.current = null;
    session.controller.abort();
    setView((current) => ({ ...current, ...inactive }));
  }, []);

  useEffect(() => cancel, [ai, cancel]);

  const begin = useCallback(
    (preload: boolean) => {
      const previous = sessionRef.current;
      if (previous && (preload || !previous.preload)) return;

      const controller = new AbortController();
      const { signal } = controller;
      const session: Session = { controller, preload };
      const previousRun = runRef.current;
      const update = (change: (current: View) => Partial<View>) => {
        if (sessionRef.current !== session) return;
        setView((current) => ({ ...current, ...change(current) }));
      };

      const run = async (): Promise<Partial<View>> => {
        await ai.speech.initialize({
          signal,
          onProgress: (progress) => update(() => ({ progress })),
        });
        await previousRun;
        if (preload) return {};
        const recording = await ai.speech.record({
          language: optionsRef.current.language,
          signal,
          onEvent: (event) => update((current) => applyEvent(current, event)),
          onLevel: (level) => optionsRef.current.onLevel?.(level),
        });
        session.recording = recording;
        update(() => ({ live: true }));
        const { text } = await recording.result;
        return { transcript: text };
      };

      const finish = (outcome: Partial<View>) => {
        update(() => ({ ...inactive, ...outcome }));
        if (sessionRef.current === session) sessionRef.current = null;
      };

      sessionRef.current = session;
      setView(({ transcript }) => ({
        ...initialView,
        transcript: preload ? transcript : "",
        active: true,
      }));
      runRef.current = run().then(finish, (error: BrowserSTTError) =>
        finish(error.code === "cancelled" ? {} : { error }),
      );
      previous?.controller.abort();
    },
    [ai],
  );

  const start = useCallback(() => begin(false), [begin]);
  const initialize = useCallback(() => begin(true), [begin]);

  const stop = useCallback(() => {
    const recording = sessionRef.current?.recording;
    if (recording) recording.stop().catch(() => {});
    else cancel();
  }, [cancel]);

  const reset = useCallback(() => {
    cancel();
    setView(initialView);
  }, [cancel]);

  const { transcript, partialTranscript, progress, error } = view;
  return {
    transcript,
    partialTranscript,
    status: toStatus(state, view),
    progress,
    error,
    start,
    stop,
    reset,
    initialize,
  };
}
