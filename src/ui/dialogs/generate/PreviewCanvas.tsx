import { LoaderCircle } from 'lucide-react';
import { useEffect, useRef } from 'react';

/** A small picture of a world, with a spinner over it while a newer one is drawn. */
export function PreviewCanvas({ image, busy, aspect }: { image: ImageData | null; busy: boolean; aspect?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !image) return;
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext('2d')!.putImageData(image, 0, 0);
  }, [image]);
  return (
    <div className="gen-preview" style={aspect ? { aspectRatio: aspect } : undefined}>
      <canvas ref={ref} />
      {busy && (
        <span className="gen-preview-busy">
          <LoaderCircle className="spin" size={18} />
        </span>
      )}
    </div>
  );
}
