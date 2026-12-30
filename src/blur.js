// Changes camera pictures, on this computer: puts a blur, a colour or a picture behind the person in front, and gives the
// person light and colour. A worker, because every picture goes through it. All of it is done by the graphics chip, the
// model too, and the worker does not wait for the chip to read much back.
import { ImageSegmenter } from '../node_modules/@mediapipe/tasks-vision/vision_bundle.mjs'
import { wakeUp } from './eyes.js'
import { findOthers, SQUARES } from './person.js'
import { coverOf, kindOf, reachOf, rgbOf, toneOf } from './scene.js'

const SIDE = 256 // the model looks at pictures of this size
const MORE = 0.12 // and at so much more on each side than is shown
const others = new Float32Array(SQUARES ** 2) // the people who belong to what is behind
let tools // what MediaPipe needs to start, see wakeUp()
let segmenter
let last = { when: 0 }
let turns = 0

// In all pictures here the first row is the top one. MediaPipe draws with the same canvas, so its mask can be used as it is.
const canvas = new OffscreenCanvas(1, 1)
const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false })
if (!gl) throw new Error('This computer has no WebGL 2')
// When the driver of the graphics chip starts again, everything in there is gone. The page starts a new worker then.
canvas.addEventListener('webglcontextlost', () => {
  throw new Error('The graphics chip has started again')
})

const VERTEX = `#version 300 es
in vec2 corner;
uniform float up; // -1 for the canvas, whose first row is the bottom one
out vec2 uv;
void main() {
  uv = corner * 0.5 + 0.5;
  gl_Position = vec4(corner.x, corner.y * up, 0.0, 1.0);
}`
const HEAD = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 result;
uniform sampler2D photo; // the picture of the camera
uniform vec4 part; // of the photo: where it begins, and how much of it
vec3 camera() { return texture(photo, part.xy + uv * part.zw).rgb; }
`

// The model is sure of a point or it is not, but for single points it changes its mind from picture to picture. So a point
// that changes a little follows slowly, which keeps the edge from flickering, and one that changes much follows at once,
// or a hand that moves would leave a trail. Only while the same `still` part is looked at: otherwise the points are other ones.
const LEARN = `${HEAD}
uniform sampler2D seen;
uniform sampler2D before;
uniform float still;
void main() {
  float now = texture(seen, uv).r;
  float was = texelFetch(before, ivec2(gl_FragCoord.xy), 0).r;
  result = vec4(mix(was, now, still > 0.5 ? clamp(0.3 + (abs(now - was) - 0.1) * 4.7, 0.3, 1.0) : 1.0));
}`

// The mask of the model has 256 points each way, the picture up to 1920. Each point of the picture asks the points of the
// mask around it, and listens most to those that have its own colour: a "joint bilateral" filter. So the edge of the mask
// goes where the picture has an edge, along hair, ears, glasses and shoulders, and not where the coarse mask happens to be.
const MATTE = `${HEAD}
uniform sampler2D known; // how much each point belongs to a person
uniform sampler2D veil; // and how much to one who is behind
uniform vec4 saw; // the part of the photo that the model looked at
uniform float coarse; // which smaller copy of the photo is as coarse as the mask
const float NEAR = 1.3; // points of the mask
const float ALIKE = 0.09; // of the colours, where 1 is from black to white
void main() {
  vec3 here = camera();
  vec2 spot = (part.xy + uv * part.zw - saw.xy) / saw.zw; // in the mask, from 0 to 1
  vec2 at = spot * ${SIDE}.0 - 0.5;
  ivec2 middle = ivec2(floor(at + 0.5));
  float sum = 0.0;
  float all = 0.0;
  for (int j = -2; j <= 2; j++) {
    for (int i = -2; i <= 2; i++) {
      ivec2 point = clamp(middle + ivec2(i, j), ivec2(0), ivec2(${SIDE - 1}));
      vec2 away = vec2(point) - at;
      vec3 differs = here - textureLod(photo, saw.xy + (vec2(point) + 0.5) / ${SIDE}.0 * saw.zw, coarse).rgb;
      float weight = exp(-dot(away, away) / (2.0 * NEAR * NEAR) - dot(differs, differs) / (2.0 * ALIKE * ALIKE));
      sum += weight * texelFetch(known, point, 0).r;
      all += weight;
    }
  }
  // Where no point around has this colour, the mask alone decides.
  float person = mix(textureLod(known, spot, 0.0).r, sum / max(all, 1e-6), smoothstep(0.0, 0.05, all));
  result = vec4(smoothstep(0.4, 0.8, person) * (1.0 - texture(veil, spot).r));
}`

// Half as large: only the room for the blur, or only the person for the colour of their edge. Each with how much it
// counts, so that a mean of many points is a mean of the room, or of the person, and of nothing else.
const SPLIT = `${HEAD}
uniform sampler2D matte;
uniform float room;
void main() {
  // Around the person the room counts for nothing: the mask is never exact, and a little skin makes a halo in the blur.
  float person = max(texture(matte, uv).r, textureLod(matte, uv, 3.0).r);
  float counts = room > 0.5 ? 1.0 - smoothstep(0.0, 0.35, person) : pow(texture(matte, uv).r, 3.0);
  result = vec4(camera() * counts, counts);
}`

const BLUR = `${HEAD}
uniform sampler2D from;
uniform float level;
uniform vec2 step; // to the next point, one way
uniform float reach; // in points
void main() {
  vec4 sum = vec4(0.0);
  float all = 0.0;
  for (float i = -9.0; i <= 9.0; i++) {
    float weight = exp(-i * i / (2.0 * reach * reach));
    sum += weight * textureLod(from, uv + i * step, level);
    all += weight;
  }
  result = sum / all;
}`

const FINAL = `${HEAD}
uniform sampler2D matte;
uniform sampler2D apart; // the person alone, see SPLIT
uniform sampler2D soft; // the blurred room
uniform sampler2D wall; // the picture for behind the person
uniform float kind; // 0 the room as it is, 1 blurred, 2 a colour, 3 a picture
uniform vec3 colour;
uniform vec2 cover; // how much of the wall is seen, each way
uniform float toned;
uniform float light;
uniform float contrast;
uniform vec3 warm;
uniform float vivid;
const vec3 BRIGHT = vec3(0.2126, 0.7152, 0.0722);

