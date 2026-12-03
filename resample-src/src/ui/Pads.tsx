import { useRef } from 'react';
import { PAD_INFO } from '../music/pads';
import { haptic } from './haptics';

interface Props {
  padRefs: React.MutableRefObject<(HTMLButtonElement | null)[]>;
  looping: boolean[];
  empty: boolean[];
  selected: number;
  onHit: (i: number) => void;
  onLong: (i: number) => void;
}

export function Pads({ padRefs, looping, empty, selected, onHit, onLong }: Props) {
  const timers = useRef<Map<number, { t: number; x: number; y: number }>>(new Map());
  return (
    <div className="pads">
      {PAD_INFO.map((p, i) => (
        <button
          key={i}
          ref={(el) => (padRefs.current[i] = el)}
          className={`pad pad-${p.color}${looping[i] ? ' looping' : ''}${empty[i] ? ' empty' : ''}${selected === i ? ' selected' : ''}`}
          onPointerDown={(e) => {
            e.preventDefault();
            (e.currentTarget as Element).releasePointerCapture?.(e.pointerId);
            onHit(i);
            haptic(10);
            const t = window.setTimeout(() => {
              timers.current.delete(e.pointerId);
              haptic(25);
              onLong(i);
            }, 480);
            timers.current.set(e.pointerId, { t, x: e.clientX, y: e.clientY });
          }}
          onPointerMove={(e) => {
            const d = timers.current.get(e.pointerId);
            if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 14) {
              clearTimeout(d.t);
              timers.current.delete(e.pointerId);
            }
          }}
          onPointerUp={(e) => {
            const d = timers.current.get(e.pointerId);
            if (d) clearTimeout(d.t);
            timers.current.delete(e.pointerId);
          }}
          onPointerCancel={(e) => {
            const d = timers.current.get(e.pointerId);
            if (d) clearTimeout(d.t);
            timers.current.delete(e.pointerId);
          }}
          onContextMenu={(e) => e.preventDefault()}
        >
          <span className="pad-num">{String(i + 1).padStart(2, '0')}</span>
          <span className="pad-label">{p.label}</span>
          <span className="pad-led" />
        </button>
      ))}
    </div>
  );
}
