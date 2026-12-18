import { describe, expect, it } from 'vitest';
import { keyOf } from './keyOf';

const press = (code: string, key: string, more: Partial<KeyboardEvent> = {}) => ({ code, key, shiftKey: false, ctrlKey: false, metaKey: false, ...more }) as KeyboardEvent;

describe('keys told by their place on the board', () => {
  it('a letter is its key whatever the layout types', () => {
    expect(keyOf(press('KeyR', 'к'))).toBe('r');
    expect(keyOf(press('KeyZ', 'я', { ctrlKey: true, shiftKey: true }))).toBe('z');
  });
  it('the brackets and the backslash too', () => {
    expect(keyOf(press('BracketLeft', 'х'))).toBe('[');
    expect(keyOf(press('BracketRight', 'Ъ', { shiftKey: true }))).toBe('}');
    expect(keyOf(press('Backslash', 'ё'))).toBe('\\');
  });
  it('what has no place of its own is as typed', () => {
    expect(keyOf(press('Escape', 'Escape'))).toBe('Escape');
    expect(keyOf(press('Digit3', '3'))).toBe('3');
  });
});
