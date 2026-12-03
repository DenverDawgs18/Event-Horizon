import common from './common.glsl?raw';
import color from './color.glsl?raw';
import integrator from './integrator.glsl?raw';
import disk from './disk.glsl?raw';
import sky from './sky.glsl?raw';
import main from './raytrace.frag.glsl?raw';

/** The raytracing fragment shader, assembled from readable chunks. */
export const raytraceFrag = [common, color, integrator, disk, sky, main].join('\n');

export { fullscreenVert, upscaleFrag, finalFrag } from './post.glsl';
