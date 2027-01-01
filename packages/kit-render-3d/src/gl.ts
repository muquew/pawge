/**
 * 最小 WebGL2 渲染器（不依赖 three）：Toon 着色程序、深度遮挡面片程序与接触阴影程序。
 * 顶点在 CPU 上完成蒙皮、形态键与投影（同时供射线拾取与包围盒使用），着色器只做“视口像素 → NDC”与分阶光照。
 * 全部资源可在 webglcontextrestored 后按需重建（isProgram 失效即重建）。
 */

/** 每个顶点的交错数据：屏幕 x, y（CSS px）、深度（NDC）、视空间法线 xyz、描边外扩方向 xy、uv */
export const VERTEX_FLOATS = 10;

const TOON_VS = `#version 300 es
in vec3 a_pos;
in vec3 a_normal;
in vec2 a_offset;
in vec2 a_uv;
uniform vec4 u_rect;
uniform float u_outline;
uniform float u_depthBias;
out vec3 v_n;
out vec2 v_uv;
void main() {
  vec2 p = a_pos.xy + a_offset * u_outline;
  vec2 ndc = vec2((p.x - u_rect.x) / u_rect.z * 2.0 - 1.0, 1.0 - (p.y - u_rect.y) / u_rect.w * 2.0);
  gl_Position = vec4(ndc, clamp(a_pos.z + u_depthBias, -0.999, 0.999), 1.0);
  v_n = a_normal;
  v_uv = a_uv;
}`;

const TOON_FS = `#version 300 es
precision highp float;
in vec3 v_n;
in vec2 v_uv;
uniform vec4 u_color;
uniform vec3 u_shade;
uniform float u_shadeMix;
uniform vec3 u_light;
uniform int u_bands;
uniform int u_flat;
uniform float u_cutoff;
uniform sampler2D u_tex;
out vec4 o;
void main() {
  vec4 base = u_color * texture(u_tex, v_uv);
  if (u_cutoff > 0.0) {
    if (base.a < u_cutoff) discard;
    base.a = 1.0;
  }
  vec3 c = base.rgb;
  if (u_flat == 0) {
    float d = dot(normalize(v_n), u_light);
    float f = u_bands == 0 ? 0.8 + 0.24 * smoothstep(-0.55, 0.75, d) : u_bands == 3 ? (d > 0.35 ? 1.0 : (d > -0.2 ? 0.86 : 0.7)) : (d > 0.0 ? 1.0 : 0.76);
    c = mix(c * f, u_shade, u_shadeMix * (1.0 - f) * 1.6);
  }
  o = vec4(c * base.a, base.a);
}`;

const QUAD_VS = `#version 300 es
in vec2 a_corner;
uniform vec4 u_rect;
uniform vec4 u_box;
uniform float u_depth;
out vec2 v_local;
void main() {
  vec2 p = u_box.xy + a_corner * u_box.zw;
  v_local = a_corner * u_box.zw;
  vec2 ndc = vec2((p.x - u_rect.x) / u_rect.z * 2.0 - 1.0, 1.0 - (p.y - u_rect.y) / u_rect.w * 2.0);
  gl_Position = vec4(ndc, u_depth, 1.0);
}`;

/** 圆角矩形深度遮挡：只写深度（colorMask 关闭），圆角外丢弃 */
const OCCLUDER_FS = `#version 300 es
precision highp float;
in vec2 v_local;
uniform vec4 u_box;
uniform float u_radius;
out vec4 o;
void main() {
  vec2 half_ = u_box.zw * 0.5;
  vec2 q = abs(v_local - half_) - (half_ - vec2(u_radius));
  float d = length(max(q, 0.0)) - u_radius;
  if (d > 0.0) discard;
  o = vec4(0.0);
}`;

/** 接触阴影：和 2D 的宠物一样，硬边、单色、暖黑的椭圆（预乘）；u_clip 是能落的范围：左、右、下沿 */
const SHADOW_FS = `#version 300 es
precision highp float;
in vec2 v_local;
uniform vec4 u_box;
uniform vec3 u_clip;
uniform float u_alpha;
out vec4 o;
void main() {
  vec2 at = u_box.xy + v_local;
  float r = length((v_local / u_box.zw) * 2.0 - 1.0);
  float a = u_alpha * clamp((1.0 - r) / max(fwidth(r), 1e-4) + 0.5, 0.0, 1.0);
  if (a <= 0.0 || at.x < u_clip.x || at.x > u_clip.y || at.y > u_clip.z) discard;
  o = vec4(vec3(24.0, 17.0, 10.0) / 255.0 * a, a);
}`;

export class GlProgramError extends Error {
  override readonly name = 'GlProgramError';
}

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const s = gl.createShader(type);
  if (!s) throw new GlProgramError('createShader 失败');
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
    const log = gl.getShaderInfoLog(s) ?? '';
    gl.deleteShader(s);
    throw new GlProgramError(`着色器编译失败：${log}`);
  }
  return s;
}

