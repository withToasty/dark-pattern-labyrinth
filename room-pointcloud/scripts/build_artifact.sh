#!/bin/bash
# Bundle viewer/ into a self-contained folder (three.js from CDN) for publishing as a page.
set -e
cd "$(dirname "$0")/.."
OUT=recon/work/artifact; rm -rf $OUT; mkdir -p $OUT/data
cp viewer/data/scene.json viewer/data/preview.mp4 $OUT/data/
base64 -w0 viewer/data/points.bin > $OUT/data/points.b64.txt
cp video/src/pointcloud-scene.js $OUT/
sed -e 's#"../video/node_modules/three/build/three.module.js"#"https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.module.js"#' \
    -e "s#'../video/src/pointcloud-scene.js'#'./pointcloud-scene.js'#" -e "s#loadSceneData('./data')#loadSceneData('./data', 'points.b64.txt')#" viewer/index.html > $OUT/index.html
echo "$OUT"
