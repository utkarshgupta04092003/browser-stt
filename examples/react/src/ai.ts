import { createBrowserSTT } from "@browser-stt/core";
import { tinyASR } from "@browser-stt/tinyasr";

export const ai = createBrowserSTT({ speech: tinyASR({ language: "en" }) });
