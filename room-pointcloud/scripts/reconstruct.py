"""Step 4: COLMAP (CPU, sparse) via pycolmap -> recon/points.ply, recon/cameras.json"""
import json, shutil, time
from pathlib import Path
import numpy as np, pycolmap as p

ROOT = Path(__file__).resolve().parent.parent
IMG = ROOT / "frames"
WORK = ROOT / "recon" / "work"
DB = WORK / "database.db"
SPARSE = WORK / "sparse"
OUT = ROOT / "recon"
t0 = time.time()
def log(*a): print(f"[{time.time()-t0:6.0f}s]", *a, flush=True)

WORK.mkdir(parents=True, exist_ok=True)
if not DB.exists():
    ex = p.FeatureExtractionOptions()
    ex.max_image_size = 1600
    ex.sift.max_num_features = 8192
    ex.num_threads = 4
    reader = p.ImageReaderOptions(); reader.camera_model = "SIMPLE_RADIAL"
    p.extract_features(DB, IMG, camera_mode=p.CameraMode.SINGLE, reader_options=reader, extraction_options=ex, device=p.Device.cpu)
    log("features done")
    mo = p.FeatureMatchingOptions(); mo.num_threads = 4
    p.match_exhaustive(DB, matching_options=mo, device=p.Device.cpu)
    log("matching done")

if SPARSE.exists(): shutil.rmtree(SPARSE)
SPARSE.mkdir()
opts = p.IncrementalPipelineOptions(); opts.num_threads = 4
recs = p.incremental_mapping(DB, IMG, SPARSE, options=opts)
log("mapping done; models:", {k: (r.num_reg_images(), r.num_points3D()) for k, r in recs.items()})
rec = max(recs.values(), key=lambda r: r.num_reg_images())
rec.write_text(str(OUT / "model_txt") if (OUT / "model_txt").mkdir(exist_ok=True) is None else "")

# points.ply (binary, xyz float + rgb uchar), filter by reprojection error / track length
pts = [(pt.xyz, pt.color) for pt in rec.points3D.values() if pt.error < 2.0 and pt.track.length() >= 3]
xyz = np.array([a for a, _ in pts], np.float32); rgb = np.array([c for _, c in pts], np.uint8)
with open(OUT / "points.ply", "wb") as f:
    f.write(f"ply\nformat binary_little_endian 1.0\nelement vertex {len(xyz)}\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nend_header\n".encode())
    rec_arr = np.zeros(len(xyz), dtype=[("p", "<f4", 3), ("c", "u1", 3)]); rec_arr["p"] = xyz; rec_arr["c"] = rgb
    f.write(rec_arr.tobytes())

cams = []
for img in sorted(rec.images.values(), key=lambda i: i.name):
    if not img.has_pose: continue
    cw = img.cam_from_world() if callable(img.cam_from_world) else img.cam_from_world
    R = np.array(cw.rotation.matrix()); t = np.array(cw.translation)
    cam = rec.cameras[img.camera_id]
    cams.append({"frame": img.name, "center": (-R.T @ t).tolist(), "R_world_from_cam": R.T.tolist(),
                 "focal": float(cam.params[0]), "width": cam.width, "height": cam.height})
(OUT / "cameras.json").write_text(json.dumps({"total_frames": len(list(IMG.glob('*.jpg'))), "cameras": cams}))
log(f"registered {len(cams)}/{len(list(IMG.glob('*.jpg')))} frames, points kept {len(xyz)} / {rec.num_points3D()}")
