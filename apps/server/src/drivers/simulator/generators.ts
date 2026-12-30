import type { VirtualSource } from '@backnet/shared';

export type Generator = (elapsedSec: number) => number | boolean;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** Builds a value generator from a `virtual` point source. `random` must return values in [0, 1). */
export function createGenerator(source: VirtualSource, random: () => number): Generator {
  switch (source.generator) {
    case 'constant':
      return () => source.value;

    case 'sine': {
      const { min, max, periodSec } = source;
      return (elapsedSec) =>
        min + ((max - min) * (Math.sin((2 * Math.PI * elapsedSec) / periodSec) + 1)) / 2;
    }

    case 'random-walk': {
      const { step, min, max } = source;
      let value = clamp(source.start, min, max);
      return () => {
        value = clamp(value + (random() * 2 - 1) * step, min, max);
        return value;
      };
    }

    case 'toggle':
      return (elapsedSec) => Math.floor(elapsedSec / source.periodSec) % 2 === 1;

    case 'writable':
      return () => source.initial;
  }
}
