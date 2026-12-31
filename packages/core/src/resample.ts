const ZERO_CROSSINGS = 8;

export interface Resampler {
  push(input: Float32Array): Float32Array;
  flush(): Float32Array;
}

function greatestCommonDivisor(a: number, b: number): number {
  return b === 0 ? a : greatestCommonDivisor(b, a % b);
}

function windowedSinc(x: number): number {
  if (x === 0) return 1;
  if (Math.abs(x) >= ZERO_CROSSINGS) return 0;
  const sinc = Math.sin(Math.PI * x) / (Math.PI * x);
  return sinc * (0.5 + 0.5 * Math.cos((Math.PI * x) / ZERO_CROSSINGS));
}

function createCoefficients(
  phases: number,
  reach: number,
  cutoff: number,
): Float64Array {
  const taps = 2 * reach;
  const coefficients = new Float64Array(phases * taps);
  for (let phase = 0; phase < phases; phase++) {
    const row = coefficients.subarray(phase * taps, (phase + 1) * taps);
    for (let tap = 0; tap < taps; tap++) {
      row[tap] = windowedSinc((tap - reach + 1 - phase / phases) * cutoff);
    }
    const gain = row.reduce((sum, coefficient) => sum + coefficient, 0);
    for (let tap = 0; tap < taps; tap++) row[tap]! /= gain;
  }
  return coefficients;
}

export function createResampler(from: number, to: number): Resampler {
  const sourceRate = Math.round(from);
  const targetRate = Math.round(to);
  if (sourceRate === targetRate) {
    return { push: (input) => input, flush: () => new Float32Array(0) };
  }

  const divisor = greatestCommonDivisor(sourceRate, targetRate);
  const phases = targetRate / divisor;
  const step = sourceRate / divisor;
  const cutoff = Math.min(1, phases / step);
  const reach = Math.ceil(ZERO_CROSSINGS / cutoff);
  const taps = 2 * reach;
  const coefficients = createCoefficients(phases, reach, cutoff);

  let tail = new Float32Array(reach - 1);
  let tailStart = 1 - reach;
  let received = 0;
  let produced = 0;

  const push = (input: Float32Array): Float32Array => {
    const buffer = new Float32Array(tail.length + input.length);
    buffer.set(tail);
    buffer.set(input, tail.length);
    received += input.length;

    const available = Math.max(
      produced,
      Math.ceil(((received - reach) * phases) / step),
    );
    const output = new Float32Array(available - produced);
    for (let index = 0; index < output.length; index++) {
      const position = (produced + index) * step;
      const phase = position % phases;
      const firstInput = (position - phase) / phases - reach + 1 - tailStart;
      let sum = 0;
      for (let tap = 0; tap < taps; tap++) {
        sum += coefficients[phase * taps + tap]! * buffer[firstInput + tap]!;
      }
      output[index] = sum;
    }

    produced = available;
    const nextStart = Math.floor((produced * step) / phases) - reach + 1;
    tail = buffer.slice(nextStart - tailStart);
    tailStart = nextStart;
    return output;
  };

  return { push, flush: () => push(new Float32Array(reach)) };
}
