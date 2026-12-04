import { editor } from '../editor/Editor';
import type { Vec2 } from '../model/types';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import type { ToolId } from '../store/tools';
import { riverDistance } from '../terrain/riverField';
import type { HitContext } from './hitTest';

/*
 * The pointer's tools.
 *
 * Input on the map goes to ToolController, which only routes it: to the viewer's gestures, the
 * projected view, the placing of the tracing picture, panning, or the tool in hand. Each tool is a
 * module of its own, made with the session it shares with the others; a press it answers may begin
 * a Gesture, which is then fed the pointer's moves and its release.
 *
 *   session.ts        what the tools share (this file), and what a gesture is
 *   ToolController.ts the router: events in, the right tool's function out
 *   keyboard.ts       the keys
 *   pointerLook.ts    how the pointer looks: its cursor, the brush's ring, a symbol about to be placed
 *   brushTool.ts      strokes of the brushes: relief, biomes, fog, painted water, the eraser
 *   lakeTool.ts       lakes: filled by a click, painted, drained
 *   selectTool.ts     picking, moving, turning and sizing things, their points and names
 *   drawTool.ts       lines drawn by clicks or freehand: rivers, roads, borders, realms, crests
 *   sourceTool.ts     sources of water
 *   objectTool.ts     symbols placed and stamped
 *   labelTool.ts, peakTool.ts, measureTool.ts, areaTool.ts
 *   referenceTool.ts  placing the tracing picture
 *   pan.ts, projectedView.ts, viewerInput.ts   moving about the map
 *   hitTest.ts, reach.ts   what is under the pointer, and how near counts
 *
 * A new tool: a module with what it does on a press, a line in ToolController's PRESS, and, if it
 * watches the free pointer, one in HOVER.
 */

/** A press being held: what a tool began when the pointer went down, fed its moves and its release. */
export interface Gesture {
  /** Which it is (the pointer's look depends on it). */
  kind: string;
  move?(e: PointerEvent, x: number, y: number): void;
  end?(e: PointerEvent): void;
  /** Called every frame while held; true: another frame is to be drawn. */
  frame?(): boolean;
}

/** What the tools share of the input: the canvas, where the pointer is, the keys held, the press being held. */
export class Session {
  canvas: HTMLCanvasElement | null = null;
  drag: Gesture | null = null;
  pointer: { sx: number; sy: number; x: number; y: number; inside: boolean } = { sx: 0, sy: 0, x: 0, y: 0, inside: false };
  spaceDown = false;
  shift = false;
  alt = false;
  /** The cursor over a handle of the selected symbol (select tool), if any. */
  handleCursor: string | null = null;

  get tool(): ToolId {
    return this.spaceDown ? 'pan' : useEditor.getState().tool;
  }

  world(e: { clientX: number; clientY: number }): Vec2 {
    const r = this.canvas!.getBoundingClientRect();
    if (editor.projView) {
      // off the projected map there is no world point; callers in projected mode check for that
      return (editor.projView.screenToWorld(e.clientX - r.left, e.clientY - r.top) ?? null) as unknown as Vec2;
    }
    return editor.renderer!.camera.screenToWorld(e.clientX - r.left, e.clientY - r.top);
  }

  hitCtx(): HitContext {
    const doc = useDoc.getState().doc;
    const sl = doc.systemLayers;
    return {
      geo: editor.model!.geo,
      zoom: editor.zoom,
      doc,
      peaks: useEditor.getState().peaks,
      // (a label hidden as too small to read is not under the pointer)
      labelBounds: (id) => (editor.layers!.labels.shown(id) || useEditor.getState().selection.some((r) => r.id === id) ? editor.layers!.labels.bounds(id) : null),
      peakMin: doc.view.peakMinElevation,
      riverBank: editor.rivers ? (x, y) => riverDistance(editor.rivers!.grid, x, y) : undefined,
      layersVisible: {
        objects: sl.objects.visible,
        territories: sl.territories.visible,
        labels: sl.labels.visible,
        peaks: sl.peaks.visible && doc.view.showPeaks,
      },
    };
  }

  overlay() {
    return editor.layers!.overlay;
  }
}
