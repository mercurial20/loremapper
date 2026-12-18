/**
 * A key as the shortcuts know it, told by its place on the board, so the same keys answer
 * whatever letters the board types (a Russian layout too): a letter's key is that letter, a
 * digit's that digit, the brackets and the backslash themselves; anything else as it is typed.
 */
export function keyOf(e: KeyboardEvent): string {
  const c = e.code;
  if (/^Key[A-Z]$/.test(c)) return e.shiftKey && !e.ctrlKey && !e.metaKey ? c[3] : c[3].toLowerCase();
  if (/^Digit[0-9]$/.test(c)) return e.shiftKey ? e.key : c[5];
  if (c === 'BracketLeft') return e.shiftKey ? '{' : '[';
  if (c === 'BracketRight') return e.shiftKey ? '}' : ']';
  if (c === 'Backslash') return '\\';
  if (c === 'Slash' && e.shiftKey) return '?';
  return e.key;
}
