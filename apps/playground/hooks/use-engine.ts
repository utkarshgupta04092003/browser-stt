import { createBrowserSTT } from "@browser-stt/core";
import type { BrowserSTT } from "@browser-stt/core";
import { deleteModel, isModelCached, tinyASR } from "@browser-stt/tinyasr";
import type { ModelInfo } from "@browser-stt/tinyasr";
import { useEffect, useState } from "react";
import { findModel } from "../lib/models";

const DEFAULT_LANGUAGE = "en";

interface Engine {
  model: ModelInfo;
  ai: BrowserSTT;
  cached: boolean | null;
  initializationMs: number | null;
}

function createEngine(model: ModelInfo): Engine {
  return {
    model,
    ai: createBrowserSTT({ speech: tinyASR({ model: model.id }) }),
    cached: null,
    initializationMs: null,
  };
}

export function useEngine() {
  const [language, setLanguage] = useState(DEFAULT_LANGUAGE);
  const [engine, setEngine] = useState(() =>
    createEngine(findModel(DEFAULT_LANGUAGE)),
  );
  const { ai, model } = engine;

  useEffect(() => {
    let latestCheck: Promise<boolean> | undefined;
    let startedAt: number | undefined;

    const update = (change: Partial<Engine>) =>
      setEngine((current) =>
        current.ai === ai ? { ...current, ...change } : current,
      );

    const checkCache = async () => {
      const check = isModelCached(model.id).catch(() => false);
      latestCheck = check;
      const cached = await check;
      if (latestCheck === check) update({ cached });
    };

    checkCache();
    const unsubscribe = ai.speech.subscribe((state) => {
      if (state === "initializing") startedAt = performance.now();
      if (state === "ready" || state === "error") checkCache();
      if (state === "ready" && startedAt !== undefined) {
        update({ initializationMs: performance.now() - startedAt });
        startedAt = undefined;
      }
    });

    return () => {
      latestCheck = undefined;
      unsubscribe();
    };
  }, [ai, model]);

  const replaceEngine = (nextModel: ModelInfo) => {
    setEngine((current) =>
      current.ai === ai ? createEngine(nextModel) : current,
    );
    void ai.dispose();
  };

  const selectLanguage = (code: string) => {
    const nextModel = findModel(code);
    setLanguage(code);
    if (nextModel.id !== model.id) replaceEngine(nextModel);
  };

  const deleteCachedModel = async () => {
    await deleteModel(model.id);
    replaceEngine(model);
  };

  return { ...engine, language, selectLanguage, deleteCachedModel };
}
