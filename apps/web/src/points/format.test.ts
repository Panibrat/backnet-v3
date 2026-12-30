import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import i18n from '../i18n';
import { point, value } from '../test/utils';
import { formatUnit, formatValue } from './format';

const t = i18n.t.bind(i18n) as TFunction;

describe('formatValue', () => {
  it('uses the configured precision', () => {
    expect(
      formatValue(point({ id: 'a', name: 'A', precision: 1, value: value('a', 22.649) }), t),
    ).toBe('22.6');
    expect(
      formatValue(point({ id: 'a', name: 'A', precision: 0, value: value('a', 22.6) }), t),
    ).toBe('23');
  });

  it('shows the number as is without a precision', () => {
    expect(formatValue(point({ id: 'a', name: 'A', value: value('a', 21) }), t)).toBe('21');
  });

  it('shows booleans as words', () => {
    expect(formatValue(point({ id: 'a', name: 'A', value: value('a', true) }), t)).toBe(
      'Увімкнено',
    );
    expect(formatValue(point({ id: 'a', name: 'A', value: value('a', false) }), t)).toBe(
      'Вимкнено',
    );
  });

  it('shows text as is', () => {
    expect(formatValue(point({ id: 'a', name: 'A', value: value('a', 'auto') }), t)).toBe('auto');
  });

  it('shows a dash when there is no value yet', () => {
    expect(formatValue(point({ id: 'a', name: 'A' }), t)).toBe('—');
  });
});

describe('formatUnit', () => {
  it('returns the unit or an empty string', () => {
    expect(formatUnit(point({ id: 'a', name: 'A', unit: '°C' }))).toBe('°C');
    expect(formatUnit(point({ id: 'a', name: 'A' }))).toBe('');
  });
});
