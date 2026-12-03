import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Engine } from './audio/engine';
import { Analysis, analyze } from './audio/analysis';
import { Channels, NOTE_NAMES } from './audio/dsp';
import { demoSong } from './audio/synth';
import { Arrangement, cloneArr, magic, moodOf, slicePads, sliceRoots } from './music/arrangement';
import { FEEL_LABELS, FLAT_FX, Feel, Fx, MOODS, MoodId, NEUTRAL_FEEL, lpfHz, moodSettings } from './music/presets';
import { BASS, clonePattern, emptyPattern, generatePattern } from './music/patterns';
import { GROUPS, PAD_INFO, PadSettings, defaultPad } from './music/pads';
import { ProjectRecord, deleteProject, listProjects, loadProject, saveProject } from './store/project';
import { Knob } from './ui/Knob';
import { Lcd } from './ui/Lcd';
import { Pads } from './ui/Pads';
import { PadEditor } from './ui/PadEditor';
import { haptic } from './ui/haptics';

type Mode = 'easy' | 'pro';
type Tab = 'vibe' | 'feel' | 'fx' | 'seq' | 'mix';

const MAX_SECONDS = 360;
const DEFAULT_GAINS = [0.8, 0.9, 0.7, 0.5, 0.6];

function initialArr(): Arrangement {
  const mood = MOODS[0];
  const { fx, groove } = moodSettings(mood, NEUTRAL_FEEL, 90, 1);
  return {
    pads: PAD_INFO.map((_, i) => defaultPad(i)),
    fx,
    groove,
    pattern: generatePattern(groove),
    mood: mood.id,
    feel: { ...NEUTRAL_FEEL },
  };
}

const nextFrame = () => new Promise((r) => setTimeout(r, 30));

interface EasyFx {
  label: string;
  isOn: (f: Fx) => boolean;
  on: Partial<Fx>;
  off: Partial<Fx>;
}

const EASY_FX: EasyFx[] = [
  { label: 'SLOW', isOn: (f) => f.speed <= 0.9, on: { speed: 0.8, keepPitch: false }, off: { speed: 1 } },
  { label: 'PITCH↓', isOn: (f) => f.pitch < 0, on: { pitch: -3 }, off: { pitch: 0 } },
  { label: 'LO-FI', isOn: (f) => f.lofi > 0.3, on: { lofi: 0.7 }, off: { lofi: 0 } },
  { label: 'VINYL', isOn: (f) => f.vinyl > 0.3, on: { vinyl: 0.8 }, off: { vinyl: 0 } },
  { label: 'REVERB', isOn: (f) => f.reverb > 0.3, on: { reverb: 0.65 }, off: { reverb: 0.05 } },
  { label: 'DELAY', isOn: (f) => f.delay > 0.25, on: { delay: 0.5 }, off: { delay: 0 } },
  { label: 'FILTER', isOn: (f) => f.lpf < 0.75, on: { lpf: 0.55 }, off: { lpf: 1 } },
  { label: 'REVERSE', isOn: (f) => f.reverse, on: { reverse: true }, off: { reverse: false } },
  { label: 'DISTORT', isOn: (f) => f.drive > 0.3, on: { drive: 0.6 }, off: { drive: 0 } },
  { label: 'CRUSH', isOn: (f) => f.crush > 0.3, on: { crush: 0.6 }, off: { crush: 0 } },
  { label: 'BASS+', isOn: (f) => f.heavy > 0.6, on: { heavy: 0.85 }, off: { heavy: 0.2 } },
];

