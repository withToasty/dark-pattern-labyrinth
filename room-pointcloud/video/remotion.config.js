import { Config } from '@remotion/cli/config';
// No GPU here: SwiftShader WebGL. On a Mac/GPU machine 'angle' is faster.
Config.setChromiumOpenGlRenderer(process.env.REMOTION_GL || 'swangle');
Config.setVideoImageFormat('jpeg');
Config.setJpegQuality(92);
if (process.env.REMOTION_BROWSER) Config.setBrowserExecutable(process.env.REMOTION_BROWSER);