export function linkProgram(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const p = gl.createProgram();
  const v = compile(gl, gl.VERTEX_SHADER, vs);
  const f = compile(gl, gl.FRAGMENT_SHADER, fs);
  gl.attachShader(p, v);
  gl.attachShader(p, f);
  gl.linkProgram(p);
  gl.deleteShader(v);
  gl.deleteShader(f);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) {
    const log = gl.getProgramInfoLog(p) ?? '';
    gl.deleteProgram(p);
    throw new GlProgramError(`着色器链接失败：${log}`);
  }
  return p;
}

function uniforms<K extends string>(gl: WebGL2RenderingContext, p: WebGLProgram, names: ReadonlyArray<K>): Record<K, WebGLUniformLocation | null> {
  const out = {} as Record<K, WebGLUniformLocation | null>;
  for (const n of names) out[n] = gl.getUniformLocation(p, n);
  return out;
}

const TOON_UNIFORMS = ['u_rect', 'u_outline', 'u_depthBias', 'u_color', 'u_shade', 'u_shadeMix', 'u_light', 'u_bands', 'u_flat', 'u_cutoff', 'u_tex'] as const;
const QUAD_UNIFORMS = ['u_rect', 'u_box', 'u_depth', 'u_radius', 'u_alpha', 'u_clip'] as const;

export interface ToonProgram {
  readonly program: WebGLProgram;
  readonly u: Record<(typeof TOON_UNIFORMS)[number], WebGLUniformLocation | null>;
  readonly attribs: { readonly pos: number; readonly normal: number; readonly offset: number; readonly uv: number };
}

export function createToonProgram(gl: WebGL2RenderingContext): ToonProgram {
  const program = linkProgram(gl, TOON_VS, TOON_FS);
  return {
    program,
    u: uniforms(gl, program, TOON_UNIFORMS),
    attribs: {
      pos: gl.getAttribLocation(program, 'a_pos'),
      normal: gl.getAttribLocation(program, 'a_normal'),
      offset: gl.getAttribLocation(program, 'a_offset'),
      uv: gl.getAttribLocation(program, 'a_uv'),
    },
  };
}

/** 视口像素矩形面片程序（遮挡与阴影共用顶点着色器） */
export class QuadProgram {
  readonly program: WebGLProgram;
  readonly u: Record<(typeof QUAD_UNIFORMS)[number], WebGLUniformLocation | null>;
  readonly #vao: WebGLVertexArrayObject;
  readonly #vbo: WebGLBuffer;

  constructor(gl: WebGL2RenderingContext, kind: 'occluder' | 'shadow') {
    this.program = linkProgram(gl, QUAD_VS, kind === 'occluder' ? OCCLUDER_FS : SHADOW_FS);
    this.u = uniforms(gl, this.program, QUAD_UNIFORMS);
    this.#vao = gl.createVertexArray();
    this.#vbo = gl.createBuffer();
    gl.bindVertexArray(this.#vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#vbo);
    gl.bufferData(gl.ARRAY_BUFFER, Float32Array.of(0, 0, 1, 0, 0, 1, 1, 1), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(this.program, 'a_corner');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  draw(gl: WebGL2RenderingContext, surfaceRect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }, box: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }, set: (u: QuadProgram['u']) => void): void {
    gl.useProgram(this.program);
    gl.uniform4f(this.u.u_rect, surfaceRect.x, surfaceRect.y, surfaceRect.width, surfaceRect.height);
    gl.uniform4f(this.u.u_box, box.x, box.y, box.width, box.height);
    set(this.u);
    gl.bindVertexArray(this.#vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
  }

  isValid(gl: WebGL2RenderingContext): boolean {
    return gl.isProgram(this.program);
  }

  dispose(gl: WebGL2RenderingContext): void {
    if (gl.isContextLost()) return;
    gl.deleteProgram(this.program);
    gl.deleteVertexArray(this.#vao);
    gl.deleteBuffer(this.#vbo);
  }
}

/** 把生效遮挡框写进深度缓冲（深度 0），之后的躯体片元在框内全部被深度测试剔除 */
export function drawOccluders(gl: WebGL2RenderingContext, prog: QuadProgram, surfaceRect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }, occluders: ReadonlyArray<{ readonly rect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }; readonly borderRadius: number }>): void {
  if (occluders.length === 0) return;
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.ALWAYS);
  gl.depthMask(true);
  gl.colorMask(false, false, false, false);
  gl.disable(gl.CULL_FACE);
  for (const o of occluders) {
    const r = Math.max(0, Math.min(o.borderRadius, o.rect.width / 2, o.rect.height / 2));
    prog.draw(gl, surfaceRect, o.rect, (u) => {
      gl.uniform1f(u.u_depth, -1);
      gl.uniform1f(u.u_radius, r);
    });
  }
  gl.colorMask(true, true, true, true);
  gl.depthFunc(gl.LESS);
}
