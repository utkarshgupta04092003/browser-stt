export type BrowserSTTErrorCode =
  | "unsupported-browser"
  | "microphone-denied"
  | "microphone-unavailable"
  | "download-failed"
  | "integrity-failed"
  | "insufficient-storage"
  | "wasm-init-failed"
  | "unsupported-audio"
  | "inference-failed"
  | "invalid-state"
  | "cancelled"
  | "invalid-argument";

const unrecoverableCodes: BrowserSTTErrorCode[] = [
  "unsupported-browser",
  "unsupported-audio",
  "invalid-argument",
];

export class BrowserSTTError extends Error {
  override readonly name = "BrowserSTTError";
  readonly recoverable: boolean;

  constructor(
    readonly code: BrowserSTTErrorCode,
    message: string,
    options?: { cause?: unknown; recoverable?: boolean },
  ) {
    super(message, options);
    this.recoverable =
      options?.recoverable ?? !unrecoverableCodes.includes(code);
  }
}

export function cancelledError(signal: AbortSignal): BrowserSTTError {
  return new BrowserSTTError("cancelled", "The operation was cancelled.", {
    cause: signal.reason,
  });
}

export function toBrowserSTTError(
  error: unknown,
  fallbackCode: BrowserSTTErrorCode,
  signal?: AbortSignal,
): BrowserSTTError {
  if (signal?.aborted) return cancelledError(signal);
  if (error instanceof BrowserSTTError) return error;
  const message = error instanceof Error ? error.message : String(error);
  return new BrowserSTTError(fallbackCode, message, { cause: error });
}

export function raceAbort<T>(
  promise: Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  if (!signal) return promise;
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(cancelledError(signal));
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
    promise
      .finally(() => signal.removeEventListener("abort", onAbort))
      .then(resolve, reject);
  });
}
