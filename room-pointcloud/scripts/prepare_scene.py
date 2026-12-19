"""Normalize COLMAP output for the viewer/video: up = +Y, room centered at origin, scaled, outliers removed.
Writes viewer/data/points.bin (float32 xyz + uint8 rgb + pad) and viewer/data/scene.json."""
import json, subprocess
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "viewer" / "data"; OUT.mkdir(parents=True, exist_ok=True)

import sys, trimesh
# usage: prepare_scene.py [points.ply]   (default recon/points_dense.ply if present, else recon/points.ply)
src = Path(sys.argv[1]) if len(sys.argv) > 1 else next(p for p in [ROOT / "recon" / "points_dense.ply", ROOT / "recon" / "points.ply"] if p.exists())
pc = trimesh.load(src, process=False)
P = np.asarray(pc.vertices, np.float64)
C = np.asarray(pc.colors)[:, :3].astype(np.uint8) if getattr(pc, "colors", None) is not None and len(pc.colors) else np.full((len(P), 3), 200, np.uint8)
print("source", src.name, len(P), "points")

cam = json.loads((ROOT / "recon" / "cameras.json").read_text())
meta = {m["frame"]: m for m in json.loads((ROOT / "recon" / "frames.json").read_text())}
cams = cam["cameras"]
centers = np.array([c["center"] for c in cams]); Rs = np.array([c["R_world_from_cam"] for c in cams])

# up: phone held upright -> image "up" (-y in camera coords) averaged over frames
up = -(Rs @ np.array([0, 1, 0.0])).mean(0); up /= np.linalg.norm(up)
fwd = (Rs @ np.array([0, 0, 1.0])).mean(0); fwd -= up * (fwd @ up)
if np.linalg.norm(fwd) < 1e-6: fwd = np.cross(up, [1, 0, 0])
fwd /= np.linalg.norm(fwd); right = np.cross(fwd, up)
B = np.stack([right, up, -fwd])  # rows: new x, y, z

# robust center/extent from points (drop far outliers)
med = np.median(P, 0); d = np.linalg.norm(P - med, axis=1)
keep = d < np.percentile(d, 97)
P, C = P[keep], C[keep]
Pn = (P - med) @ B.T; Cn = (centers - med) @ B.T
# floor at y=0 (2nd percentile of heights), horizontal center at bbox middle
floor = np.percentile(Pn[:, 1], 2)
lo, hi = np.percentile(Pn, 5, 0), np.percentile(Pn, 95, 0)
shift = np.array([(lo[0] + hi[0]) / 2, floor, (lo[2] + hi[2]) / 2])
size = max(hi[0] - lo[0], hi[2] - lo[2])
s = 10.0 / size  # room footprint -> ~10 units
Pn = (Pn - shift) * s; Cn = (Cn - shift) * s
Rn = np.einsum("ij,njk->nik", B, Rs)

# viewer/video can't draw millions of points smoothly: keep one point per voxel (VOXEL units, ~10 units = room)
VOXEL = float(__import__("os").environ.get("VOXEL", "0.018"))
if len(Pn) > 400_000:
    key = np.floor(Pn / VOXEL).astype(np.int64)
    _, first = np.unique(key, axis=0, return_index=True)
    Pn, C = Pn[first], C[first]
    print(f"voxel {VOXEL}: kept {len(Pn)} points")

buf = np.zeros(len(Pn), dtype=[("p", "<f4", 3), ("c", "u1", 4)])
buf["p"] = Pn; buf["c"][:, :3] = C; buf["c"][:, 3] = 255
(OUT / "points.bin").write_bytes(buf.tobytes())
dur = float(subprocess.run(["ffprobe","-v","error","-show_entries","format=duration","-of","csv=p=0",str(ROOT/"input"/"room.mov")],capture_output=True,text=True).stdout)
scene = {
    "video_duration": dur,
    "num_points": int(len(Pn)),
    "total_frames": cam["total_frames"],
    "bounds": {"min": ((lo - shift) * s).tolist(), "max": ((hi - shift) * s).tolist()},
    "cameras": [{"index": int(c["frame"].split(".")[0]), "time": meta[c["frame"]]["time"],
                 "center": Cn[i].round(4).tolist(), "R": Rn[i].round(5).tolist(),
                 "fovY": float(2 * np.degrees(np.arctan(c["height"] / 2 / c["focal"]))),
                 "aspect": c["width"] / c["height"]} for i, c in enumerate(cams)],
}
(OUT / "scene.json").write_text(json.dumps(scene))
# the transform, so meshes (scripts/make_print.py) land in the same frame
(ROOT / "recon" / "transform.json").write_text(json.dumps({"median": med.tolist(), "basis": B.tolist(), "shift": shift.tolist(), "scale": s}))
print(f"points {len(Pn)}, cameras {len(cams)}/{cam['total_frames']}, bounds {scene['bounds']}")
