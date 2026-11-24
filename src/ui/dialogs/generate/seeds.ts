import { seedFromString } from '../../../core/math';

const WORDS = ['amber', 'basalt', 'cinder', 'drake', 'ember', 'fjord', 'gale', 'hollow', 'ivory', 'jade', 'kestrel', 'lumen', 'mire', 'north', 'onyx', 'pale', 'quartz', 'rune', 'sable', 'thorn'];

/** A seed a map maker can read and pass on: two words and a number. */
export function randomSeed(): string {
  const word = () => WORDS[Math.floor(Math.random() * WORDS.length)];
  return `${word()}-${word()}-${Math.floor(Math.random() * 1000)}`;
}

/** The number a seed stands for: itself if it is one, else a number made of its letters. */
export const seedNumber = (seed: string): number => (/^\d+$/.test(seed.trim()) ? Number(seed.trim()) >>> 0 : seedFromString(seed));
