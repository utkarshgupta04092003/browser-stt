import { describe, expect, it } from "vitest";
import { createResampler } from "../src/resample";

function tone(frequency: number, sampleRate: number, length: number) {
  return Float32Array.from({ length }, (_, i) =>
    Math.sin((2 * Math.PI * frequency * i) / sampleRate),
  );
}

function resample(
  from: number,
  to: number,
  input: Float32Array,
  chunkSizes = [input.length],
) {
  const resampler = createResampler(from, to);
  const output: number[] = [];
  let offset = 0;
  for (let i = 0; offset < input.length; i++) {
    const size = chunkSizes[i % chunkSizes.length] ?? input.length;
    for (const sample of resampler.push(input.slice(offset, offset + size)))
      output.push(sample);
    offset += size;
  }
  for (const sample of resampler.flush()) output.push(sample);
  return Float32Array.from(output);
}

function middleRms(samples: Float32Array) {
  const middle = samples.subarray(samples.length / 4, (samples.length * 3) / 4);
  return Math.sqrt(
    middle.reduce((sum, sample) => sum + sample * sample, 0) / middle.length,
  );
}

describe("createResampler", () => {
  it.each([
    [48000, 16000],
    [44100, 16000],
    [8000, 16000],
  ])(
    "gives identical output of ceil(n * to / from) samples for any chunking, %i to %i",
    (from, to) => {
      const input = tone(437, from, 5003);
      const whole = resample(from, to, input);

      expect(whole).toHaveLength(Math.ceil((input.length * to) / from));
      for (const chunkSizes of [[1], [128], [0, 7, 1000, 3]]) {
        expect(resample(from, to, input, chunkSizes)).toEqual(whole);
      }
    },
  );

  it.each([48000, 44100])(
    "keeps the amplitude of a 1 kHz tone from %i Hz",
    (from) => {
      const output = resample(from, 16000, tone(1000, from, from / 4));

      expect(middleRms(output)).toBeCloseTo(Math.SQRT1_2, 2);
    },
  );

  it("suppresses a 12 kHz tone by more than 40 dB going from 48 kHz to 16 kHz", () => {
    const output = resample(48000, 16000, tone(12000, 48000, 12000));

    expect(middleRms(output)).toBeLessThan(Math.SQRT1_2 / 100);
  });
});