// See toneOf() in scene.js. Brightness and colour are changed apart, so that a face does not change its colour with the light.
vec3 tone(vec3 c) {
  if (toned < 0.5) return c;
  c *= warm;
  float was = max(dot(c, BRIGHT), 1e-4);
  float lit = clamp(was * light / (was * (light - 1.0) + 1.0), 0.0, 1.0);
  float high = pow(lit, contrast);
  float now = high / (high + pow(1.0 - lit, contrast));
  c *= now / was;
  float most = max(c.r, max(c.g, c.b));
  float strong = (most - min(c.r, min(c.g, c.b))) / max(most, 1e-4);
  c = mix(vec3(now), c, vivid < 0.0 ? 1.0 + vivid : 1.0 + vivid * (1.0 - strong));
  // A colour that is too strong for the screen gets paler instead of turning into another one.
  most = max(c.r, max(c.g, c.b));
  if (most > 1.0) c = now + (c - now) * (1.0 - now) / (most - now);
  return max(c, 0.0);
}

void main() {
  vec3 person = camera();
  if (kind < 0.5) {
    result = vec4(tone(person), 1.0);
    return;
  }
  float there = texture(matte, uv).r;
  vec3 behind;
  if (kind < 1.5) {
    // Between four points of the small blurred picture, or its points would show as facets.
    vec2 point = 0.5 / vec2(textureSize(soft, 0));
    vec2 other = vec2(point.x, -point.y);
    vec4 room = (texture(soft, uv + point) + texture(soft, uv - point) + texture(soft, uv + other) + texture(soft, uv - other)) / 4.0;
    behind = room.a > 0.004 ? tone(room.rgb / room.a) : tone(person);
    person = tone(person);
  } else {
    vec2 place = 0.5 + (uv - 0.5) * cover;
    behind = kind < 2.5 ? colour : texture(wall, place, 0.7).rgb; // a little out of focus, as it would be behind a person
    // At the edge, a point of the picture is part person and part room. The room would shine through as a bright or dark
    // seam, so there the person gets the colour that they have a little further in.
    vec4 inner = textureLod(apart, uv, 2.0);
    if (inner.a > 0.004) person = mix(inner.rgb / inner.a, person, smoothstep(0.35, 0.95, there));
    person = tone(person);
    // And the light of what is behind falls on the edge of the person, as it does in a real room.
    float rim = there * (1.0 - textureLod(matte, uv, 4.0).r);
    vec3 glow = kind < 2.5 ? colour : textureLod(wall, place, 6.0).rgb;
    person = 1.0 - (1.0 - person) * (1.0 - 0.3 * rim * glow);
  }
  // A grain too fine to see keeps the smooth blur from showing steps.
  float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  result = vec4(mix(behind, person, there) + grain / 255.0, 1.0);
}`

function program(fragment) {
  const id = gl.createProgram()
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(id, shader)
  }
  gl.bindAttribLocation(id, 0, 'corner')
  gl.linkProgram(id)
  if (gl.getProgramParameter(id, gl.LINK_STATUS) || gl.isContextLost()) return { id, places: {} }
  throw new Error(`${gl.getProgramInfoLog(id)} ${gl.getShaderInfoLog(gl.getAttachedShaders(id)[1])}`)
}

// A picture in the chip, with a place of its own, far from those that MediaPipe uses.
let plates = 16
function plate(smaller = gl.LINEAR) {
  const made = { unit: plates++, id: gl.createTexture(), width: 0, height: 0 }
  hold(made)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, smaller)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  return made
}

function hold({ unit, id }) {
  gl.activeTexture(gl.TEXTURE0 + unit)
  gl.bindTexture(gl.TEXTURE_2D, id)
}

// Puts a picture into a plate, or makes room in it for one of that size.
function fill(to, from, width, height, kind = gl.RGBA) {
  if (!from && to.width === width && to.height === height) return
  hold(to)
  const turned = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL) // MediaPipe may want it as it left it
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
  if (width === undefined) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, from)
  else gl.texImage2D(gl.TEXTURE_2D, 0, kind === gl.RED ? gl.R8 : gl.RGBA8, width, height, 0, kind, gl.UNSIGNED_BYTE, from)
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, turned)
  if (width !== undefined) Object.assign(to, { width, height })
}

const smallerOnes = (of) => {
  hold(of)
  gl.generateMipmap(gl.TEXTURE_2D)
}

// Draws with a program into a plate, or without one into the canvas, or into a corner of it with that `side`. `values` are
// numbers, lists of them, and plates. It takes nothing for granted, because MediaPipe draws in between.
function draw(using, to, values, side) {
  gl.useProgram(using.id)
  gl.bindVertexArray(corners)
  gl.bindFramebuffer(gl.FRAMEBUFFER, to ? frame : null)
  if (to) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, to.id, 0)
  gl.viewport(0, 0, side ?? (to ?? canvas).width, side ?? (to ?? canvas).height)
  for (const what of [gl.BLEND, gl.SCISSOR_TEST, gl.DEPTH_TEST, gl.STENCIL_TEST, gl.CULL_FACE]) gl.disable(what)
  gl.colorMask(true, true, true, true)
  for (const [name, value] of Object.entries({ up: to ? 1 : -1, photo, ...values })) {
    const place = (using.places[name] ??= gl.getUniformLocation(using.id, name))
    if (value.unit !== undefined) {
      hold(value)
      gl.uniform1i(place, value.unit)
    } else if (value.length) gl[`uniform${value.length}fv`](place, value)
    else gl.uniform1f(place, value)
  }
  gl.drawArrays(gl.TRIANGLES, 0, 3)
}

// And leaves nothing behind that MediaPipe could trip over.
function tidy() {
  gl.bindVertexArray(null)
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  gl.useProgram(null)
  gl.activeTexture(gl.TEXTURE0)
}

const corners = gl.createVertexArray()
gl.bindVertexArray(corners)
gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
gl.enableVertexAttribArray(0)
gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
gl.bindBuffer(gl.ARRAY_BUFFER, null)
const frame = gl.createFramebuffer()
const [learning, matting, splitting, blurring, finishing] = [LEARN, MATTE, SPLIT, BLUR, FINAL].map(program)
const seen = { unit: plates++ } // the mask of the model, which is MediaPipe's
const [veil, squares, softer, soft] = Array.from({ length: 4 }, () => plate())
const [photo, matte, apart, wall] = Array.from({ length: 4 }, () => plate(gl.LINEAR_MIPMAP_LINEAR))
let [known, before] = [plate(gl.LINEAR_MIPMAP_LINEAR), plate(gl.LINEAR_MIPMAP_LINEAR)]
for (const mask of [known, before]) fill(mask, new Uint8Array(SIDE * SIDE), SIDE, SIDE, gl.RED)
fill(veil, new Uint8Array(SQUARES ** 2), SQUARES, SQUARES, gl.RED)
fill(squares, null, SQUARES, SQUARES)
const [read, sure, veiled] = [new Uint8Array(4 * SQUARES ** 2), new Float32Array(SQUARES ** 2), new Uint8Array(SQUARES ** 2)]
let asked // { faces, still } of the squares that wait in the chip
tidy()

// Who of the people in the mask is behind the one in front: person.js tells from the mask in squares, and `veil` takes
// those people out of the mask. The squares are read from the chip before anything else is done for a picture, when the
// chip has the least to do: later the worker would wait for all that the chip has been given, some 10 ms.
function tellApart() {
  if (!asked) return
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, squares.id, 0)
  gl.readPixels(0, 0, SQUARES, SQUARES, gl.RGBA, gl.UNSIGNED_BYTE, read)
  for (let i = 0; i < sure.length; i++) sure[i] = read[4 * i] / 255
  const found = findOthers(sure, asked.faces)
  for (let i = 0; i < others.length; i++) veiled[i] = 255 * (others[i] += (found[i] - others[i]) * (asked.still ? 0.6 : 1))
  fill(veil, veiled, SQUARES, SQUARES, gl.RED)
  asked = undefined
}

// On the chip, and with this canvas. Where the chip cannot run the model, the processor does it, some three times as slowly.
const model = (delegate) => ImageSegmenter.createFromOptions(tools.files, {
  ...tools.options, baseOptions: { ...tools.options.baseOptions, delegate }, canvas, outputConfidenceMasks: true, outputCategoryMask: false
})
const awake = () => (segmenter ??= model('GPU').catch((error) => (console.warn('The model does not run on the graphics chip:', error), model('CPU'))))

// For its first picture the model takes two seconds, and seven the first time ever, while the chip makes its programs.
// Better while the camera starts than when its first picture is there.
async function warm() {
  const tool = await awake()
  last.when++
  tool.segmentForVideo(new ImageData(SIDE, SIDE), last.when).close()
}

// Finds the person in a part of the picture, and leaves in `matte` how much each point of the part belongs to them.
async function find(picture, part, faces, when, where) {
  const [wide, tall] = [picture.displayWidth, picture.displayHeight]
  // The model gets a little more than is shown, because it is not sure of a shoulder that it sees only half of. And whole
  // points of the camera, and even ones, because the camera has one colour for every two.
  const [left, top] = [part.x - part.width * MORE, part.y - part.height * MORE]
  const [x, y] = [2 * Math.max(0, Math.floor(left / 2)), 2 * Math.max(0, Math.floor(top / 2))]
  const [right, bottom] = [part.x + part.width * (1 + MORE), part.y + part.height * (1 + MORE)]
  const saw = { x, y, width: Math.min(wide, 2 * Math.ceil(right / 2)) - x, height: Math.min(tall, 2 * Math.ceil(bottom / 2)) - y }
  const tool = await awake()
  const still = ['x', 'y', 'width', 'height'].every((name) => saw[name] === last.saw?.[name])
  // MediaPipe wants whole milliseconds that go up, or it never answers again. After a hitch, two pictures can share one.
  last = { saw, when: Math.max(last.when + 1, Math.floor(when)) }
  const cut = new VideoFrame(picture, { visibleRect: saw })
  let found
  try {
    found = tool.segmentForVideo(cut, last.when)
    seen.id = found.confidenceMasks[0].getAsWebGLTexture()
    hold(seen)
    for (const way of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, way, gl.NEAREST)
    ;[known, before] = [before, known]
    draw(learning, known, { seen, before, still: still ? 1 : 0 })
    smallerOnes(known)
  } finally {
    found?.close()
    cut.close()
  }
  // Five times a second, which is often enough: the worker waits for the chip to read them, and person.js takes its time.
  if (!faces.length) fill(veil, veiled.fill(others.fill(0)[0]), SQUARES, SQUARES, gl.RED)
  else if (turns++ % 6 === 0) {
    const unit = Math.min(wide, tall) // the lengths of follow.js
    const [across, down] = [unit / saw.width, unit / saw.height]
    const seenAt = ({ x, y, width }) => ({
      x: x * across - saw.x / saw.width,
      y: y * down - saw.y / saw.height,
      width: width * across,
      height: width * down
    })
    asked = { still, faces: faces.map(seenAt) }
    draw(blurring, squares, { from: known, level: Math.log2(SIDE / SQUARES), step: [0, 0], reach: 1 }) // a small copy
  }
  fill(matte, null, Math.round(part.width), Math.round(part.height), gl.RED)
  const coarse = Math.max(0, Math.log2(Math.max(saw.width, saw.height) / SIDE))
  const sawPart = [saw.x / wide, saw.y / tall, saw.width / wide, saw.height / tall]
  draw(matting, matte, { known, veil, part: where, saw: sawPart, coarse })
  smallerOnes(matte)
}

// The room without the person, blurred so far that `reach` of its height runs into one.
function blur(reach) {
  // A picture of half the size, halved `level` times more, and then a blur over a few of its points: that is as good as a
  // blur over hundreds of points of the whole picture, and takes a hundredth of the time.
  const far = (reach * apart.height) ** 2
  const level = Math.max(0, Math.min(Math.floor(Math.log2(Math.sqrt(far) / 1.5)), Math.floor(Math.log2(Math.min(apart.width, apart.height))) - 2))
  const points = Math.sqrt(Math.max(0.25, far - (4 ** level - 1) / 12)) / 2 ** level // halving has blurred a little already
  for (const to of [softer, soft]) fill(to, null, Math.max(1, apart.width >> level), Math.max(1, apart.height >> level))
  draw(blurring, softer, { from: apart, level, step: [1 / softer.width, 0], reach: points })
  draw(blurring, soft, { from: softer, level: 0, step: [0, 1 / soft.height], reach: points })
}

// Gets { wasm, model, warm } once, where `warm` says that the model is needed soon, then { picture, part, faces, when, look, about },
// with `wall` when there is a new picture for behind the person. `look` are the settings.
// Answers with that part of the picture as { frame, about, took }.
onmessage = async ({ data }) => {
  if (data.wasm) return void ((tools = wakeUp(data)), data.warm && warm())
  const began = performance.now()
  const { picture, part, look, about } = data
  let answer
  try {
    tellApart()
    if (data.wall) {
      fill(wall, data.wall)
      Object.assign(wall, { width: data.wall.width, height: data.wall.height })
      smallerOnes(wall)
      data.wall.close()
    }
    // A picture that has not come is no reason to show the room.
    const kind = kindOf(look.faceBack) === 'picture' && !wall.width ? 'blur' : kindOf(look.faceBack)
    const [wide, tall] = [picture.displayWidth, picture.displayHeight]
    const where = [part.x / wide, part.y / tall, part.width / wide, part.height / tall]
    const [width, height] = [Math.round(part.width), Math.round(part.height)]
    fill(photo, picture)
    smallerOnes(photo)
    if (kind !== 'none') {
      await find(picture, part, data.faces, data.when, where)
      fill(apart, null, Math.max(1, width >> 1), Math.max(1, height >> 1))
      draw(splitting, apart, { matte, part: where, room: kind === 'blur' ? 1 : 0 })
      smallerOnes(apart)
      if (kind === 'blur') blur(reachOf(look.faceBlur))
    }
    // Only now, because MediaPipe draws with this canvas too.
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height })
    const { on, warm, ...tone } = toneOf(look)
    draw(finishing, null, {
      matte, apart, soft, wall, part: where, kind: ['none', 'blur', 'colour', 'picture'].indexOf(kind), toned: on ? 1 : 0, warm, ...tone,
      colour: kind === 'colour' ? rgbOf(look.faceBack) : [0, 0, 0], cover: kind === 'picture' ? coverOf(wall, part, look.mirror) : [1, 1]
    })
    tidy()
    if (gl.isContextLost()) throw new Error('The graphics chip has started again')
    answer = new VideoFrame(canvas, { timestamp: picture.timestamp })
  } finally {
    picture.close()
  }
  postMessage({ frame: answer, about, took: performance.now() - began }, [answer])
}
