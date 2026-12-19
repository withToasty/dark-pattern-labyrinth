"""Step 3: pull frames from room.mov, keep the sharpest frame in every 1/3 s window, drop blurry ones."""
import subprocess, sys, shutil, json
from pathlib import Path
import cv2, numpy as np

ROOT = Path(__file__).resolve().parent.parent
VIDEO = ROOT / "input" / "room.mov"
ALL = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "recon" / "work" / "all_frames"
OUT = ROOT / "frames"
WIN = 10          # 30fps / 10 = 3 picks per second
BLUR_RATIO = 0.35 # drop a pick if its sharpness < 35% of the median pick

ALL.mkdir(parents=True, exist_ok=True)
if not any(ALL.iterdir()):
    subprocess.run(["ffmpeg", "-v", "error", "-i", str(VIDEO), "-q:v", "2", str(ALL / "f_%05d.jpg")], check=True)
files = sorted(ALL.glob("f_*.jpg"))

def sharp(p):
    g = cv2.imread(str(p), cv2.IMREAD_GRAYSCALE)
    g = cv2.resize(g, (g.shape[1] // 2, g.shape[0] // 2))
    return cv2.Laplacian(g, cv2.CV_64F).var()

scores = [sharp(p) for p in files]
picks = []
for s in range(0, len(files), WIN):
    i = s + int(np.argmax(scores[s:s + WIN]))
    picks.append(i)
med = float(np.median([scores[i] for i in picks]))
kept = [i for i in picks if scores[i] >= BLUR_RATIO * med]

if OUT.exists():
    shutil.rmtree(OUT)
OUT.mkdir()
meta = []
for n, i in enumerate(kept, 1):
    name = f"{n:03d}.jpg"
    shutil.copy(files[i], OUT / name)
    meta.append({"frame": name, "video_frame": i, "time": round(i / 30, 3), "sharpness": round(scores[i], 1)})
(ROOT / "recon" / "frames.json").write_text(json.dumps(meta, indent=1))
print(f"video frames {len(files)}, windows {len(picks)}, kept {len(kept)}, dropped blurry {len(picks)-len(kept)}")
print(f"sharpness median {med:.1f}, min kept {min(scores[i] for i in kept):.1f}, max {max(scores):.1f}")
