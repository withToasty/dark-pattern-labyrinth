import { useRef } from 'react';
import { haptic } from './haptics';

interface Props {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  def?: number;
  format?: (v: number) => string;
  onChange: (v: number) => void;
  size?: 'sm' | 'md';
  accent?: boolean;
}

/** Rotary knob: drag up/down (or left/right). Double-tap resets. */
export function Knob({ label, value, min = 0, max = 1, step = 0, def, format, onChange, size = 'md', accent }: Props) {
  const drag = useRef<{ y: number; x: number; v: number; id: number } | null>(null);
  const lastTap = useRef(0);
  const lastDetent = useRef(0);
  const norm = (value - min) / (max - min);
  const angle = -135 + norm * 270;
  const set = (v: number) => {
    let n = Math.max(min, Math.min(max, v));
    if (step) n = Math.round(n / step) * step;
    if (n !== value) {
      const det = step ? n : Math.round(((n - min) / (max - min)) * 20);
      if (det !== lastDetent.current) {
        lastDetent.current = det;
        haptic(4);
      }
      onChange(n);
    }
  };
  return (
    <div className={`knob knob-${size}${accent ? ' knob-accent' : ''}`}>
      <div
        className="knob-cap"
        role="slider"
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        onPointerDown={(e) => {
          (e.target as Element).setPointerCapture(e.pointerId);
          drag.current = { y: e.clientY, x: e.clientX, v: value, id: e.pointerId };
          const now = performance.now();
          if (now - lastTap.current < 300 && def !== undefined) onChange(def);
          lastTap.current = now;
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d || d.id !== e.pointerId) return;
          const delta = (d.y - e.clientY + (e.clientX - d.x)) / 160;
          set(d.v + delta * (max - min));
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <svg viewBox="0 0 60 60" className="knob-ring" aria-hidden>
          {Array.from({ length: 11 }, (_, i) => {
            const a = ((-135 + i * 27 - 90) * Math.PI) / 180;
            return <line key={i} x1={30 + Math.cos(a) * 26} y1={30 + Math.sin(a) * 26} x2={30 + Math.cos(a) * 29} y2={30 + Math.sin(a) * 29} />;
          })}
        </svg>
        <div className="knob-body" style={{ transform: `rotate(${angle}deg)` }}>
          <div className="knob-mark" />
        </div>
      </div>
      <div className="knob-label">{label}</div>
      <div className="knob-value">{format ? format(value) : Math.round(norm * 100)}</div>
    </div>
  );
}
