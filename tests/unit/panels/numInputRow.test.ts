import { describe, it, expect } from 'vitest';
import { readNumInput } from '../../../ts/ui/molecules/numInputRow.js';

/** The reader only needs `value` and `min`, so no DOM is required. */
const input = (value: string, min = ''): { value: string; min: string } => ({
  value,
  min,
});

describe('readNumInput', () => {
  it('returns the fallback when the input is missing', () => {
    expect(readNumInput(null, 100, true)).toBe(100);
  });

  it('returns the fallback for empty or non-numeric text', () => {
    expect(readNumInput(input(''), 100, true)).toBe(100);
    expect(readNumInput(input('abc', '0'), 0.1)).toBe(0.1);
  });

  it('parses integers and floats', () => {
    expect(readNumInput(input('250', '0'), 100, true)).toBe(250);
    expect(readNumInput(input('7.9', '0'), 100, true)).toBe(7);
    expect(readNumInput(input('0.25', '0.001'), 0.1)).toBe(0.25);
  });

  // Regression: `parsed || fallback` turned "0 AI cars" into 100.
  it('keeps a 0 where the input allows it', () => {
    expect(readNumInput(input('0', '0'), 100, true)).toBe(0);
    expect(readNumInput(input('0', '-5'), 100, true)).toBe(0);
  });

  it('falls back on a 0 the input does not allow', () => {
    expect(readNumInput(input('0', '1'), 5, true)).toBe(5);
    expect(readNumInput(input('0', '0.001'), 0.1)).toBe(0.1);
    expect(readNumInput(input('0', '200'), 1000, true)).toBe(1000);
    expect(readNumInput(input('0'), 100, true)).toBe(100);
  });
});
