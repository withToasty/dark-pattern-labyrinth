#!/bin/bash
# Step 4b: dense point cloud + mesh with OpenMVS (CPU). Needs scripts/reconstruct.py output and undistorted images.
# Usage: scripts/dense_openmvs.sh /path/to/openMVS/bin [resolution-level: 0=full,1=half(default),2=quarter]
set -e
BIN=${1:?path to OpenMVS bin}; RES=${2:-1}
cd "$(dirname "$0")/.."
ROOT=$PWD; D=$ROOT/recon/work/dense; M=$ROOT/recon/work/mvs
if [ ! -f "$D/sparse/images.txt" ]; then
  .venv/bin/python -c "
import pycolmap as p, shutil, pathlib
o=p.UndistortCameraOptions(); o.max_image_size=1920
p.undistort_images('$D','$ROOT/recon/work/sparse/0','$ROOT/frames',undistort_options=o)
r=p.Reconstruction('$D/sparse'); r.write_text('$D/sparse')
b=pathlib.Path('$D/sparse/bin'); b.mkdir(exist_ok=True)
[shutil.move(str(f), b/f.name) for f in pathlib.Path('$D/sparse').glob('*.bin')]"
fi
mkdir -p $M && cd $M
$BIN/InterfaceCOLMAP -i $D -o scene.mvs --image-folder $D/images -w $M
$BIN/DensifyPointCloud scene.mvs --resolution-level $RES --max-threads 4 -w $M
$BIN/ReconstructMesh scene_dense.mvs -p scene_dense.ply --max-threads 4 -w $M
$BIN/TextureMesh scene_dense.mvs -m scene_dense_mesh.ply --export-type obj --resolution-level 1 --max-threads 4 -w $M -o scene_textured.mvs || true
$ROOT/.venv/bin/python $ROOT/scripts/slim_ply.py scene_dense.ply $ROOT/recon/points_dense.ply
cp scene_dense_mesh.ply $ROOT/recon/mesh.ply
ls -la $M
