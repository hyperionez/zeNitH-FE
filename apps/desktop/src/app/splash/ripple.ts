export interface Ripple {
  canvas: HTMLCanvasElement;
  isLost: () => boolean;
  render: (seconds: number) => void;
  dispose: () => void;
}

const vertexSource = `
attribute vec2 a_position;
varying vec2 v_uv;
void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

const fragmentSource = `
precision mediump float;
uniform sampler2D u_plate;
uniform vec2 u_touch;
uniform float u_aspect;
uniform float u_time;
uniform float u_duration;
varying vec2 v_uv;
void main() {
  vec2 delta = v_uv - u_touch;
  delta.x *= u_aspect;
  float radius = length(delta);
  float progress = clamp(u_time / u_duration, 0.0, 1.0);
  float front = u_time * 1.7;
  float reach = smoothstep(front, front - 0.2, radius);
  float calm = (1.0 - progress) * (1.0 - progress);
  float wave = sin(radius * 32.0 - u_time * 22.0) * 0.016 * reach * calm * exp(-radius * 1.6);
  vec2 direction = radius > 0.0001 ? delta / radius : vec2(0.0);
  direction.x /= u_aspect;
  gl_FragColor = texture2D(u_plate, v_uv + direction * wave);
}
`;

function compileShader(
  gl: WebGLRenderingContext,
  type: GLenum,
  source: string,
) {
  const shader = gl.createShader(type);
  if (!shader) {
    return null;
  }
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return gl.getShaderParameter(shader, gl.COMPILE_STATUS) === true
    ? shader
    : null;
}

export function createRipple(
  plate: HTMLCanvasElement,
  touch: { x: number; y: number },
  durationSeconds: number,
): Ripple | null {
  const canvas = document.createElement("canvas");
  canvas.width = plate.width;
  canvas.height = plate.height;
  const gl = canvas.getContext("webgl", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
  });
  if (!gl) {
    return null;
  }
  const loseContext = () =>
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  const vertexShader = compileShader(gl, gl.VERTEX_SHADER, vertexSource);
  const fragmentShader = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  if (!vertexShader || !fragmentShader) {
    loseContext();
    return null;
  }
  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.linkProgram(program);
  if (gl.getProgramParameter(program, gl.LINK_STATUS) !== true) {
    loseContext();
    return null;
  }
  gl.useProgram(program);

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW,
  );
  const position = gl.getAttribLocation(program, "a_position");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, plate);

  gl.uniform1i(gl.getUniformLocation(program, "u_plate"), 0);
  gl.uniform2f(gl.getUniformLocation(program, "u_touch"), touch.x, touch.y);
  gl.uniform1f(
    gl.getUniformLocation(program, "u_aspect"),
    plate.width / plate.height,
  );
  gl.uniform1f(gl.getUniformLocation(program, "u_duration"), durationSeconds);
  const timeLocation = gl.getUniformLocation(program, "u_time");
  gl.viewport(0, 0, canvas.width, canvas.height);

  let lost = false;
  const handleContextLost = () => {
    lost = true;
  };
  canvas.addEventListener("webglcontextlost", handleContextLost);

  return {
    canvas,
    isLost: () => lost || gl.isContextLost(),
    render: (seconds) => {
      if (lost) {
        return;
      }
      gl.uniform1f(timeLocation, seconds);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    },
    dispose: () => {
      canvas.removeEventListener("webglcontextlost", handleContextLost);
      loseContext();
      canvas.remove();
    },
  };
}
