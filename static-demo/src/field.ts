import { type CustomLayerInterface, type Map as GLMap, MercatorCoordinate } from 'maplibre-gl';
import type { Problem } from './api';
import type { Kind, Moment } from './moment';

/** Which part of the picture shows the earlier observation. x, y and r are CSS pixels of the map. */
export type Split = { x: number } | { x: number; y: number; r: number } | null;
export interface Mark {
  id: string; name: string; lon: number; lat: number;
  m: Moment;
  /** The earlier observation, when two are compared. */
  was?: Moment;
  /** 1 is normal. Lower steps back, so that a chosen group stands out. */
  weight?: number;
}

const KIND: Record<Kind, number> = { available: 0, empty: 1, full: 2, closed: 3, stale: 4, missing: 5 };
/** Metres of height for one dock. The whole gauge is the station's docks, the lit part is what can be used now. */
export const DOCK_M = 8;
const FLOATS = 9; // x y | kind lit docks | kind lit docks | weight

const VERTEX = `#version 300 es
precision highp float;
uniform mat4 u_matrix; uniform vec2 u_view; uniform float u_metre, u_near, u_px, u_disc, u_half; uniform int u_pass;
layout(location=0) in vec2 a_corner; layout(location=1) in vec2 a_at; layout(location=2) in vec3 a_was; layout(location=3) in vec3 a_now; layout(location=4) in float a_weight;
out vec2 v_p; out vec2 v_top; flat out vec3 v_was; flat out vec3 v_now; flat out float v_weight; flat out float v_half;
void main() {
  vec4 base = u_matrix * vec4(a_at, 0., 1.);
  if (base.w <= 0.) { gl_Position = vec4(2., 2., 2., 1.); return; }
  float near = u_near / base.w;            // 1 at the middle of the picture, less further away
  vec2 foot = base.xy / base.w * u_view * .5;
  v_was = a_was; v_now = a_now; v_weight = a_weight;
  if (u_pass == 0) {                       // a mark lying on the map
    v_half = u_disc;
    float r = v_half * 1.7 + 3. * u_px;
    v_p = a_corner * r; v_top = vec2(0.);
    vec2 at = foot + v_p;
    gl_Position = vec4(at / (u_view * .5) * base.w, base.z, base.w);
  } else {                                 // a gauge standing on it
    v_half = max(1.1 * u_px, u_half * near);
    float docks = max(a_was.z, a_now.z);
    vec2 up = vec2(0.);
    vec4 top = u_matrix * vec4(a_at, u_metre * max(docks, 6.), 1.);
    if (top.w > 0.) up = top.xy / top.w * u_view * .5 - foot;
    float tall = max(length(up), 1.);
    vec2 dir = up / tall, side = vec2(dir.y, -dir.x);
    float pad = 4. * u_px, along = mix(-pad, tall + pad, a_corner.y * .5 + .5);
    v_p = vec2(a_corner.x * (v_half + pad), along); v_top = vec2(tall, docks);
    vec2 at = foot + side * v_p.x + dir * along;
    gl_Position = vec4(at / (u_view * .5) * base.w, base.z, base.w);
  }
}`;

