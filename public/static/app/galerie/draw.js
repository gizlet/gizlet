// Pocket Museum renderer, adapted for Explore. See museum/platforms/ORIGIN.txt.
// One orthographic stage, with a little perspective local to each console.
const vertex = `
  attribute vec3 p, n;
  attribute vec4 tint;
  uniform mat3 pose;
  uniform vec2 px, center;
  uniform float scale;
  varying mediump vec3 normal, pos;
  varying mediump vec4 base;
  void main() {
    vec3 q = pose * (p / 12000.0);
    float d = 1.0 - q.z * .088;
    gl_Position = vec4((center * d + q.xy * scale) * px, -q.z * .28, d);
    normal = pose * n;
    pos = q;
    base = tint;
  }`;

const fragment = `
  precision mediump float;
  varying mediump vec3 normal, pos;
  varying mediump vec4 base;
  uniform float power, night;
  void main() {
    vec3 N = normalize(normal);
    vec3 V = normalize(vec3(-pos.xy * .088, 1.0));
    vec3 L = normalize(vec3(-.46, .84, .66));
    float glass = step(.82, base.a);
    float diff = max(0.0, dot(N, L));
    float rim = pow(1.0 - clamp(dot(N, V), 0., 1.), 3.0);
    float shine = pow(max(0.0, dot(N, normalize(V+L))), 26. + base.a * 47.);
    float side = pow(max(0., dot(N, normalize(vec3(.79, .4, .56)))), 14.);
    vec3 color = base.rgb * (.665 + N.y * .14 + diff * .52 + N.z * .09);
    color += vec3(.055, .084, .14) * max(N.x, 0.0);
    color += shine * (.25 + .19 * base.a) + vec3(.4, .62, .98) * side * .25;
    color += rim * vec3(.09, .135, .23) + pow(max(0., N.y), 8.) * vec3(.11, .1, .076);
    float reflection = 1. - smoothstep(.0, .21, abs(pos.x + pos.y * .55 + N.x * 2.4 + .98));
    color = mix(color, base.rgb * (1.02 + .12 * night) + vec3(.12, .17, .22) * reflection + shine * .26, glass);
    gl_FragColor = vec4(color * power, 1.);
  }`;

export function rotation(pitch, yaw, roll) {
  const x = Math.cos(pitch), y = Math.sin(pitch);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const k = Math.cos(roll), l = Math.sin(roll);
  return [
    c * k - y * s * l, c * l + y * s * k, -x * s,
    -x * l, x * k, y,
    s * k + y * c * l, s * l - y * c * k, x * c,
  ];
}

export function unpack(raw) {
  const view = new DataView(raw);
  const count = view.getUint32(0, true);
  const length = view.getUint32(4, true);
  if (!count || count > 65535 || !length || length % 3 || 8 + count * 16 + length * 2 !== raw.byteLength) {
    throw Error("Invalid platform mesh");
  }
  const indices = new Uint16Array(raw, 8 + count * 16, length);
  if (indices.some((index) => index >= count)) throw Error("Invalid platform index");
  const vertices = new Uint8Array(raw, 8, count * 16);
  const points = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    for (let axis = 0; axis < 3; axis++) {
      points[i * 3 + axis] = view.getInt16(8 + i * 16 + axis * 2, true) / 12000;
    }
  }
  return { vertices, indices, points };
}

// Bound the projected silhouette so handhelds and low, wide consoles share a baseline.
export function project({ points }, pose) {
  let left = Infinity, right = -Infinity, top = -Infinity, bottom = Infinity;
  for (let i = 0; i < points.length; i += 3) {
    const x = points[i], y = points[i + 1], z = points[i + 2];
    const depth = pose[2] * x + pose[5] * y + pose[8] * z;
    const factor = 1 / (1 - depth * .088);
    const px = (pose[0] * x + pose[3] * y + pose[6] * z) * factor;
    const py = (pose[1] * x + pose[4] * y + pose[7] * z) * factor;
    left = Math.min(left, px);
    right = Math.max(right, px);
    bottom = Math.min(bottom, py);
    top = Math.max(top, py);
  }
  return { w: right - left, h: top - bottom, x: (right + left) / 2, y: (top + bottom) / 2, bottom };
}

function resize(canvas, width, height, ratio) {
  const w = Math.round(width * ratio), h = Math.round(height * ratio);
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
}