export default function App() {
  const [engine, setEngine] = useState<Engine | null>(null);
  const [bootError, setBootError] = useState('');
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [songName, setSongName] = useState('');
  const [arr, setArrState] = useState<Arrangement>(initialArr);
  const history = useRef<Arrangement[]>([]);
  const [favorites, setFavorites] = useState<Arrangement[]>([]);
  const [mode, setMode] = useState<Mode>('easy');
  const [tab, setTab] = useState<Tab>('vibe');
  const [beatOn, setBeatOn] = useState(false);
  const [assist, setAssist] = useState(true);
  const [quantize, setQuantize] = useState(1);
  const [looping, setLooping] = useState<boolean[]>(new Array(16).fill(false));
  const [rec, setRec] = useState(false);
  const [take, setTake] = useState<{ url: string; blob: Blob; seconds: number } | null>(null);
  const [takePlaying, setTakePlaying] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [selected, setSelected] = useState(8);
  const [tick, setTick] = useState(-1);
  const [flash, setFlashText] = useState('');
  const [busy, setBusy] = useState('');
  const [gains, setGains] = useState<number[]>(DEFAULT_GAINS);
  const [master, setMaster] = useState(0.9);
  const [menu, setMenu] = useState(false);
  const [projects, setProjects] = useState<{ id: string; name: string; updated: number }[]>([]);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [hasVoice, setHasVoice] = useState(false);
  const [micActive, setMicActive] = useState(false);
  const [stutterOn, setStutterOn] = useState(false);
  const [magicCount, setMagicCount] = useState(0);
  const sourceFile = useRef<{ buf: ArrayBuffer; type: string } | null>(null);
  const isDemo = useRef(false);
  const padRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const flashTimer = useRef(0);
  const micStop = useRef<(() => Promise<Channels | null>) | null>(null);
  const audioEl = useRef<HTMLAudioElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const say = useCallback((t: string, ms = 1800) => {
    setFlashText(t);
    clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlashText(''), ms);
  }, []);

  const setArr = useCallback((next: Arrangement, push = false) => {
    setArrState((cur) => {
      if (push) {
        history.current.push(cloneArr(cur));
        if (history.current.length > 40) history.current.shift();
      }
      return next;
    });
  }, []);

  // ---- boot ----
  const powerOn = async () => {
    try {
      const e = await Engine.create();
      e.onHit = (i, T) => {
        const d = Math.max(0, (T - e.ctx.currentTime) * 1000);
        window.setTimeout(() => {
          const el = padRefs.current[i];
          if (!el) return;
          el.classList.remove('hit');
          void el.offsetWidth;
          el.classList.add('hit');
        }, d);
      };
      e.onTick = (t, T) => {
        const d = Math.max(0, (T - e.ctx.currentTime) * 1000);
        window.setTimeout(() => setTick(t), d);
      };
      e.onLoopChange = () => setLooping(PAD_INFO.map((_, i) => e.isLooping(i)));
      setEngine(e);
      haptic(30);
    } catch (err) {
      setBootError(String(err));
    }
  };

  // ---- push arrangement to the engine ----
  useEffect(() => {
    if (!engine) return;
    engine.setPads(arr.pads);
    engine.setFx(arr.fx, arr.groove);
    engine.pattern = arr.pattern;
  }, [engine, arr]);

  const regionKey = arr.pads
    .slice(0, 8)
    .map((p) => `${p.start.toFixed(3)}-${p.end.toFixed(3)}`)
    .join(',');
  useEffect(() => {
    if (!engine || !engine.songMono || !analysis) return;
    engine.setSliceRoots(sliceRoots(arr.pads, engine.songMono, engine.sr));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, analysis, regionKey]);

  useEffect(() => {
    if (!engine) return;
    engine.assist = assist && quantize > 0;
    engine.quantize = Math.max(1, quantize);
  }, [engine, assist, quantize]);

  useEffect(() => {
    engine?.setMaster(master);
  }, [engine, master]);

  useEffect(() => {
    if (engine) gains.forEach((g, i) => engine.setGroupGain(i, g));
  }, [engine, gains]);

  // ---- loading audio ----
  const loadChannels = async (ch: Channels, name: string, restore?: ProjectRecord) => {
    if (!engine) return;
    setBusy('解析中…');
    await nextFrame();
    let a = analyze(ch, engine.sr);
    if (restore) {
      a = withBpm(a, restore.bpm);
      a = { ...a, key: { ...a.key, root: restore.key.root, minor: restore.key.minor, name: keyName(restore.key.root, restore.key.minor) } };
    }
    engine.setSong(ch, a.bpm, a.key.root, a.key.minor);
    setBeatOn(false);
    engine.beatOn = false;
    engine.stop();
    setAnalysis(a);
    setSongName(name);
    if (restore) {
      history.current = [];
      setArr(restore.arr);
      setFavorites(restore.favorites || []);
      setGains(restore.groupGains || DEFAULT_GAINS);
      if (restore.voice) {
        engine.setCustom(15, restore.voice.data);
        setHasVoice(true);
      } else {
        engine.setCustom(15, null);
        setHasVoice(false);
      }
    } else {
      const mono = engine.songMono!;
      setArrState((cur) => {
        history.current.push(cloneArr(cur));
        const pads = slicePads(cur.pads, a, mono, engine.sr);
        const { fx, groove } = moodSettings(moodOf(cur.mood), cur.feel, a.bpm, Date.now() % 100000);
        return { ...cur, pads, fx: { ...fx, stutterRate: cur.fx.stutterRate }, groove, pattern: generatePattern(groove) };
      });
      setFavorites([]);
      setProjectId(null);
    }
    setBusy('');
    say(`BPM ${Math.round(a.bpm)} / KEY ${a.key.name} 検出`, 2600);
  };

  const loadFile = async (f: File) => {
    if (!engine) return;
    setMenu(false);
    setBusy('読み込み中…');
    try {
      const buf = await f.arrayBuffer();
      const audio = await engine.ctx.decodeAudioData(buf.slice(0));
      const n = Math.min(audio.length, Math.floor(audio.sampleRate * MAX_SECONDS));
      const ch: Channels = [];
      for (let c = 0; c < Math.min(2, audio.numberOfChannels); c++) ch.push(audio.getChannelData(c).slice(0, n));
      sourceFile.current = { buf, type: f.type };
      isDemo.current = false;
      await loadChannels(ch, f.name.replace(/\.[^.]+$/, ''));
      if (audio.length > n) say('6分を超える部分は読み込んでいません', 3000);
    } catch (err) {
      console.error(err);
      setBusy('');
      say('この形式は読み込めませんでした', 3000);
    }
  };

  const loadDemo = async () => {
    if (!engine) return;
    setMenu(false);
    setBusy('デモ生成中…');
    await nextFrame();
    sourceFile.current = null;
    isDemo.current = true;
    await loadChannels(demoSong(engine.sr), 'DEMO (ORIGINAL)');
  };

  // ---- performance ----
  const hitPad = (i: number) => {
    if (!engine) return;
    if (i < 8 && !engine.song) {
      say('まず曲を読み込もう');
      return;
    }
    engine.trigger(i);
    setSelected(i);
  };

  const toggleBeat = () => {
    if (!engine) return;
    const on = !beatOn;
    engine.setBeat(on);
    setBeatOn(on);
  };

  const stopAll = () => {
    if (!engine) return;
    engine.beatOn = false;
    engine.stop();
    setBeatOn(false);
    setTick(-1);
  };

  const toggleRec = async () => {
    if (!engine) return;
    if (!engine.canRecord) {
      say('この端末では録音できません');
      return;
    }
    if (!rec) {
      engine.startRecording();
      setRec(true);
      say('録音中… パッドを叩こう');
      return;
    }
    setRec(false);
    const res = await engine.stopRecording();
    if (!res) {
      say('録音が短すぎました');
      return;
    }
    if (take) URL.revokeObjectURL(take.url);
    setTake({ url: URL.createObjectURL(res.wav), blob: res.wav, seconds: res.seconds });
    say(`録音完了 ${res.seconds.toFixed(1)}秒`);
  };

  const exportTake = async () => {
    if (!take) return;
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const name = `resample-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.wav`;
    const file = new File([take.blob], name, { type: 'audio/wav' });
    const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
    if (nav.canShare && nav.canShare({ files: [file] })) {
      try {
        await nav.share({ files: [file], title: name });
        return;
      } catch (e) {
        if ((e as Error).name === 'AbortError') return;
      }
    }
    const a = document.createElement('a');
    a.href = take.url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
  };

  // ---- vibe ----
  const chooseMood = (id: MoodId) => {
    if (!analysis && !engine) return;
    const bpm = analysis?.bpm ?? 90;
    const { fx, groove } = moodSettings(moodOf(id), arr.feel, bpm, arr.groove.seed);
    setArr({ ...arr, mood: id, fx: { ...fx, stutterRate: arr.fx.stutterRate }, groove, pattern: generatePattern(groove) }, true);
    say(`${moodOf(id).name} / ${Math.round(bpm * fx.speed)} BPM`);
    haptic(15);
  };

  const setFeel = (k: keyof Feel, v: number) => {
    const feel = { ...arr.feel, [k]: v };
    const { fx, groove } = moodSettings(moodOf(arr.mood), feel, analysis?.bpm ?? 90, arr.groove.seed);
    const regen = Math.abs(groove.density - arr.groove.density) > 0.02 || groove.halfTime !== arr.groove.halfTime;
    setArr({ ...arr, feel, fx: { ...fx, reverse: arr.fx.reverse, stutterRate: arr.fx.stutterRate }, groove, pattern: regen ? generatePattern(groove) : arr.pattern });
  };

  const setFx = (patch: Partial<Fx>) => setArr({ ...arr, fx: { ...arr.fx, ...patch } });

  const doMagic = () => {
    if (!engine || !analysis || !engine.songMono) {
      say('まず曲を読み込もう');
      return;
    }
    const seed = (Date.now() ^ (magicCount * 7919)) >>> 0;
    const { arr: next, note } = magic(arr, analysis, engine.songMono, engine.sr, seed);
    setArr(next, true);
    setMagicCount((c) => c + 1);
    say(note, 2600);
    haptic(30);
    if (!beatOn) {
      engine.setBeat(true);
      setBeatOn(true);
    }
  };

  const undo = () => {
    const prev = history.current.pop();
    if (!prev) {
      say('これ以上戻れません');
      return;
    }
    setArrState(prev);
    say('ひとつ前に戻しました');
  };

  const saveFavorite = () => {
    setFavorites((f) => [...f, cloneArr(arr)].slice(-8));
    say('★ アレンジを保存');
  };

  const recallFavorite = (i: number) => {
    setArr(cloneArr(favorites[i]), true);
    say(`★${i + 1} を呼び出し`);
  };

  // ---- pads editing ----
  const updatePad = (i: number, p: PadSettings) => {
    const pads = arr.pads.slice();
    pads[i] = p;
    setArr({ ...arr, pads });
  };

  const toggleMic = async () => {
    if (!engine) return;
    if (micStop.current) {
      const stop = micStop.current;
      micStop.current = null;
      setMicActive(false);
      const ch = await stop();
      if (ch) applyVoice(ch);
      else say('音が入っていませんでした');
      return;
    }
    try {
      const stop = await engine.recordMic(4);
      micStop.current = stop;
      setMicActive(true);
      say('マイク録音中(最大4秒)');
      window.setTimeout(async () => {
        if (micStop.current === stop) {
          micStop.current = null;
          setMicActive(false);
          const ch = await stop();
          if (ch) applyVoice(ch);
        }
      }, 4100);
    } catch {
      say('マイクが使えません');
    }
  };

  const applyVoice = (ch: Channels) => {
    if (!engine) return;
    engine.setCustom(15, ch);
    setHasVoice(true);
    updatePad(15, { ...arr.pads[15], start: 0, end: ch[0].length / engine.sr });
    say('PAD 16 に音を入れました');
  };

  const loadVoiceFile = async (f: File) => {
    if (!engine) return;
    try {
      const audio = await engine.ctx.decodeAudioData(await f.arrayBuffer());
      const n = Math.min(audio.length, audio.sampleRate * 10);
      const ch: Channels = [];
      for (let c = 0; c < Math.min(2, audio.numberOfChannels); c++) ch.push(audio.getChannelData(c).slice(0, n));
      applyVoice(ch.length === 1 ? [ch[0], ch[0].slice()] : ch);
    } catch {
      say('読み込めませんでした');
    }
  };

  const resetVoice = () => {
    if (!engine) return;
    engine.setCustom(15, null);
    setHasVoice(false);
    updatePad(15, { ...arr.pads[15], start: 0, end: engine.padDuration(15) });
  };

  // ---- sequencer ----
  const toggleStep = (pad: number, step: number) => {
    const pattern = clonePattern(arr.pattern);
    if (pad === BASS) {
      // off -> root -> 5th -> octave -> off
      const on = pattern.grid[pad][step] > 0;
      const n = pattern.bassNote[step];
      if (!on) {
        pattern.grid[pad][step] = 1;
        pattern.bassNote[step] = 0;
      } else if (n === 0) pattern.bassNote[step] = 7;
      else if (n === 7) pattern.bassNote[step] = 12;
      else {
        pattern.grid[pad][step] = 0;
        pattern.bassNote[step] = 0;
      }
    } else {
      pattern.grid[pad][step] = pattern.grid[pad][step] > 0 ? 0 : 0.9;
    }
    setArr({ ...arr, pattern });
    haptic(6);
  };

  // ---- projects ----
  const refreshProjects = () => listProjects().then(setProjects).catch(() => setProjects([]));
  useEffect(() => {
    if (menu) refreshProjects();
  }, [menu]);

  const save = async () => {
    if (!engine || !analysis) {
      say('保存する曲がありません');
      return;
    }
    const id = projectId || `p${Date.now()}`;
    const voice = engine.getCustom(15);
    const rec: ProjectRecord = {
      id,
      name: songName || 'UNTITLED',
      updated: Date.now(),
      demo: isDemo.current,
      file: sourceFile.current?.buf ?? null,
      fileType: sourceFile.current?.type ?? '',
      arr: cloneArr(arr),
      favorites: favorites.map(cloneArr),
      bpm: analysis.bpm,
      key: { root: analysis.key.root, minor: analysis.key.minor },
      voice: voice ? { sr: engine.sr, data: voice } : null,
      groupGains: gains,
    };
    try {
      await saveProject(rec);
      setProjectId(id);
      say('端末に保存しました');
      refreshProjects();
    } catch (e) {
      console.error(e);
      say('保存に失敗しました');
    }
  };

  const open = async (id: string) => {
    if (!engine) return;
    const p = await loadProject(id);
    if (!p) return;
    setMenu(false);
    setBusy('読み込み中…');
    try {
      let ch: Channels;
      if (p.demo || !p.file) {
        ch = demoSong(engine.sr);
        sourceFile.current = null;
        isDemo.current = true;
      } else {
        const audio = await engine.ctx.decodeAudioData(p.file.slice(0));
        const n = Math.min(audio.length, Math.floor(audio.sampleRate * MAX_SECONDS));
        ch = [];
        for (let c = 0; c < Math.min(2, audio.numberOfChannels); c++) ch.push(audio.getChannelData(c).slice(0, n));
        sourceFile.current = { buf: p.file, type: p.fileType };
        isDemo.current = false;
      }
      await loadChannels(ch, p.name, p);
      setProjectId(p.id);
    } catch (e) {
      console.error(e);
      setBusy('');
      say('開けませんでした');
    }
  };

  // ---- tempo / key (PRO) ----
  const changeBpm = (bpm: number) => {
    if (!engine || !analysis) return;
    const a = withBpm(analysis, Math.max(50, Math.min(200, bpm)));
    setAnalysis(a);
    engine.bpm = a.bpm;
    engine.setFx(arr.fx, arr.groove);
  };
  const changeKey = (root: number, minor: boolean) => {
    if (!engine || !analysis) return;
    setAnalysis({ ...analysis, key: { ...analysis.key, root, minor, name: keyName(root, minor) } });
    engine.setKey(root, minor);
  };

  // ---- derived display ----
  const mood = moodOf(arr.mood);
  const tempo = analysis ? analysis.bpm * arr.fx.speed : 0;
  const shownKey = analysis ? keyName((analysis.key.root + arr.fx.pitch + (arr.fx.keepPitch ? 0 : Math.round(12 * Math.log2(arr.fx.speed))) + 120) % 12, analysis.key.minor) : '--';
  const line1 = busy || (analysis ? `${songName.slice(0, 22)}` : 'LOAD: 曲を読み込もう');
  const line2 = analysis ? `${Math.round(tempo)}BPM  KEY ${shownKey}  ${mood.sub}` : 'NO SONG';
  const beatPos = tick >= 0 && engine?.running ? `${Math.floor(tick / 16) + 1}.${Math.floor((tick % 16) / 4) + 1}` : '-.-';
  const empty = useMemo(() => PAD_INFO.map((_, i) => i < 8 && !analysis), [analysis]);
  const curStep = tick >= 0 ? (arr.groove.halfTime ? Math.floor(tick / 2) : tick) % 16 : -1;

  if (!engine) {
    return (
      <div className="device boot">
        <div className="brand-big">
          RE:SAMPLE<span>RS-16 PHRASE SAMPLER</span>
        </div>
        <button className="power" onClick={powerOn} aria-label="power on">
          <span className="power-ring" />
          POWER
        </button>
        <p className="boot-note">スマホの好きな曲から、3分でビートを。音はすべて端末の中で処理されます。</p>
        {bootError && <p className="boot-err">起動できませんでした: {bootError}</p>}
      </div>
    );
  }

  return (
    <div className="device">
      <header className="top">
        <div className="brand">
          RE:SAMPLE<small>RS-16</small>
        </div>
        <div className="mode-switch" role="radiogroup" aria-label="mode">
          {(['easy', 'pro'] as Mode[]).map((m) => (
            <button
              key={m}
              className={mode === m ? 'on' : ''}
              onClick={() => {
                setMode(m);
                if (m === 'easy' && (tab === 'seq' || tab === 'mix')) setTab('vibe');
                haptic(10);
              }}
            >
              {m.toUpperCase()}
            </button>
          ))}
        </div>
        <button className="key key-dark key-sm" onClick={() => setMenu(true)}>
          MENU
        </button>
      </header>

      <Lcd engine={engine} line1={line1} line2={line2} flash={flash} rec={rec} beatPos={beatPos} />

      <div className="transport">
        <button className={`key key-grey${beatOn ? ' lit' : ''}`} onClick={toggleBeat}>
          ▶<small>BEAT</small>
        </button>
        <button className="key key-grey" onClick={stopAll}>
          ■<small>STOP</small>
        </button>
        <button className={`key key-grey rec${rec ? ' lit' : ''}`} onClick={toggleRec}>
          ●<small>REC</small>
        </button>
        <button className="key key-orange magic" onClick={doMagic}>
          MAGIC
        </button>
        <button className="key key-beige" onClick={undo}>
          ↶<small>UNDO</small>
        </button>
        <button className="key key-beige" onClick={saveFavorite}>
          ★<small>SAVE</small>
        </button>
      </div>

      {take && (
        <div className="take">
          <button
            className="key key-dark key-sm"
            onClick={() => {
              const el = audioEl.current;
              if (!el) return;
              if (el.paused) el.play();
              else el.pause();
            }}
          >
            {takePlaying ? '❚❚' : '▶'} TAKE {take.seconds.toFixed(1)}s
          </button>
          <button className="key key-orange key-sm" onClick={exportTake}>
            WAV書き出し
          </button>
          <button
            className="key key-dark key-sm"
            onClick={() => {
              URL.revokeObjectURL(take.url);
              setTake(null);
            }}
          >
            ✕
          </button>
          <audio ref={audioEl} src={take.url} onPlay={() => setTakePlaying(true)} onPause={() => setTakePlaying(false)} onEnded={() => setTakePlaying(false)} />
        </div>
      )}

      <nav className="tabs">
        {(mode === 'easy' ? (['vibe', 'feel', 'fx'] as Tab[]) : (['vibe', 'feel', 'fx', 'seq', 'mix'] as Tab[])).map((t) => (
          <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
            {t === 'vibe' ? '雰囲気' : t === 'feel' ? '質感' : t.toUpperCase()}
          </button>
        ))}
        <label className={`assist${assist && quantize > 0 ? ' on' : ''}`}>
          <input
            type="checkbox"
            checked={assist && quantize > 0}
            onChange={(e) => {
              setAssist(e.target.checked);
              if (e.target.checked && quantize === 0) setQuantize(1);
            }}
          />
          リズム補正
        </label>
      </nav>

      <section className="panel">
        {!analysis && (
          <div className="cta">
            <button className="key key-orange" onClick={() => fileInput.current?.click()}>
              曲を読み込む
            </button>
            <button className="key key-beige" onClick={loadDemo}>
              デモ曲で試す
            </button>
            <p>端末内の音声ファイル(mp3 / m4a / wav)を選ぶと、テンポとキーを解析して自動でパッドに割り当てます。</p>
          </div>
        )}

        {analysis && tab === 'vibe' && (
          <>
            <div className="moods">
              {MOODS.map((m) => (
                <button key={m.id} className={`key mood ${arr.mood === m.id ? 'key-orange lit' : 'key-beige'}`} onClick={() => chooseMood(m.id)}>
                  {m.name}
                  <small>{m.sub}</small>
                </button>
              ))}
            </div>
            {favorites.length > 0 && (
              <div className="favs">
                {favorites.map((_, i) => (
                  <button key={i} className="key key-dark key-sm" onClick={() => recallFavorite(i)}>
                    ★{i + 1}
                  </button>
                ))}
              </div>
            )}
            {mode === 'pro' && (
              <div className="pro-row">
                <span className="lbl">BPM</span>
                <button className="key key-dark key-sm" onClick={() => changeBpm(analysis.bpm / 2)}>
                  ÷2
                </button>
                <button className="key key-dark key-sm" onClick={() => changeBpm(analysis.bpm - 1)}>
                  −
                </button>
                <span className="val">{analysis.bpm.toFixed(1)}</span>
                <button className="key key-dark key-sm" onClick={() => changeBpm(analysis.bpm + 1)}>
                  +
                </button>
                <button className="key key-dark key-sm" onClick={() => changeBpm(analysis.bpm * 2)}>
                  ×2
                </button>
                <span className="lbl">KEY</span>
                <button className="key key-dark key-sm" onClick={() => changeKey((analysis.key.root + 11) % 12, analysis.key.minor)}>
                  −
                </button>
                <span className="val">{analysis.key.name}</span>
                <button className="key key-dark key-sm" onClick={() => changeKey((analysis.key.root + 1) % 12, analysis.key.minor)}>
                  +
                </button>
                <button className="key key-dark key-sm" onClick={() => changeKey(analysis.key.root, !analysis.key.minor)}>
                  {analysis.key.minor ? 'min' : 'maj'}
                </button>
              </div>
            )}
          </>
        )}

        {analysis && tab === 'feel' && (
          <>
            <div className="knob-row">
              {FEEL_LABELS.map((f) => (
                <Knob key={f.key} label={f.label} value={arr.feel[f.key]} def={0.5} size="sm" onChange={(v) => setFeel(f.key, v)} />
              ))}
            </div>
            <p className="hint">回すと速さ・音色・残響・ドラムの密度がまとめて変わります。ダブルタップで中央に戻ります。</p>
          </>
        )}

        {analysis && tab === 'fx' && mode === 'easy' && (
          <div className="fx-grid">
            {EASY_FX.map((f) => {
              const on = f.isOn(arr.fx);
              return (
                <button key={f.label} className={`key key-sm ${on ? 'key-orange lit' : 'key-beige'}`} onClick={() => setFx(on ? f.off : f.on)}>
                  {f.label}
                </button>
              );
            })}
            <StutterKey engine={engine} on={stutterOn} setOn={setStutterOn} />
          </div>
        )}

        {analysis && tab === 'fx' && mode === 'pro' && (
          <>
            <div className="knob-row wrap">
              <Knob label="SPEED" value={arr.fx.speed} min={0.5} max={1.5} def={1} size="sm" format={(v) => `${Math.round((analysis?.bpm ?? 90) * v)}`} onChange={(v) => setFx({ speed: Math.round(v * 100) / 100 })} />
              <Knob label="PITCH" value={arr.fx.pitch} min={-12} max={12} step={1} def={0} size="sm" format={(v) => (v > 0 ? `+${v}` : `${v}`)} onChange={(v) => setFx({ pitch: v })} />
              <Knob label="LO-FI" value={arr.fx.lofi} def={0} size="sm" onChange={(v) => setFx({ lofi: v })} />
              <Knob label="VINYL" value={arr.fx.vinyl} def={0} size="sm" onChange={(v) => setFx({ vinyl: v })} />
              <Knob label="REVERB" value={arr.fx.reverb} def={0} size="sm" onChange={(v) => setFx({ reverb: v })} />
              <Knob label="DELAY" value={arr.fx.delay} def={0} size="sm" onChange={(v) => setFx({ delay: v })} />
              <Knob label="FILTER" value={arr.fx.lpf} def={1} size="sm" format={(v) => (v >= 0.99 ? 'OPEN' : `${(lpfHz(v) / 1000).toFixed(1)}k`)} onChange={(v) => setFx({ lpf: v })} />
              <Knob label="DRIVE" value={arr.fx.drive} def={0} size="sm" onChange={(v) => setFx({ drive: v })} />
              <Knob label="CRUSH" value={arr.fx.crush} def={0} size="sm" onChange={(v) => setFx({ crush: v })} />
              <Knob label="LOW" value={arr.fx.heavy} def={0} size="sm" format={(v) => `+${(v * 10).toFixed(0)}dB`} onChange={(v) => setFx({ heavy: v })} />
            </div>
            <div className="fx-grid">
              <button className={`key key-sm ${arr.fx.keepPitch ? 'key-orange lit' : 'key-beige'}`} onClick={() => setFx({ keepPitch: !arr.fx.keepPitch })}>
                {arr.fx.keepPitch ? 'SPEED⊥PITCH' : 'TAPE MODE'}
              </button>
              <button className={`key key-sm ${arr.fx.reverse ? 'key-orange lit' : 'key-beige'}`} onClick={() => setFx({ reverse: !arr.fx.reverse })}>
                REVERSE
              </button>
              <button className="key key-sm key-beige" onClick={() => setFx({ stutterRate: arr.fx.stutterRate === 1 ? 2 : arr.fx.stutterRate === 2 ? 4 : 1 })}>
                RATE 1/{16 / arr.fx.stutterRate}
              </button>
              <StutterKey engine={engine} on={stutterOn} setOn={setStutterOn} />
              <button className="key key-sm key-dark" onClick={() => setFx({ ...FLAT_FX, speed: arr.fx.speed })}>
                FX OFF
              </button>
            </div>
          </>
        )}

        {analysis && tab === 'seq' && (
          <div className="seq">
            <div className="seq-head">
              <button className="key key-dark key-sm" onClick={() => setSelected((selected + 15) % 16)}>
                ◀
              </button>
              <span className="seq-track">
                {String(selected + 1).padStart(2, '0')} {PAD_INFO[selected].label}
                {selected === BASS && <small> タップ: ルート→5度→オクターブ</small>}
              </span>
              <button className="key key-dark key-sm" onClick={() => setSelected((selected + 1) % 16)}>
                ▶
              </button>
            </div>
            <div className="steps">
              {arr.pattern.grid[selected].map((v, s) => (
                <button
                  key={s}
                  className={`step${v > 0 ? ' on' : ''}${s % 4 === 0 ? ' beat' : ''}${curStep === s && beatOn ? ' now' : ''}`}
                  onClick={() => toggleStep(selected, s)}
                >
                  {selected === BASS && v > 0 ? ['R', '', '', '', '', '', '', '5', '', '', '', '', '8'][arr.pattern.bassNote[s]] || '' : ''}
                </button>
              ))}
            </div>
            <div className="seq-tools">
              <Knob label="SWING" value={arr.groove.swing} def={0} size="sm" onChange={(v) => setArr({ ...arr, groove: { ...arr.groove, swing: v } })} />
              <div className="seq-btns">
                <span className="lbl">QUANTIZE</span>
                {[
                  [0, 'OFF'],
                  [1, '1/16'],
                  [2, '1/8'],
                  [4, '1/4'],
                ].map(([q, l]) => (
                  <button
                    key={l}
                    className={`key key-sm ${quantize === q && (q === 0 || assist) ? 'key-orange lit' : 'key-dark'}`}
                    onClick={() => {
                      setQuantize(q as number);
                      setAssist(q !== 0);
                    }}
                  >
                    {l}
                  </button>
                ))}
              </div>
              <div className="seq-btns">
                <button className="key key-sm key-beige" onClick={() => setArr({ ...arr, pattern: generatePattern({ ...arr.groove, seed: Date.now() % 100000 }) }, true)}>
                  AUTO BEAT
                </button>
                <button
                  className="key key-sm key-dark"
                  onClick={() => {
                    const p = clonePattern(arr.pattern);
                    p.grid[selected].fill(0);
                    setArr({ ...arr, pattern: p }, true);
                  }}
                >
                  CLEAR TRACK
                </button>
                <button className="key key-sm key-dark" onClick={() => setArr({ ...arr, pattern: emptyPattern() }, true)}>
                  CLEAR ALL
                </button>
              </div>
            </div>
          </div>
        )}

        {analysis && tab === 'mix' && (
          <div className="knob-row wrap">
            {GROUPS.map((g, i) => (
              <Knob key={g} label={g} value={gains[i]} max={1.2} def={DEFAULT_GAINS[i]} size="sm" format={(v) => `${Math.round(v * 100)}`} onChange={(v) => setGains(gains.map((x, j) => (j === i ? v : x)))} />
            ))}
            <Knob label="MASTER" value={master} max={1} def={0.9} size="sm" accent format={(v) => `${Math.round(v * 100)}`} onChange={setMaster} />
          </div>
        )}
      </section>

      <Pads padRefs={padRefs} looping={looping} empty={empty} selected={mode === 'pro' && tab === 'seq' ? selected : -1} onHit={hitPad} onLong={(i) => setEditing(i)} />

      <input
        ref={fileInput}
        type="file"
        accept="audio/*,.mp3,.m4a,.wav,.aac,.aif,.aiff,.flac,.ogg"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) loadFile(f);
          e.target.value = '';
        }}
      />

      {editing !== null && (
        <PadEditor
          engine={engine}
          index={editing}
          pad={arr.pads[editing]}
          beatDur={analysis?.beatDur ?? 0.5}
          gridOrigin={analysis?.firstBeat ?? 0}
          snap={assist && quantize > 0}
          onChange={(p) => updatePad(editing, p)}
          onClose={() => setEditing(null)}
          onMic={toggleMic}
          micActive={micActive}
          onLoadFile={loadVoiceFile}
          onResetVoice={resetVoice}
          hasCustom={hasVoice}
        />
      )}

      {menu && (
        <div className="sheet-backdrop" onPointerDown={(e) => e.target === e.currentTarget && setMenu(false)}>
          <div className="sheet">
            <div className="sheet-head">
              <span className="sheet-title">MENU</span>
              <button className="key key-dark key-sm" onClick={() => setMenu(false)}>
                CLOSE
              </button>
            </div>
            <div className="sheet-row">
              <button className="key key-orange" onClick={() => fileInput.current?.click()}>
                曲を読み込む
              </button>
              <button className="key key-beige" onClick={loadDemo}>
                デモ曲
              </button>
              <button className="key key-grey" onClick={save}>
                保存
              </button>
            </div>
            <div className="projects">
              <div className="lbl">保存したプロジェクト(この端末内)</div>
              {projects.length === 0 && <div className="muted">まだありません</div>}
              {projects.map((p) => (
                <div key={p.id} className="project">
                  <button className="proj-open" onClick={() => open(p.id)}>
                    {p.name}
                    <small>{new Date(p.updated).toLocaleString()}</small>
                  </button>
                  <button
                    className="key key-dark key-sm"
                    onClick={async () => {
                      if (!confirm(`「${p.name}」を削除しますか?`)) return;
                      await deleteProject(p.id);
                      if (projectId === p.id) setProjectId(null);
                      refreshProjects();
                    }}
                  >
                    削除
                  </button>
                </div>
              ))}
            </div>
            <div className="legal">
              <b>著作権について</b>
              <p>
                読み込んだ曲はこの端末の中だけで処理され、外部に送信されません。市販の楽曲などを素材にした作品を公開・配布する場合は、原曲の権利者からの許諾など別途権利処理が必要になることがあります。デモ曲はこのアプリ用に作ったオリジナル音源です。
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function StutterKey({ engine, on, setOn }: { engine: Engine; on: boolean; setOn: (v: boolean) => void }) {
  return (
    <button
      className={`key key-sm stutter ${on ? 'key-orange lit' : 'key-grey'}`}
      disabled={!engine.hasWorklet}
      onPointerDown={(e) => {
        (e.currentTarget as Element).setPointerCapture(e.pointerId);
        engine.stutter(true);
        setOn(true);
        haptic(12);
      }}
      onPointerUp={() => {
        engine.stutter(false);
        setOn(false);
      }}
      onPointerCancel={() => {
        engine.stutter(false);
        setOn(false);
      }}
    >
      STUTTER<small>押してる間</small>
    </button>
  );
}

function keyName(root: number, minor: boolean) {
  return `${NOTE_NAMES[((root % 12) + 12) % 12]}${minor ? 'm' : ''}`;
}

function withBpm(a: Analysis, bpm: number): Analysis {
  return { ...a, bpm, beatDur: 60 / bpm, barDur: 240 / bpm };
}
