import type { Stage } from '../../render/drawn/Stage';

/** What the pointer tells a tool of a drawn map, and what a tool answers (see tools.ts). */

export interface At {
  /** The map's metres. */
  x: number;
  y: number;
  /** The screen's css pixels. */
  sx: number;
  sy: number;
  shift: boolean;
  alt: boolean;
  /** Ctrl or Cmd. */
  ctrl: boolean;
}

export interface Tool {
  down?(a: At, st: Stage): void;
  /** Under a finger: whether a drag from this press works the tool (absent: it does); false: it moves the map, and only a tap there is the tool's (see tools/fingers.ts). */
  holds?(a: At, st: Stage): boolean;
  /** The pointer moves while it is down. */
  drag?(a: At, st: Stage): void;
  up?(a: At, st: Stage): void;
  /** It moves with nothing held, and goes off the map. */
  hover?(a: At, st: Stage): void;
  leave?(): void;
  twice?(a: At, st: Stage): void;
  /** The wheel with Shift held: true when the tool took it. */
  wheel?(delta: number): boolean;
  /** Enter. */
  finish?(): void;
  /** Esc: true when the tool had something of its own to let go of. */
  escape?(): boolean;
}

/** A press that moves less than this is a click, css pixels. */
export const CLICK_PX = 5;
