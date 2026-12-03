import { useEffect, useRef, useState } from 'react';
import type { Engine } from '../audio/engine';
import { PAD_INFO, PadSettings } from '../music/pads';
import { Knob } from './Knob';

interface Props {
  engine: Engine;
  index: number;
  pad: PadSettings;
  beatDur: number;
  gridOrigin: number; // seconds of a beat in the source
  snap: boolean;
  onChange: (p: PadSettings) => void;
  onClose: () => void;
  onMic: () => void;
  micActive: boolean;
  onLoadFile: (f: File) => void;
  onResetVoice: () => void;
  hasCustom: boolean;
}

export function PadEditor(props: Props) {
  const { engine, index, pad, beatDur, gridOrigin, snap, onChange, onClose } = props;
  const info = PAD_INFO[index];
  const isSlice = info.kind === 'slice';
  const regionEditable = info.kind !== 'tonal';
  const dur = engine.padDuration(index);
  const cv = useRef<HTMLCanvasElement>(null);
  const [win, setWin] = useState<[number, number]>([0, dur]);
  const drag = useRef<'start' | 'end' | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  // pick a view window around the region
  useEffect(() => {
    if (!isSlice) return setWin([0, dur]);
    const len = pad.end - pad.start;
    const margin = Math.max(len * 0.6, beatDur);
    if (pad.start < win[0] || pad.end > win[1] || win[1] - win[0] > Math.max(len * 6, 4 * beatDur * 4)) {
      setWin([Math.max(0, pad.start - margin), Math.min(dur, pad.end + margin)]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pad.start, pad.end, dur, isSlice]);

  useEffect(() => {
    const c = cv.current;
    const src = engine.padSource(index);
    if (!c || !src) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = c.clientWidth * dpr;
    c.height = c.clientHeight * dpr;
    const g = c.getContext('2d')!;
    const w = c.width;
    const h = c.height;
    const sr = engine.sr;
    const data = src[0];
    const [a, b] = win;
    g.fillStyle = '#c9d1a4';
    g.fillRect(0, 0, w, h);
    const x = (t: number) => ((t - a) / (b - a)) * w;
    g.fillStyle = 'rgba(40,52,24,0.18)';
    g.fillRect(x(pad.start), 0, x(pad.end) - x(pad.start), h);
    // beat grid
    if (isSlice && beatDur > 0) {
      g.fillStyle = 'rgba(29,38,20,0.25)';
      const first = gridOrigin + Math.ceil((a - gridOrigin) / beatDur) * beatDur;
      for (let t = first; t < b; t += beatDur) g.fillRect(x(t), 0, 1, h);
    }
    g.fillStyle = '#1d2614';
    for (let px = 0; px < w; px++) {
      const s0 = Math.floor((a + ((b - a) * px) / w) * sr);
      const s1 = Math.floor((a + ((b - a) * (px + 1)) / w) * sr);
      let mn = 0;
      let mx = 0;
      const stride = Math.max(1, Math.floor((s1 - s0) / 64));
      for (let i = s0; i < s1; i += stride) {
        const v = data[i] || 0;
        if (v < mn) mn = v;
        if (v > mx) mx = v;
      }
      g.fillRect(px, h / 2 - mx * h * 0.45, 1, Math.max(1, (mx - mn) * h * 0.45));
    }
    g.fillStyle = '#e8641e';
    g.fillRect(x(pad.start) - dpr, 0, 2 * dpr, h);
    g.fillRect(x(pad.end) - dpr, 0, 2 * dpr, h);
    g.fillRect(x(pad.start), 0, 10 * dpr, 10 * dpr);
    g.fillRect(x(pad.end) - 10 * dpr, h - 10 * dpr, 10 * dpr, 10 * dpr);
  }, [engine, index, pad, win, beatDur, gridOrigin, isSlice]);

  const toTime = (clientX: number) => {
    const r = cv.current!.getBoundingClientRect();
    return win[0] + ((clientX - r.left) / r.width) * (win[1] - win[0]);
  };
  const snapT = (t: number) => {
    if (!snap || !isSlice) return t;
    const g = beatDur / 4;
    return gridOrigin + Math.round((t - gridOrigin) / g) * g;
  };
  const move = (dir: number) => {
    const len = pad.end - pad.start;
    let s = pad.start + dir * beatDur;
    s = Math.max(0, Math.min(dur - len, s));
    onChange({ ...pad, start: s, end: s + len });
  };
  const setLen = (beats: number) => {
    onChange({ ...pad, end: Math.min(dur, pad.start + beats * beatDur) });
  };

  return (
    <div className="sheet-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet">
        <div className="sheet-head">
          <span className="sheet-title">
            PAD {String(index + 1).padStart(2, '0')} · {info.label}
          </span>
          <button className="key key-dark key-sm" onClick={onClose}>
            CLOSE
          </button>
        </div>
        {regionEditable ? (
          <>
            <canvas
              ref={cv}
              className="wave"
              onPointerDown={(e) => {
                (e.target as Element).setPointerCapture(e.pointerId);
                const t = toTime(e.clientX);
                drag.current = Math.abs(t - pad.start) < Math.abs(t - pad.end) ? 'start' : 'end';
              }}
              onPointerMove={(e) => {
                if (!drag.current) return;
                const t = snapT(toTime(e.clientX));
                const minLen = 0.03;
                if (drag.current === 'start') onChange({ ...pad, start: Math.max(0, Math.min(pad.end - minLen, t)) });
                else onChange({ ...pad, end: Math.min(dur, Math.max(pad.start + minLen, t)) });
              }}
              onPointerUp={() => {
                drag.current = null;
                engine.audition(index);
              }}
            />
            <div className="wave-info">
              <span>START {pad.start.toFixed(2)}s</span>
              <span>LEN {(pad.end - pad.start).toFixed(2)}s</span>
              <span>{snap && isSlice ? 'SNAP 1/16' : 'FREE'}</span>
            </div>
          </>
        ) : (
          <div className="wave-info">このパッドは曲のキーに合わせて自動で音程が決まります</div>
        )}
        <div className="sheet-row">
          <button className="key key-orange" onClick={() => engine.audition(index)}>
            ▶ PLAY
          </button>
          {isSlice && (
            <>
              <button className="key key-grey" onClick={() => move(-1)}>
                ◀ 1拍
              </button>
              <button className="key key-grey" onClick={() => move(1)}>
                1拍 ▶
              </button>
            </>
          )}
        </div>
        {isSlice && (
          <div className="sheet-row">
            {[
              ['½拍', 0.5],
              ['1拍', 1],
              ['2拍', 2],
              ['1小節', 4],
              ['2小節', 8],
            ].map(([l, b]) => (
              <button key={l} className="key key-beige key-sm" onClick={() => setLen(b as number)}>
                {l}
              </button>
            ))}
          </div>
        )}
        <div className="sheet-row">
          {isSlice && (
            <button className={`key key-sm ${pad.loop ? 'key-orange lit' : 'key-grey'}`} onClick={() => onChange({ ...pad, loop: !pad.loop })}>
              {pad.loop ? 'LOOP' : 'ONE-SHOT'}
            </button>
          )}
          {regionEditable && (
            <button className={`key key-sm ${pad.reverse ? 'key-orange lit' : 'key-grey'}`} onClick={() => onChange({ ...pad, reverse: !pad.reverse })}>
              REVERSE
            </button>
          )}
        </div>
        <div className="sheet-row knobs">
          <Knob label="PITCH" value={pad.semis} min={-12} max={12} step={1} def={0} format={(v) => (v > 0 ? `+${v}` : `${v}`)} onChange={(v) => onChange({ ...pad, semis: v })} />
          <Knob label="VOLUME" value={pad.gain} min={0} max={2} def={1} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => onChange({ ...pad, gain: v })} />
        </div>
        {index === 15 && (
          <div className="sheet-row">
            <button className={`key key-sm ${props.micActive ? 'key-orange lit' : 'key-grey'}`} onClick={props.onMic} disabled={!engine.hasWorklet}>
              {props.micActive ? '■ STOP MIC' : '● MIC 録音'}
            </button>
            <button className="key key-grey key-sm" onClick={() => fileInput.current?.click()}>
              音を読込
            </button>
            {props.hasCustom && (
              <button className="key key-dark key-sm" onClick={props.onResetVoice}>
                元に戻す
              </button>
            )}
            <input
              ref={fileInput}
              type="file"
              accept="audio/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) props.onLoadFile(f);
                e.target.value = '';
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
