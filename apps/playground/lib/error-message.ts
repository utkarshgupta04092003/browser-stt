import type { BrowserSTTError, BrowserSTTErrorCode } from "@browser-stt/core";

const messages: Partial<Record<BrowserSTTErrorCode, string>> = {
  "microphone-denied":
    "Microphone access is blocked. Allow it in the browser's site settings, then start recording again.",
  "microphone-unavailable":
    "No working microphone was found. Connect one, or close other apps that use it, then try again.",
  "download-failed":
    "The model could not be downloaded. Check the connection and try again.",
  "insufficient-storage":
    "There is not enough browser storage for the model. Free some space and try again.",
  "unsupported-audio":
    "This file could not be decoded. Choose an audio file in a format this browser can play.",
  "integrity-failed":
    "The model file did not pass its check and was not used. Try downloading it again.",
};

export function errorMessage({ code, message }: BrowserSTTError): string {
  return messages[code] ?? message;
}