function webgl(canvas, gl) {
  canvas.dataset.renderer = "webgl";
  const program = gl.createProgram();
  const buffers = new Map();
  for (const [source, type] of [[vertex, gl.VERTEX_SHADER], [fragment, gl.FRAGMENT_SHADER]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const uniforms = {}, attributes = {};
  for (const name of ["px", "center", "pose", "scale", "power", "night"]) {
    uniforms[name] = gl.getUniformLocation(program, name);
  }
  for (const name of ["p", "n", "tint"]) {
    attributes[name] = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(attributes[name]);
  }
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.CULL_FACE);
  gl.clearColor(0, 0, 0, 0);
  let midX, midY;
  return {
    gpu: true,
    begin(width, height) {
      midX = width / 2;
      midY = height / 2;
      resize(canvas, width, height, Math.min(2.25, Math.max(1.6, devicePixelRatio)));
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform2f(uniforms.px, 1 / midX, 1 / midY);
    },
    draw(mesh, x, y, scale, pose, power, night) {
      if (!buffers.has(mesh)) {
        const vertices = gl.createBuffer(), indices = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
        gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
        buffers.set(mesh, { vertices, indices });
      }
      const pair = buffers.get(mesh);
      gl.bindBuffer(gl.ARRAY_BUFFER, pair.vertices);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, pair.indices);
      gl.vertexAttribPointer(attributes.p, 3, gl.SHORT, false, 16, 0);
      gl.vertexAttribPointer(attributes.n, 3, gl.BYTE, true, 16, 6);
      gl.vertexAttribPointer(attributes.tint, 4, gl.UNSIGNED_BYTE, true, 16, 9);
      gl.uniformMatrix3fv(uniforms.pose, false, pose);
      gl.uniform1f(uniforms.scale, scale);
      gl.uniform1f(uniforms.power, power);
      gl.uniform1f(uniforms.night, night ? 1 : 0);
      gl.uniform2f(uniforms.center, x - midX, midY - y);
      gl.drawElements(gl.TRIANGLES, mesh.indices.length, gl.UNSIGNED_SHORT, 0);
    },
    dispose() {
      for (const pair of buffers.values()) {
        gl.deleteBuffer(pair.vertices);
        gl.deleteBuffer(pair.indices);
      }
      buffers.clear();
      gl.deleteProgram(program);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}

// The same indexed geometry and reverse sides on devices without WebGL. Rasterize
// only the projected rectangle of a model, then reuse that image until its pose changes.
function raster(mesh, pose, scale, power, image, originX, originY) {
  const { points, vertices, indices } = mesh;
  const { data, width, height } = image;
  const depth = new Float32Array(width * height).fill(-10);
  const normals = new Int8Array(vertices.buffer, vertices.byteOffset, vertices.length);
  const projected = new Float32Array(points.length * 2);
  for (let i = 0, j = 0, k = 0; i < points.length; i += 3, j += 6, k += 16) {
    const x = points[i], y = points[i + 1], z = points[i + 2];
    const distance = pose[2] * x + pose[5] * y + pose[8] * z;
    const factor = scale / (1 - distance * .088);
    projected[j] = originX + (pose[0] * x + pose[3] * y + pose[6] * z) * factor;
    projected[j + 1] = originY - (pose[1] * x + pose[4] * y + pose[7] * z) * factor;
    projected[j + 2] = distance;
    const a = normals[k + 6] / 127, b = normals[k + 7] / 127, c = normals[k + 8] / 127;
    const nx = pose[0] * a + pose[3] * b + pose[6] * c;
    const ny = pose[1] * a + pose[4] * b + pose[7] * c;
    const nz = pose[2] * a + pose[5] * b + pose[8] * c;
    const lamp = Math.max(0, -nx * .39 + ny * .72 + nz * .57);
    const bright = .67 + ny * .14 + .5 * lamp + nz * .09;
    const glint = 64 * Math.min(1, Math.max(0, -nx * .22 + ny * .4 + nz * .89)) ** 30
      + 32 * Math.max(0, 1 - Math.abs(nz)) ** 3;
    for (let ch = 0; ch < 3; ch++) {
      const value = vertices[k + 9 + ch];
      projected[j + 3 + ch] = vertices[k + 12] > 209 ? value * 1.06 : value * bright + glint + Math.max(nx, 0) * (13 + ch * 9);
    }
  }
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 6, b = indices[i + 1] * 6, c = indices[i + 2] * 6;
    const ax = projected[a], ay = projected[a + 1];
    const bx = projected[b], by = projected[b + 1];
    const cx = projected[c], cy = projected[c + 1];
    const dx = bx - ax, dy = by - ay, ex = cx - ax, ey = cy - ay;
    const determinant = dx * ey - dy * ex;
    if (determinant >= -.00001) continue;
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
    const x1 = Math.min(width - 1, Math.ceil(Math.max(ax, bx, cx)));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy)));
    const y1 = Math.min(height - 1, Math.ceil(Math.max(ay, by, cy)));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const u = ((x + .5 - ax) * ey - (y + .5 - ay) * ex) / determinant;
        if (u < 0 || u > 1) continue;
        const v = (dx * (y + .5 - ay) - dy * (x + .5 - ax)) / determinant;
        if (v < 0 || v + u > 1) continue;
        const w = 1 - u - v, pixel = y * width + x;
        const z = projected[a + 2] * w + projected[b + 2] * u + projected[c + 2] * v;
        if (z <= depth[pixel]) continue;
        depth[pixel] = z;
        for (let ch = 3; ch < 6; ch++) {
          data[pixel * 4 + ch - 3] = (projected[a + ch] * w + projected[b + ch] * u + projected[c + ch] * v) * power;
        }
        data[pixel * 4 + 3] = 255;
      }
    }
  }
}

