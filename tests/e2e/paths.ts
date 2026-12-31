import { resolve } from "node:path";

export const BASE_URL = "http://localhost:4173";
export const APP_DIR = resolve(import.meta.dirname, "../../apps/playground");
export const AUDIO_FILE = resolve(import.meta.dirname, "../fixtures/jfk.flac");
export const MICROPHONE_FILE = resolve(APP_DIR, ".next/microphone.wav");
