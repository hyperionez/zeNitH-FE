import type { MarkPlate } from "./mark-plate";

export interface SceneTiming {
  waterIn: number;
  touch: number;
  stormPeak: number;
  dissolve: number;
  end: number;
}

export interface WaterScene {
  isLost: () => boolean;
  render: (seconds: number) => void;
  dispose: () => void;
}

const markTouch = { x: 0.5, y: 0.93 };
const backgroundBudget = 110_000;
const cssPixelsPerWaterDot = 30;
const markCellCss = 2;
const horizonRatio = 0.4;
const stride = 5;

const pointsVertexSource = `#version 300 es
precision highp float;
in vec2 a_origin;
in vec3 a_seed;
uniform vec2 u_resolution;
uniform float u_pixelRatio;
uniform float u_time;
uniform vec4 u_timing;
uniform float u_end;
uniform vec2 u_touch;
uniform vec2 u_touchWorld;
uniform vec3 u_ground;
uniform float u_halfWidth;
uniform float u_reach;
uniform vec2 u_cells;
uniform vec4 u_markRect;
uniform sampler2D u_mark;
out vec4 v_colour;
out float v_round;
const vec3 ink = vec3(0.0118, 0.0196, 0.0157);
const vec3 paper = vec3(0.957, 0.969, 0.965);
const vec3 cyan = vec3(0.0039, 0.902, 0.843);
float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x),
    f.y
  );
}
float rings(vec2 p, vec2 source, float since, float wavelength, float speed) {
  if (since <= 0.0) {
    return 0.0;
  }
  float r = length(p - source);
  float front = since * speed;
  float inside = 1.0 - smoothstep(front - wavelength, front, r);
  float packet = mix(0.35, 1.0, smoothstep(front - 5.0 * wavelength, front - wavelength, r));
  return inside * packet * sin((front - r) * 6.2832 / wavelength) * exp(-r / (speed * 0.9));
}
float height(vec2 p, float t, float storm) {
  float swell = 7.0 * sin(p.x * 0.010 + t * 0.9) * sin(p.y * 0.012 - t * 0.7)
    + 4.0 * sin((p.x - p.y) * 0.006 + t * 0.5);
  float since = t - u_timing.y;
  float wave = swell * (1.0 + storm) + 18.0 * rings(p, u_touchWorld, since, 70.0, 1400.0);
  for (int i = 0; i < 3; i++) {
    float k = float(i);
    vec2 source = u_touchWorld + vec2(sin(k * 2.4 + 1.0) * 900.0, cos(k * 1.9 + 0.5) * 700.0);
    wave += storm * 14.0 * rings(p, source, since - 0.15 * (k + 1.0), 55.0 + 12.0 * k, 1100.0);
  }
  return wave + storm * 24.0 * (noise(p * 0.014 + vec2(t * 1.7, -t * 1.3)) - 0.5);
}
void main() {
  float kind = a_seed.z;
  vec2 position = a_origin;
  vec3 rgb = ink;
  float alpha = 1.0;
  float size = u_cells.x;
  float roundness = 0.0;
  vec4 texel = vec4(0.0);
  if (kind > 1.5) {
    float depth = a_origin.y;
    float storm = smoothstep(u_timing.y, u_timing.z, u_time);
    float h = height(vec2(a_origin.x * u_halfWidth / depth, u_ground.z / depth), u_time, storm);
    position = vec2(u_touch.x + a_origin.x * u_halfWidth, u_ground.x + depth * (u_ground.y - h));
    vec2 near = (position - u_touch) / vec2(240.0, 70.0);
    float glow = exp(-dot(near, near));
    float spread = clamp(length(position - u_touch) / u_reach, 0.0, 1.0);
    float appear = smoothstep(0.0, 0.3, u_time - u_timing.x - 0.3 * spread);
    rgb = mix(paper, cyan, 0.7 * glow);
    alpha = (0.14 + 0.4 * a_seed.x) * clamp(0.6 + h / 24.0, 0.25, 1.3)
      * smoothstep(0.0, 0.1, depth) * appear * (1.0 + 0.6 * glow);
    size = (0.8 + 2.2 * depth) * (0.75 + 0.5 * a_seed.y) * u_pixelRatio;
    roundness = 1.0;
  } else if (kind > 0.5) {
    texel = textureLod(u_mark, (a_origin - u_markRect.xy) / u_markRect.zw, 0.0);
    size = u_cells.y;
    if (texel.a < 0.02) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
  }
  float span = u_end - u_timing.w;
  float delay = u_timing.w + span * (
    0.33 * clamp(length(position - u_touch) / u_reach, 0.0, 1.0)
    + 0.14 * noise(position * 0.012 + 7.0)
    + 0.08 * a_seed.y
  );
  float age = clamp((u_time - delay) / (span * (0.27 + 0.18 * a_seed.x)), 0.0, 1.0);
  if (age > 0.0) {
    vec2 field = position * 0.006 + vec2(0.0, u_time * 0.5);
    float n = noise(field);
    vec2 curl = vec2(noise(field + vec2(0.0, 0.1)) - n, n - noise(field + vec2(0.1, 0.0))) * 10.0;
    vec2 away = normalize(position - u_touch + vec2(0.001));
    float travel = age * (0.35 + 0.65 * age);
    position += (away * (40.0 + 140.0 * a_seed.x) + vec2(0.0, -50.0 - 150.0 * a_seed.y) + curl * 90.0) * travel;
    alpha *= 1.0 - age;
    size *= 1.0 - 0.5 * age;
    roundness = max(roundness, smoothstep(0.0, 0.25, age));
  }
  alpha = min(alpha, 1.0);
  v_colour = kind > 0.5 && kind < 1.5 ? texel * alpha : vec4(rgb * alpha, alpha);
  v_round = roundness;
  gl_PointSize = size;
  gl_Position = vec4((position / u_resolution * 2.0 - 1.0) * vec2(1.0, -1.0), 0.0, 1.0);
}
`;