function software(canvas) {
  canvas.dataset.renderer = "software";
  const context = canvas.getContext("2d");
  if (!context) throw Error("No canvas renderer");
  const copies = new Map();
  const ratio = Math.min(2, Math.max(1.4, devicePixelRatio));
  return {
    gpu: false,
    begin(width, height) {
      resize(canvas, width, height, ratio);
      context.clearRect(0, 0, canvas.width, canvas.height);
    },
    draw(mesh, x, y, scale, pose, power, night, bounds) {
      const stamp = [scale, power, ...pose].join(":");
      const copy = copies.get(mesh);
      const tile = copy?.tile ?? document.createElement("canvas");
      // Bound the software surface even for a zoomed, rotated handheld.
      const size = Math.min(scale * ratio, 1024 / Math.max(bounds.w, bounds.h));
      if (stamp !== copy?.stamp) {
        tile.width = Math.ceil(bounds.w * size) + 2;
        tile.height = Math.ceil(bounds.h * size) + 2;
        const view = tile.getContext("2d");
        const image = view.createImageData(tile.width, tile.height);
        raster(mesh, pose, size, power, image, tile.width / 2 - bounds.x * size, tile.height / 2 + bounds.y * size);
        view.putImageData(image, 0, 0);
        copies.set(mesh, { tile, stamp });
      }
      const factor = scale * ratio / size;
      const left = (x + bounds.x * scale) * ratio - tile.width * factor / 2;
      const top = (y - bounds.y * scale) * ratio - tile.height * factor / 2;
      context.drawImage(tile, left, top, tile.width * factor, tile.height * factor);
    },
    dispose() {
      copies.clear();
      canvas.width = 0;
    },
  };
}

export function renderer(canvas, signal, redraw, fallback) {
  let gl;
  try {
    gl = canvas.getContext("webgl", { alpha: true, antialias: true, powerPreference: "low-power", premultipliedAlpha: false });
  } catch {
    // Some browsers deny WebGL altogether.
  }
  let stage;
  function replaceCanvas() {
    // A canvas that already had a WebGL context cannot acquire a 2D context.
    const fresh = canvas.cloneNode(false);
    canvas.replaceWith(fresh);
    return software(fresh);
  }
  if (gl) {
    try {
      stage = webgl(canvas, gl);
      canvas.addEventListener("webglcontextlost", () => {
        try {
          stage = replaceCanvas();
          redraw();
        } catch {
          fallback();
        }
      }, { once: true, signal });
    } catch {
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      stage = replaceCanvas();
    }
  } else stage = software(canvas);
  signal.addEventListener("abort", () => stage.dispose(), { once: true });
  return {
    get gpu() { return stage.gpu; },
    begin: (...args) => stage.begin(...args),
    draw: (...args) => stage.draw(...args),
  };
}
