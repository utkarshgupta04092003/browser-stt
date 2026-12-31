import { BrowserSTTError } from "@browser-stt/core";
import type { Handlers, Reply } from "./worker";

const SILENCE_CHECK_MS = 10_000;
const MAX_SILENT_CHECKS = 12;

type Method = keyof Handlers;
type Argument<Handler> = Handler extends (args: infer Args) => unknown
  ? Args
  : never;

interface PendingCall {
  resolve: (result: unknown) => void;
  reject: (error: BrowserSTTError) => void;
}

export interface Engine {
  readonly failure: BrowserSTTError | undefined;
  call<M extends Method>(
    method: M,
    args?: Argument<Handlers[M]>,
    transfer?: Transferable[],
  ): Promise<Awaited<ReturnType<Handlers[M]>>>;
  terminate(reason: BrowserSTTError): void;
}

export function startEngine(): Engine {
  const worker = new Worker(new URL("./worker.js", import.meta.url), {
    type: "module",
  });
  const pending: PendingCall[] = [];
  let loaded = false;
  let failure: BrowserSTTError | undefined;
  let watchdog: ReturnType<typeof setInterval> | undefined;

  const watch = () => {
    clearInterval(watchdog);
    if (pending.length === 0) return;
    let silentChecks = 0;
    watchdog = setInterval(() => {
      silentChecks += 1;
      if (silentChecks === MAX_SILENT_CHECKS) {
        crash("The engine worker stopped responding.");
      }
    }, SILENCE_CHECK_MS);
  };

  const terminate = (reason: BrowserSTTError) => {
    if (failure) return;
    failure = reason;
    worker.terminate();
    for (const { reject } of pending.splice(0)) reject(reason);
    watch();
  };

  const crash = (message: string) =>
    terminate(
      loaded
        ? new BrowserSTTError("inference-failed", message, {
            recoverable: false,
          })
        : new BrowserSTTError("wasm-init-failed", message),
    );

  worker.onmessage = ({ data }: MessageEvent<Reply>) => {
    if ("crashed" in data) {
      crash(data.crashed);
      return;
    }
    const call = pending.shift();
    watch();
    if ("rejected" in data) {
      call?.reject(
        new BrowserSTTError(
          loaded ? "inference-failed" : "integrity-failed",
          data.rejected,
        ),
      );
      return;
    }
    loaded = true;
    call?.resolve(data.result);
  };
  worker.onerror = ({ message }) =>
    crash(message || "The engine worker failed.");
  worker.onmessageerror = () =>
    crash("A reply of the engine worker could not be read.");

  return {
    get failure() {
      return failure;
    },
    call: (method, args, transfer = []) =>
      new Promise((resolve, reject) => {
        if (failure) throw failure;
        worker.postMessage({ method, args }, transfer);
        pending.push({ resolve: resolve as PendingCall["resolve"], reject });
        if (pending.length === 1) watch();
      }),
    terminate,
  };
}