const pointsFragmentSource = `#version 300 es
precision mediump float;
in vec4 v_colour;
in float v_round;
out vec4 colour;
void main() {
  if (length(gl_PointCoord - 0.5) > mix(0.75, 0.5, v_round)) {
    discard;
  }
  colour = v_colour;
}
`;

const markVertexSource = `#version 300 es
precision highp float;
in vec2 a_corner;
uniform vec2 u_resolution;
uniform vec4 u_markRect;
uniform float u_base;
uniform float u_mirror;
out vec2 v_uv;
void main() {
  v_uv = a_corner;
  vec2 position = u_markRect.xy + a_corner * u_markRect.zw;
  position.y = mix(position.y, 2.0 * u_base - position.y, u_mirror);
  gl_Position = vec4((position / u_resolution * 2.0 - 1.0) * vec2(1.0, -1.0), 0.0, 1.0);
}
`;

const markFragmentSource = `#version 300 es
precision highp float;
uniform sampler2D u_mark;
uniform vec2 u_touchUv;
uniform float u_aspect;
uniform float u_since;
uniform float u_storm;
uniform float u_time;
uniform float u_mirror;
uniform float u_opacity;
in vec2 v_uv;
out vec4 colour;
void main() {
  if (u_mirror > 0.5 && v_uv.y > u_touchUv.y) {
    discard;
  }
  vec2 delta = v_uv - u_touchUv;
  delta.x *= u_aspect;
  float r = length(delta);
  float front = u_since * 1.7;
  float reach = step(0.0, u_since) * (1.0 - smoothstep(front - 0.2, front, r));
  float wave = sin(r * 32.0 - u_since * 22.0) * reach * exp(-r * 1.6) * (0.012 + 0.022 * u_storm);
  vec2 direction = r > 0.0001 ? delta / r : vec2(0.0);
  direction.x /= u_aspect;
  vec2 shake = u_storm * vec2(0.006 * sin(u_time * 61.0 + v_uv.y * 9.0), 0.004 * sin(u_time * 47.0 + v_uv.x * 7.0));
  vec2 ripple = u_mirror * vec2(0.012 * (1.0 + 2.0 * u_storm) * sin(v_uv.y * 70.0 - u_time * 5.0), 0.0);
  float fade = mix(1.0, 0.24 * smoothstep(u_touchUv.y - 0.45, u_touchUv.y, v_uv.y), u_mirror);
  colour = texture(u_mark, v_uv + direction * wave + shake + ripple) * fade * u_opacity;
}
`;

