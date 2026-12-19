"""Step 7: mesh -> 3D-printable dollhouse model (ceiling removed, walls thickened, watertight).
Usage:
  make_print.py [--print-mm 150] [--room-m 3.6] [--cut 0.7] [--wall-mm 1.6]
    --print-mm  longest side of the printed footprint in mm (used when --room-m is not given)
    --room-m    real length of the room's longest horizontal side in metres -> prints at --scale
    --scale     model scale when --room-m is given (default 1:50)
    --cut       keep geometry below this fraction of the room height (removes ceiling)
    --wall-mm   wall/floor thickness of the printed shell
Outputs recon/print/room_print.stl (single colour) and room_print_color.ply / .obj (vertex colours)."""
import argparse, json
from pathlib import Path
import numpy as np, trimesh, pymeshlab

ROOT = Path(__file__).resolve().parent.parent
ap = argparse.ArgumentParser()
ap.add_argument("--print-mm", type=float, default=150)
ap.add_argument("--room-m", type=float)
ap.add_argument("--scale", type=float, default=50)
ap.add_argument("--cut", type=float, default=0.7)
ap.add_argument("--wall-mm", type=float, default=1.6)
ap.add_argument("--cell-mm", type=float, default=0.5)
a = ap.parse_args()
OUT = ROOT / "recon" / "print"; OUT.mkdir(exist_ok=True)

T = json.loads((ROOT / "recon" / "transform.json").read_text())
med, B, shift = (np.array(T[k]) for k in ("median", "basis", "shift")); s = T["scale"]
to_scene = lambda P: ((P - med) @ B.T - shift) * s   # same frame as the viewer: floor y=0, footprint ~10 units

_ms = pymeshlab.MeshSet(); _ms.load_new_mesh(str(ROOT / "recon" / "mesh.ply"))
mesh = trimesh.Trimesh(_ms.current_mesh().vertex_matrix(), _ms.current_mesh().face_matrix(), process=False); del _ms
V = to_scene(np.asarray(mesh.vertices, float)); F = np.asarray(mesh.faces)
# keep the room box (5-95% bounds + margin), drop ceiling and anything below the floor
lo, hi = np.percentile(V, 3, 0), np.percentile(V, 97, 0)
height = hi[1]
inside = (V[:, 0] > lo[0] - 0.3) & (V[:, 0] < hi[0] + 0.3) & (V[:, 2] > lo[2] - 0.3) & (V[:, 2] < hi[2] + 0.3) \
         & (V[:, 1] > -0.15) & (V[:, 1] < height * a.cut)
F = F[inside[F].all(1)]
m = trimesh.Trimesh(V, F, process=True)
parts = m.split(only_watertight=False)
big = max(p.area for p in parts)
m = trimesh.util.concatenate([p for p in parts if p.area > 0.02 * big])

# units -> mm
foot = max(np.ptp(m.vertices[:, 0]), np.ptp(m.vertices[:, 2]))
if a.room_m:
    mm_per_unit = a.room_m * 1000 / a.scale / foot
    print(f"real scale 1:{a.scale:g} (room {a.room_m} m)")
else:
    mm_per_unit = a.print_mm / foot
# placement: scale to mm, y-up -> z-up for slicers, sit on the bed at the origin (one 4x4 for mesh and colours)
X = trimesh.transformations.rotation_matrix(np.pi / 2, [1, 0, 0]) @ np.diag([mm_per_unit] * 3 + [1])
m.apply_transform(X)
X = trimesh.transformations.translation_matrix(-m.bounds[0]) @ X
m.apply_translation(-m.bounds[0])

ms = pymeshlab.MeshSet()
ms.add_mesh(pymeshlab.Mesh(m.vertices, m.faces), "surface")
# closed shell of constant thickness around the scanned surface (|distance| = wall/2 iso-surface)
ms.generate_resampled_uniform_mesh(cellsize=pymeshlab.PureValue(a.cell_mm), offset=pymeshlab.PureValue(a.wall_mm / 2),
                                   absdist=True, mergeclosevert=True)
ms.meshing_remove_connected_component_by_diameter(mincomponentdiag=pymeshlab.PercentageValue(10))
ms.meshing_decimation_quadric_edge_collapse(targetfacenum=400000, preservenormal=True)
ms.save_current_mesh(str(OUT / "room_print.stl"))
shell = trimesh.Trimesh(ms.current_mesh().vertex_matrix(), ms.current_mesh().face_matrix(), process=False)

# vertex colours from the (dense) point cloud: nearest point
from scipy.spatial import cKDTree
dense = next(p for p in [ROOT / "recon" / "points_dense.ply", ROOT / "recon" / "points.ply"] if p.exists())
pc = trimesh.load(dense, process=False)
P = trimesh.transform_points(to_scene(np.asarray(pc.vertices, float)), X)
_, idx = cKDTree(P).query(shell.vertices, k=1)
shell.visual.vertex_colors = np.c_[np.asarray(pc.colors)[idx, :3], np.full(len(idx), 255)]
shell.export(OUT / "room_print_color.ply")
shell.export(OUT / "room_print_color.obj")
ext = shell.extents
print(f"watertight={shell.is_watertight} faces={len(shell.faces)} size_mm={ext[0]:.0f} x {ext[1]:.0f} x {ext[2]:.0f}")
