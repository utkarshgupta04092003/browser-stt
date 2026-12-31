import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { chromium } from "../../apps/playground/playwright";
import { AUDIO_FILE, MICROPHONE_FILE } from "./paths";

const SAMPLE_RATE = 16000;

async function decode(flac: string) {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage();
    return await page.evaluate(
      async ([base64, sampleRate]) => {
        const bytes = Uint8Array.from(atob(base64), (char) =>
          char.charCodeAt(0),
        );
        const decoder = new OfflineAudioContext(1, 1, sampleRate);
        const decoded = await decoder.decodeAudioData(bytes.buffer);
        return Array.from(decoded.getChannelData(0), (sample) =>
          Math.round(Math.max(-1, Math.min(1, sample)) * 32767),
        );
      },
      [flac, SAMPLE_RATE] as const,
    );
  } finally {
    await browser.close();
  }
}

function wav(samples: number[]) {
  const data = Buffer.from(Int16Array.from(samples).buffer);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

export default async function globalSetup() {
  const samples = await decode(await readFile(AUDIO_FILE, "base64"));
  const leadingSilence = new Array<number>(SAMPLE_RATE).fill(0);
  await mkdir(dirname(MICROPHONE_FILE), { recursive: true });
  await writeFile(MICROPHONE_FILE, wav(leadingSilence.concat(samples)));
}