function smoothstep(from: number, to: number, value: number) {
  const x = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return x * x * (3 - 2 * x);
}

function linkProgram(
  gl: WebGL2RenderingContext,
  vertexSource: string,
  fragmentSource: string,
) {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertexSource],
    [gl.FRAGMENT_SHADER, fragmentSource],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) {
      return null;
    }
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  return gl.getProgramParameter(program, gl.LINK_STATUS) === true
    ? program
    : null;
}

export function createWaterScene(
  canvas: HTMLCanvasElement,
  plate: MarkPlate,
  pixelRatio: number,
  timing: SceneTiming,
): WaterScene | null {
  const gl = canvas.getContext("webgl2", {
    antialias: false,
    depth: false,
    stencil: false,
  });
  if (!gl) {
    return null;
  }
  const loseContext = () =>
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  const points = linkProgram(gl, pointsVertexSource, pointsFragmentSource);
  const mark = linkProgram(gl, markVertexSource, markFragmentSource);
  if (!points || !mark) {
    loseContext();
    return null;
  }

  const width = window.innerWidth;
  const height = window.innerHeight;
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
  const markRect = [
    plate.left / pixelRatio,
    plate.top / pixelRatio,
    plate.canvas.width / pixelRatio,
    plate.canvas.height / pixelRatio,
  ];
  const touch = {
    x: (plate.left + plate.margin + plate.markWidth * markTouch.x) / pixelRatio,
    y: (plate.top + plate.margin + plate.markHeight * markTouch.y) / pixelRatio,
  };
  const horizon = height * horizonRatio;
  const span = height - horizon;
  const depthScale = span * 0.8;
  const touchDepth = Math.max(0.05, (touch.y - horizon) / span);
  const reach = Math.max(
    Math.hypot(touch.x, touch.y),
    Math.hypot(width - touch.x, touch.y),
    Math.hypot(touch.x, height - touch.y),
    Math.hypot(width - touch.x, height - touch.y),
  );
  const cell = Math.round(
    Math.min(4, Math.max(2, Math.sqrt((width * height) / backgroundBudget))) *
      pixelRatio,
  );
  const markCell = Math.max(1, Math.round(markCellCss * pixelRatio));

  const columns = Math.ceil(canvas.width / cell);
  const rows = Math.ceil(canvas.height / cell);
  const markColumns = Math.ceil(plate.markWidth / markCell);
  const markRows = Math.ceil(plate.markHeight / markCell);
  const backgroundCount = columns * rows;
  const waterCount = Math.round((width * height) / cssPixelsPerWaterDot);
  const markCount = markColumns * markRows;
  const data = new Float32Array(
    (backgroundCount + waterCount + markCount) * stride,
  );
  let offset = 0;
  const add = (x: number, y: number, kind: number) => {
    data[offset] = x;
    data[offset + 1] = y;
    data[offset + 2] = Math.random();
    data[offset + 3] = Math.random();
    data[offset + 4] = kind;
    offset += stride;
  };
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      add(
        ((column + 0.5) * cell) / pixelRatio,
        ((row + 0.5) * cell) / pixelRatio,
        0,
      );
    }
  }
  for (let dot = 0; dot < waterCount; dot += 1) {
    add(Math.random() * 2 - 1, 0.02 + 0.98 * Math.random() ** 1.4, 2);
  }
  for (let row = 0; row < markRows; row += 1) {
    for (let column = 0; column < markColumns; column += 1) {
      add(
        (plate.left + plate.margin + (column + 0.5) * markCell) / pixelRatio,
        (plate.top + plate.margin + (row + 0.5) * markCell) / pixelRatio,
        1,
      );
    }
  }

  const pointsArray = gl.createVertexArray();
  gl.bindVertexArray(pointsArray);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  const origin = gl.getAttribLocation(points, "a_origin");
  const seed = gl.getAttribLocation(points, "a_seed");
  gl.enableVertexAttribArray(origin);
  gl.vertexAttribPointer(origin, 2, gl.FLOAT, false, stride * 4, 0);
  gl.enableVertexAttribArray(seed);
  gl.vertexAttribPointer(seed, 3, gl.FLOAT, false, stride * 4, 8);

  const markArray = gl.createVertexArray();
  gl.bindVertexArray(markArray);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]),
    gl.STATIC_DRAW,
  );
  const corner = gl.getAttribLocation(mark, "a_corner");
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    plate.canvas,
  );

  const uniform = (program: WebGLProgram, name: string) => {
    const location = gl.getUniformLocation(program, name);
    return (...values: number[]) => {
      switch (values.length) {
        case 1:
          gl.uniform1fv(location, values);
          break;
        case 2:
          gl.uniform2fv(location, values);
          break;
        case 3:
          gl.uniform3fv(location, values);
          break;
        default:
          gl.uniform4fv(location, values);
      }
    };
  };

  gl.useProgram(points);
  uniform(points, "u_resolution")(width, height);
  uniform(points, "u_pixelRatio")(pixelRatio);
  uniform(points, "u_timing")(
    timing.waterIn,
    timing.touch,
    timing.stormPeak,
    timing.dissolve,
  );
  uniform(points, "u_end")(timing.end);
  uniform(points, "u_touch")(touch.x, touch.y);
  uniform(points, "u_touchWorld")(0, depthScale / touchDepth);
  uniform(points, "u_ground")(horizon, span, depthScale);
  uniform(points, "u_halfWidth")(Math.max(touch.x, width - touch.x) * 1.05);
  uniform(points, "u_reach")(reach);
  uniform(points, "u_cells")(cell, markCell);
  uniform(points, "u_markRect")(...markRect);
  const setPointsTime = uniform(points, "u_time");

  gl.useProgram(mark);
  uniform(mark, "u_resolution")(width, height);
  uniform(mark, "u_markRect")(...markRect);
  uniform(mark, "u_base")(touch.y);
  uniform(mark, "u_touchUv")(
    (plate.margin + plate.markWidth * markTouch.x) / plate.canvas.width,
    (plate.margin + plate.markHeight * markTouch.y) / plate.canvas.height,
  );
  uniform(mark, "u_aspect")(plate.canvas.width / plate.canvas.height);
  const setMarkTime = uniform(mark, "u_time");
  const setSince = uniform(mark, "u_since");
  const setStorm = uniform(mark, "u_storm");
  const setMirror = uniform(mark, "u_mirror");
  const setOpacity = uniform(mark, "u_opacity");

  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);

  let lost = false;
  const handleContextLost = () => {
    lost = true;
  };
  canvas.addEventListener("webglcontextlost", handleContextLost);

  const drawPoints = (seconds: number, first: number, count: number) => {
    gl.useProgram(points);
    gl.bindVertexArray(pointsArray);
    setPointsTime(seconds);
    gl.drawArrays(gl.POINTS, first, count);
  };
  const drawMark = (seconds: number, mirror: number, opacity: number) => {
    gl.useProgram(mark);
    gl.bindVertexArray(markArray);
    setMarkTime(seconds);
    setSince(seconds - timing.touch);
    setStorm(smoothstep(timing.touch, timing.stormPeak, seconds));
    setMirror(mirror);
    setOpacity(opacity);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  };

  return {
    isLost: () => lost || gl.isContextLost(),
    render: (seconds) => {
      if (lost) {
        return;
      }
      gl.clear(gl.COLOR_BUFFER_BIT);
      const surfaced = smoothstep(timing.waterIn, timing.touch, seconds);
      if (seconds < timing.dissolve) {
        drawMark(seconds, 1, surfaced);
        drawPoints(seconds, backgroundCount, waterCount);
        drawMark(seconds, 0, 1);
        return;
      }
      const sinking = smoothstep(
        timing.dissolve,
        timing.dissolve + 0.35,
        seconds,
      );
      drawPoints(seconds, 0, backgroundCount);
      drawMark(seconds, 1, surfaced * (1 - sinking));
      drawPoints(seconds, backgroundCount, waterCount + markCount);
    },
    dispose: () => {
      canvas.removeEventListener("webglcontextlost", handleContextLost);
      loseContext();
    },
  };
}
