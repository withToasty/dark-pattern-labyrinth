"""Rewrite an OpenMVS dense PLY (with view lists) as plain xyz + rgb binary PLY that any tool can read."""
import sys, numpy as np, pymeshlab
src, dst = sys.argv[1], sys.argv[2]
ms = pymeshlab.MeshSet(); ms.load_new_mesh(src); m = ms.current_mesh()
P = m.vertex_matrix().astype("<f4"); C = (m.vertex_color_matrix()[:, :3] * 255).round().astype("u1")
arr = np.zeros(len(P), dtype=[("p", "<f4", 3), ("c", "u1", 3)]); arr["p"] = P; arr["c"] = C
with open(dst, "wb") as f:
    f.write(f"ply\nformat binary_little_endian 1.0\nelement vertex {len(P)}\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nend_header\n".encode())
    f.write(arr.tobytes())
print(len(P), "points ->", dst)