const FRAGMENT = `#version 300 es
precision highp float; precision highp int;
uniform vec3 u_split; uniform float u_px, u_alpha; uniform int u_pass, u_mode, u_docks;
uniform vec3 u_ok, u_alert, u_mute, u_dark, u_shade;
in vec2 v_p; in vec2 v_top; flat in vec3 v_was; flat in vec3 v_now; flat in float v_weight; flat in float v_half;
out vec4 colour;
float cover(float d) { return clamp(.5 - d / u_px, 0., 1.); }  // d: signed distance in pixels
vec4 over(vec4 a, vec4 b) { return a + b * (1. - a.a); }       // both premultiplied
vec4 ink(vec3 c, float a) { return vec4(c * a, a); }
float box(vec2 p, vec2 b) { vec2 q = abs(p) - b; return length(max(q, 0.)) + min(max(q.x, q.y), 0.); }

// A station that is usable now but had nothing at the other moment, or the reverse, carries a faint ring in the colour of a shortage.
// It shows on both sides of the line, so what changed never depends on where the line stands.
bool echo(vec3 s, vec3 other) { int k = int(s.x + .5), lack = u_docks == 1 ? 2 : 1; return u_mode != 0 && k < 3 && k != lack && int(other.x + .5) == lack; }

vec4 mark(vec2 p, vec3 s, float u) {
  int kind = int(s.x + .5);
  bool lack = kind == (u_docks == 1 ? 2 : 1);
  vec3 tone = lack ? u_alert : u_ok;
  float r = length(p);
  if (kind == 0) { float R = u * (.5 + .5 * sqrt(clamp(s.y / 24., .03, 1.))); return over(ink(tone, cover(r - R)), ink(u_dark, .85 * cover(r - R - u_px))); }
  if (lack) { float R = u * 1.12, w = u * .3; return over(ink(tone, cover(abs(r - R) - w)), ink(u_dark, .9 * cover(r - R - w - u_px))); }
  if (kind == 1 || kind == 2) { float b = u * .8; return over(ink(tone, cover(box(p, vec2(b)))), ink(u_dark, .85 * cover(box(p, vec2(b)) - u_px))); }
  if (kind == 3) { vec2 q = vec2(p.x + p.y, p.x - p.y) * .7071; float d = min(box(q, vec2(u * .75, u * .14)), box(q, vec2(u * .14, u * .75))); return ink(u_mute, cover(d)); }
  if (kind == 4) { float ring = abs(r - u * .62) - u * .1; float half_ = max(r - u * .62, p.x); return ink(u_mute, max(cover(ring), cover(half_))); }
  float a = atan(p.y, p.x), dash = step(.5, fract(a * 6. / 6.2832));
  return ink(u_mute, cover(abs(r - u * .56) - u * .11) * dash);
}

vec4 gauge(vec2 p, vec3 s, float tall, float docks, float w) {
  int kind = int(s.x + .5);
  bool lack = kind == (u_docks == 1 ? 2 : 1);
  if (kind == 5) { float d = max(abs(p.x) - max(.5 * u_px, w * .3), abs(p.y - tall * .5) - tall * .5); return ink(u_mute, .75 * cover(d) * step(.5, fract(p.y / (5. * u_px)))); }
  float h = tall * s.z / max(docks, 1.);
  if (kind == 3) { float d = max(abs(p.x) - max(.5 * u_px, w * .25), abs(p.y - h * .5) - h * .5), bar = max(abs(p.x) - w, abs(p.y - h) - max(.7 * u_px, w * .25)); return ink(u_mute, .8 * cover(min(d, bar))); }
  if (kind == 4) { float d = max(abs(p.x) - w * .8, abs(p.y - h * .5) - h * .5); return ink(u_mute, .8 * max(cover(max(d, p.x)), cover(abs(d + .6 * u_px) - .6 * u_px))); }
  float d = max(abs(p.x) - w, abs(p.y - h * .5) - h * .5), body = cover(d);
  float t = min(u_px * 1.1, w * .7), frame = body * cover(-d - t);  // the outline: every dock there is
  frame = body - frame;
  vec3 side = p.x > 0. ? u_shade : vec3(1.);                        // two faces, so it reads as a solid
  if (lack) return over(ink(u_alert, frame), ink(u_alert * .34, .8 * body));
  float lit = h * s.y / max(s.z, 1.), fill = body * cover(p.y - lit);
  float step_ = h / max(s.z, 1.), notch = step_ > 4.5 * u_px ? 1. - .38 * cover(abs(fract(p.y / step_ + .5) - .5) * step_ - .5 * u_px) : 1.;
  return over(ink(u_ok * side * notch, fill), over(ink(u_ok * .7, frame * .85), ink(u_dark, .62 * body)));
}

void main() {
  bool was = u_mode == 1 ? gl_FragCoord.x < u_split.x : u_mode == 2 ? distance(gl_FragCoord.xy, u_split.xy) < u_split.z : false;
  vec3 s = was ? v_was : v_now;
  vec4 c = u_pass == 0 ? mark(v_p, s, v_half) : gauge(v_p, s, v_top.x, v_top.y, v_half);
  if (echo(s, was ? v_now : v_was)) {
    float d = u_pass == 0 ? abs(length(v_p) - v_half * 1.42) - max(.6 * u_px, v_half * .11) : abs(max(abs(v_p.x) - v_half, abs(v_p.y - v_top.x * .5) - v_top.x * .5) - 2. * u_px) - .7 * u_px;
    c = over(c, ink(u_alert, .88 * cover(d)));
  }
  c *= u_alpha * v_weight;
  if (c.a < .02) discard;
  colour = c;
}`;

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** CSS pixels. A mark grows with the map, so that the whole city stays legible from far and a street from near. */
export const discAt = (zoom: number) => Math.min(12, 2.2 * 2 ** ((zoom - 10.6) * 0.55));
const halfAt = (zoom: number) => Math.min(9, 3 * 2 ** ((zoom - 13) * 0.6));

