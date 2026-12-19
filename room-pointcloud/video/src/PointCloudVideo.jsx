import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  AbsoluteFill, OffthreadVideo, continueRender, delayRender, staticFile,
  useCurrentFrame, useVideoConfig,
} from 'remotion';
import { loadSceneData, createPointCloudScene, fmtPoints, fmtFrame, DURATION_S } from './pointcloud-scene.js';

const fontFace = `@font-face { font-family: 'HudMono'; src: url('${staticFile('fonts/JetBrainsMono-Regular.ttf')}'); }`;

export const PointCloudVideo = ({ split }) => {
  const frame = useCurrentFrame();
  const { width, height, durationInFrames } = useVideoConfig();
  const canvasRef = useRef(null);
  const ctx = useRef(null);
  const [info, setInfo] = useState({ frameIndex: 1, totalFrames: 1 });
  const [numPoints, setNumPoints] = useState(0);
  const [videoDuration, setVideoDuration] = useState(DURATION_S);
  const [loadHandle] = useState(() => delayRender('load point cloud'));
  const cloudH = split ? height / 2 : height;

  useEffect(() => {
    let alive = true;
    Promise.all([loadSceneData(staticFile('data').replace(/\/$/, '')), document.fonts.load("40px 'HudMono'")])
      .then(([data]) => {
        if (!alive) return;
        const renderer = new THREE.WebGLRenderer({ canvas: canvasRef.current, antialias: true, preserveDrawingBuffer: true });
        renderer.setPixelRatio(1);
        renderer.setSize(width, cloudH, false);
        const camera = new THREE.PerspectiveCamera(50, width / cloudH, 0.05, 500);
        const pc = createPointCloudScene(data);
        pc.setViewportHeight(cloudH, camera);
        ctx.current = { renderer, camera, pc };
        setNumPoints(data.num_points);
        setVideoDuration(pc.videoDuration);
        continueRender(loadHandle);
      })
      .catch((e) => { console.error(e); throw e; });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!ctx.current) return;
    const h = delayRender(`frame ${frame}`);
    const { renderer, camera, pc } = ctx.current;
    setInfo(pc.update(frame / (durationInFrames - 1), camera));
    renderer.render(pc.scene, camera);
    renderer.getContext().finish();
    requestAnimationFrame(() => continueRender(h));
  }, [frame, numPoints]);

  const hud = {
    position: 'absolute', left: 0, right: 0, bottom: height * 0.045, padding: `0 ${width * 0.07}px`,
    display: 'flex', justifyContent: 'space-between', color: '#fff',
    fontFamily: "'HudMono', 'DejaVu Sans Mono', monospace", fontSize: height * 0.022, letterSpacing: '0.04em',
  };

  return (
    <AbsoluteFill style={{ backgroundColor: '#000' }}>
      <style>{fontFace}</style>
      {split && (
        <div style={{ position: 'absolute', top: 0, left: 0, width, height: height / 2, overflow: 'hidden' }}>
          <OffthreadVideo src={staticFile('room.mp4')} muted playbackRate={videoDuration / DURATION_S}
            style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        </div>
      )}
      <canvas ref={canvasRef} width={width} height={cloudH}
        style={{ position: 'absolute', left: 0, top: split ? height / 2 : 0, width, height: cloudH }} />
      <div style={hud}>
        <span>{numPoints ? fmtPoints(numPoints) : ''}</span>
        <span>{fmtFrame(info.frameIndex, info.totalFrames)}</span>
      </div>
    </AbsoluteFill>
  );
};
