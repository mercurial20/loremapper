import { useDoc } from '../../store/docStore';
import { useEditor } from '../../store/editorStore';
import { editor } from '../Editor';
import { downloadBlob, encodePng, safeFileName } from '../png';
import { t } from '../../i18n';

/** Export elevation as a greyscale PNG (16-bit by default). */
export async function exportHeightmap(bits: 8 | 16, width?: number) {
  const m = editor.model!;
  const meta = useDoc.getState().meta!;
  const p = m.planet;
  const lo = p.minElevation;
  const hi = p.seaLevel + p.maxElevation;
  const outW = Math.min(width ?? m.W, m.W);
  const outH = Math.round((outW * m.H) / m.W);
  const max = bits === 16 ? 65535 : 255;
  const bpp = bits / 8;
  const row = new Uint8Array(outW * bpp);
  const sx = m.W / outW;
  const sy = m.H / outH;
  useEditor.getState().set({ busy: t('Encoding heightmap…') });
  try {
    const blob = await encodePng({
      width: outW,
      height: outH,
      colorType: 0,
      bitDepth: bits,
      text: {
        Title: `${meta.name} heightmap`,
        Description: `Elevation ${lo} m (black) to ${hi} m (white); sea level ${p.seaLevel} m; ${
          m.geo.flat ? `flat map ${Math.round(m.W * m.geo.cellKm)} × ${Math.round(m.H * m.geo.cellKm)} km, uniform scale` : `planet radius ${p.radiusKm} km; equirectangular`
        }`,
      },
      row: (y) => {
        const wy = (y + 0.5) * sy;
        for (let x = 0; x < outW; x++) {
          const h = m.height.sample((x + 0.5) * sx, wy);
          const v = Math.round(((h - lo) / (hi - lo)) * max);
          const c = v < 0 ? 0 : v > max ? max : v;
          if (bits === 16) {
            row[x * 2] = c >> 8;
            row[x * 2 + 1] = c & 255;
          } else row[x] = c;
        }
        return row;
      },
    });
    downloadBlob(blob, `${safeFileName(meta.name)}-heightmap-${bits}bit_${lo}m_to_${hi}m.png`);
  } finally {
    useEditor.getState().set({ busy: null });
  }
}
