import React from 'react';
import { Composition } from 'remotion';
import { PointCloudVideo } from './PointCloudVideo.jsx';
import { DURATION_S, FPS } from './pointcloud-scene.js';

export const RemotionRoot = () => (
  <>
    {/* 黒背景の点群だけ */}
    <Composition id="PointCloud" component={PointCloudVideo} width={1080} height={1920}
      fps={FPS} durationInFrames={DURATION_S * FPS} defaultProps={{ split: false }} />
    {/* 上半分に元の動画、下半分に点群 */}
    <Composition id="PointCloudSplit" component={PointCloudVideo} width={1080} height={1920}
      fps={FPS} durationInFrames={DURATION_S * FPS} defaultProps={{ split: true }} />
  </>
);
