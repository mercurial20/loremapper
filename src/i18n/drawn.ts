import { useTranslation } from 'react-i18next';
import { getLocale } from './index';
import { RU } from './drawn.ru';

/*
 * The texts of the drawn maps. They are kept apart from the app's dictionaries while this part
 * of it is a prototype: a key is its English text, `say()` gives it in the interface's language.
 */

/** Marks a text that is translated where it is shown. */
export const W_ = (text: string): string => text;

export function say(text: string, params?: Record<string, string | number>): string {
  let out = getLocale() === 'ru' ? (RU[text] ?? text) : text;
  for (const k in params) out = out.replaceAll(`{${k}}`, String(params[k]));
  return out;
}

/** The same in a component, which is drawn again when the language changes. */
export function useSay(): typeof say {
  useTranslation();
  return say;
}