export interface Field { layer: CustomLayerInterface; show(marks: Mark[], problem: Problem): void; split(s: Split): void; /** Whether a point lies on the side of the earlier moment. */ early(x: number): boolean; near(x: number, y: number): Mark | null; spot(m: Mark): { x: number; y: number }; horizon(): number }

/** Every station in one draw call, holding two observations each. The split decides per pixel which one is seen, so moving it costs no data work. */
export function stationField(map: GLMap, tones: { ok: string; alert: string; mute: string; halo: string }): Field {
  const origin = MercatorCoordinate.fromLngLat([2.35, 48.86]);
  let gl: WebGL2RenderingContext, program: WebGLProgram, vao: WebGLVertexArrayObject, buffer: WebGLBuffer;
  const at: Record<string, WebGLUniformLocation | null> = {};
  let marks: Mark[] = [], xy = new Float64Array(0), docks = false, split: Split = null, stale = true, sorted = NaN;
  const m = new Float64Array(16);
  const metre = origin.meterInMercatorCoordinateUnits();

  /** Fewer stations leave room for larger marks, and a comparison needs them larger, for the rings. */
  const size = (zoom: number) => discAt(zoom) * Math.max(0.9, Math.min(1.35, (900 / (marks.length || 900)) ** 0.4)) * (split ? 1.2 : 1);
  const row = (x: Moment | undefined): [number, number, number] => (!x ? [KIND.missing, 0, 0] : [KIND[x.kind], (docks ? x.docks : x.bikes) ?? 0, (x.bikes ?? 0) + (x.docks ?? 0)]);
  const upload = () => {
    // Far stations first, so near ones cover them. The order only depends on where the camera looks.
    const turn = (map.getBearing() * Math.PI) / 180, sx = Math.sin(turn), sy = -Math.cos(turn);
    const order = marks.map((s, i) => [s.weight === undefined || s.weight >= 1 ? 1 : 0, xy[2 * i]! * sx + xy[2 * i + 1]! * sy, i] as const).sort((a, b) => a[0] - b[0] || b[1] - a[1]);
    const data = new Float32Array(marks.length * FLOATS);
    order.forEach(([, , i], k) => { const s = marks[i]!; data.set([xy[2 * i]!, xy[2 * i + 1]!, ...row(s.was), ...row(s.m), s.weight ?? 1], k * FLOATS); });
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    stale = false; sorted = map.getBearing();
  };
  const room = () => { const { clientWidth: w, clientHeight: h } = map.getCanvas(); return [w, h] as const; };
  const project = (x: number, y: number, z: number, [wide, high]: readonly [number, number] = room()) => {
    const w = m[3]! * x + m[7]! * y + m[11]! * z + m[15]!;
    return { x: ((m[0]! * x + m[4]! * y + m[8]! * z + m[12]!) / w * 0.5 + 0.5) * wide, y: (0.5 - (m[1]! * x + m[5]! * y + m[9]! * z + m[13]!) / w * 0.5) * high, w };
  };
  const tall = (s: Mark) => Math.max(6, ...[s.m, s.was].map((x) => (x?.bikes ?? 0) + (x?.docks ?? 0)));

  const layer: CustomLayerInterface = {
    id: 'stations', type: 'custom', renderingMode: '3d',
    onAdd(_, context) {
      gl = context;
      const make = (type: number, source: string) => {
        const s = gl.createShader(type)!; gl.shaderSource(s, source); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
        return s;
      };
      program = gl.createProgram();
      gl.attachShader(program, make(gl.VERTEX_SHADER, VERTEX)); gl.attachShader(program, make(gl.FRAGMENT_SHADER, FRAGMENT)); gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(program) ?? 'program');
      for (const u of ['matrix', 'view', 'metre', 'near', 'px', 'disc', 'half', 'pass', 'split', 'alpha', 'mode', 'docks', 'ok', 'alert', 'mute', 'dark', 'shade']) at[u] = gl.getUniformLocation(program, `u_${u}`);
      vao = gl.createVertexArray(); buffer = gl.createBuffer();
      const corners = gl.createBuffer();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, corners); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      [[1, 2, 0], [2, 3, 2], [3, 3, 5], [4, 1, 8]].forEach(([i, n, from]) => { gl.enableVertexAttribArray(i!); gl.vertexAttribPointer(i!, n!, gl.FLOAT, false, FLOATS * 4, from! * 4); gl.vertexAttribDivisor(i!, 1); });
      gl.bindVertexArray(null);
    },
    render(_, args) {
      // Positions are stored from the centre of Paris: a 32-bit number is too coarse for a street anywhere on Earth.
      const w = args.defaultProjectionData.mainMatrix;
      for (let i = 0; i < 16; i++) m[i] = i < 12 ? w[i]! : w[i - 12]! * origin.x + w[i - 8]! * origin.y + w[i]!;
      if (!marks.length) return;
      if (stale || Math.abs(sorted - map.getBearing()) > 4) upload();
      const c = map.getCanvas(), px = c.width / c.clientWidth, pitch = map.getPitch(), zoom = map.getZoom();
      gl.useProgram(program); gl.bindVertexArray(vao);
      gl.uniformMatrix4fv(at.matrix!, false, m);
      gl.uniform2f(at.view!, c.width, c.height);
      gl.uniform1f(at.metre!, metre * DOCK_M); gl.uniform1f(at.px!, px);
      gl.uniform1f(at.near!, 0.5 / Math.tan(args.fov / 2) * c.clientHeight);
      gl.uniform1f(at.disc!, size(zoom) * px); gl.uniform1f(at.half!, halfAt(zoom) * (split ? 1.35 : 1) * px);
      gl.uniform1i(at.docks!, docks ? 1 : 0);
      gl.uniform1i(at.mode!, !split ? 0 : 'r' in split ? 2 : 1);
      if (split) gl.uniform3f(at.split!, split.x * px, 'r' in split ? c.height - split.y * px : 0, 'r' in split ? split.r * px : 0);
      gl.uniform3fv(at.ok!, rgb(tones.ok)); gl.uniform3fv(at.alert!, rgb(tones.alert)); gl.uniform3fv(at.mute!, rgb(tones.mute)); gl.uniform3fv(at.dark!, rgb(tones.halo)); gl.uniform3f(at.shade!, 0.7, 0.74, 0.7);
      const flat = 1 - smooth(8, 26, pitch), stand = smooth(14, 34, pitch);
      for (const [pass, alpha] of [[0, flat], [1, stand]] as const) {
        if (alpha <= 0) continue;
        // Marks lie on the ground and must not hide each other; gauges are solids and do.
        if (pass === 0) gl.disable(gl.DEPTH_TEST); else gl.enable(gl.DEPTH_TEST);
        gl.uniform1i(at.pass!, pass); gl.uniform1f(at.alpha!, alpha);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, marks.length);
      }
      gl.bindVertexArray(null);
    },
    onRemove() { gl.deleteProgram(program); gl.deleteBuffer(buffer); gl.deleteVertexArray(vao); },
  };

  return {
    layer,
    show(next, problem) {
      if (next.length !== marks.length || next.some((s, i) => s.id !== marks[i]!.id)) {
        xy = new Float64Array(next.length * 2);
        next.forEach((s, i) => { const c = MercatorCoordinate.fromLngLat([s.lon, s.lat]); xy[2 * i] = c.x - origin.x; xy[2 * i + 1] = c.y - origin.y; });
      }
      marks = next; docks = problem === 'docks'; stale = true;
      map.triggerRepaint();
    },
    split(s) { split = s; map.triggerRepaint(); },
    early: (x) => !!split && !('r' in split) && x < split.x,
    near(x, y) {
      const up = map.getPitch() > 20, reach = Math.max(9, size(map.getZoom()) + 3), box = room();
      let best: Mark | null = null, least = reach;
      marks.forEach((s, i) => {
        if ((s.weight ?? 1) < 0.2) return;
        const a = project(xy[2 * i]!, xy[2 * i + 1]!, 0, box);
        if (a.w <= 0 || Math.abs(a.x - x) > 60) return;
        let [px, py] = [a.x, a.y];
        if (up) { // the nearest point of the gauge, from its foot to its top
          const b = project(xy[2 * i]!, xy[2 * i + 1]!, metre * DOCK_M * tall(s), box), [dx, dy] = [b.x - a.x, b.y - a.y];
          const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
          px += t * dx; py += t * dy;
        }
        const far = Math.hypot(px - x, py - y);
        if (far < least) { least = far; best = s; }
      });
      return best;
    },
    horizon() { // the vanishing line of the ground, straight ahead
      const turn = (map.getBearing() * Math.PI) / 180, dx = Math.sin(turn), dy = -Math.cos(turn);
      return (0.5 - ((m[1]! * dx + m[5]! * dy) / (m[3]! * dx + m[7]! * dy)) * 0.5) * map.getCanvas().clientHeight;
    },
    spot(s) { const i = marks.indexOf(s); return project(xy[2 * i]!, xy[2 * i + 1]!, map.getPitch() > 20 ? metre * DOCK_M * tall(s) : 0); },
  };
}
