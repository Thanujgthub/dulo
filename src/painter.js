// Draws one picture of the video: a background, on it the screen or window with the clicks, and the face.
// It always has the same size, because an MP4 cannot change size halfway.
import { pull, within } from './follow.js'
import { createGlass, sizeOf } from './glass.js'
import { drawIris } from './iris.js'
import { cornersOf, partOf, sidesOf } from './shapes.js'

const RATIOS = { '16:9': 16 / 9, '4:3': 4 / 3, '1:1': 1, '4:5': 4 / 5, '9:16': 9 / 16 }
const LONGEST = 3840 // graphics chips encode no more
const CLICK = 450 // how long the ring of a click is there, in milliseconds
const MARGIN = 0.024 // between the face and the edges, as a part of the short side
const SHRUNK = 0.6 // the size of the face while the picture is zoomed in as far as it goes
const ALL = { x: 0, y: 0, size: 1 } // no zoom
const KEY = { small: 0.042, normal: 0.056, large: 0.078 } // how high the sign for a key is, as a part of the short side
const KEY_NAMES = { Control: 'Ctrl', Super: 'Windows', Escape: 'Esc' }
const KEYS_STAY = 1500 // how long they are to be seen, in milliseconds, and then they fade
const EMPTY = '#17181c' // while a picture for the background is not there
// Things that lie on something have two shadows: a narrow one where they nearly touch it, and a wide one of the light above.
const SHADOWS = [{ down: 0.005, soft: 0.014, dark: 0.3 }, { down: 0.026, soft: 0.075, dark: 0.42 }]

const between = (from, to, part) => from + (to - from) * part
const even = (value) => Math.max(2, Math.round(value) & ~1)
const alike = (some, others) => some.length === others.length && some.every((one, i) => one === others[i])

/** Whether a background is a picture, and not a colour or nothing. */
export const isPicture = (back) => back !== 'none' && !back.startsWith('#')

/** The size of the video: the short side is that of the shot, or what `quality` allows, and `ratio` gives the long one. */
export function videoSize(shot, { ratio, quality }) {
  const { width, height } = sizeOf(shot)
  const aspect = RATIOS[ratio] ?? width / height
  const short = Math.min(width, height, Number(quality) || Infinity, LONGEST / Math.max(aspect, 1 / aspect))
  return aspect > 1 ? { width: even(short * aspect), height: even(short) } : { width: even(short), height: even(short / aspect) }
}

/** The part of a shot that `crop` means, in whole pixels, or text would get soft. */
export function cutOf(shot, crop) {
  const { width, height } = sizeOf(shot)
  if (!crop) return { x: 0, y: 0, width, height }
  const [x, y] = [Math.round(crop.x * width), Math.round(crop.y * height)]
  return { x, y, width: Math.min(even(crop.width * width), width - x), height: Math.min(even(crop.height * height), height - y) }
}

/** Where the screen is on the stage, in pixels of the video. Without a background there is no space around it. */
export function placeOf({ width: w, height: h }, { width, height }, { back, padding }) {
  const gap = back === 'none' ? 0 : (Math.min(width, height) * padding) / 100
  const scale = Math.min((width - 2 * gap) / w, (height - 2 * gap) / h)
  const place = { x: (width - w * scale) / 2, y: (height - h * scale) / 2, width: w * scale, height: h * scale }
  if (back === 'none') return place
  const [x, y] = [Math.round(place.x), Math.round(place.y)] // sharp edges
  return { x, y, width: width - 2 * x, height: height - 2 * y }
}

/** What the pointer has in a crop, from what it has on the whole screen. Outside of it there is no pointer. */
export function inCrop(at, crop) {
  if (!at || !crop) return at
  const [x, y] = [(at.x - crop.x) / crop.width, (at.y - crop.y) / crop.height]
  return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : undefined
}

/** A place on the shot as a part of the whole stage, as zoom.js wants it. */
export const onStage = (at, place, { width, height }) =>
  at && { x: (place.x + at.x * place.width) / width, y: (place.y + at.y * place.height) / height }

/** Where the top left corner of something can be in the video: at least a little away from its edges. */
export function roomIn(video, { width, height }) {
  const margin = MARGIN * Math.min(video.width, video.height)
  return { x: margin, y: margin, width: video.width - 2 * margin - width, height: video.height - 2 * margin - height }
}

/** Whether the screen fills the video. Then the face is exactly where its round window is. The two sizes can differ by a rounding. */
export const fills = (place, { back }) => back === 'none' && place.x < 4 && place.y < 4

/**
 * Where the face is in the video, in pixels: exactly at `spot`, or as far from the edges as faceX and faceY say, which the round
 * window keeps up to date. So on a background, or in a video for phones, it has the same corner as on the screen, and its own size.
 */
export function faceBox(spot, look, place, { width, height }) {
  if (spot && fills(place, look)) {
    const [w, h] = [spot.width * place.width, spot.height * place.height]
    return { x: place.x + spot.x * place.width - w / 2, y: place.y + spot.y * place.height - h / 2, width: w, height: h }
  }
  const sides = sidesOf(look.faceShape, (look.faceSize * Math.min(width, height)) / 1000)
  const room = roomIn({ width, height }, sides)
  return { x: room.x + look.faceX * room.width, y: room.y + look.faceY * room.height, ...sides }
}

/** The face in a picture that is zoomed in: smaller in step with that, and as close to its corner or edge as it was. */
export function shrink(box, look, room, { size }) {
  const part = SHRUNK ** within(0, -Math.log(size) / Math.log(look.zoomBy / 100), 1)
  const [width, height] = [box.width * part, box.height * part]
  const go = (from, length, free) => (length > 0 ? within(0, from / length, 1) : 0.5) * free
  const x = box.x + go(box.x - room.x, room.width, box.width - width)
  const y = box.y + go(box.y - room.y, room.height, box.height - height)
  return { x, y, width, height }
}

/**
 * Gives paint(). Everything in it but `look`, the settings, may be missing. `shot` is a picture of the screen or window, and `crop`
 * the part of it to show. `area` is the part of the whole stage to show. `clicks` are where and how long ago: { x, y, age }, and
 * `halo` is where the pointer is: { x, y, part }, all from 0 to 1 and on the shown part of the shot. `face` is the picture of
 * camera.js, with `shown`, how far its shutter is through its opening; without a frame there is only the shutter. `spot` is its
 * middle and its size in parts of the shot, `big` how far it has grown to the whole picture. `back` is the picture for the background.
 * `keys` is a shortcut somebody pressed: { keys, part }, where part is how much of it is to be seen.
 */
export function createPainter(width, height, canvas = new OffscreenCanvas(width, height)) {
  Object.assign(canvas, { width, height })
  const pen = canvas.getContext('2d', { alpha: false })
  const [shotGlass, faceGlass] = [createGlass(), createGlass()]
  const layers = new Map() // what is the same in many pictures: name -> { canvas, pen, key }
  const short = () => Math.min(canvas.width, canvas.height)

  /** Draws something only when the key has changed. */
  function layer(name, key, width, height, draw) {
    const old = layers.get(name)
    if (old && alike(old.key, key)) return old.canvas
    const canvas = old?.canvas ?? new OffscreenCanvas(width, height)
    Object.assign(canvas, { width, height }) // which also empties it
    const pen = old?.pen ?? canvas.getContext('2d')
    layers.set(name, { canvas, pen, key })
    draw(pen)
    return canvas
  }

  /** The shadow alone: the thing itself is drawn far outside, or its colour would shine through at round corners. */
  function drawShadow(pen, { x, y, width, height }, round, { down, soft, dark }) {
    const away = 3 * (canvas.width + canvas.height)
    pen.save()
    pen.shadowColor = `rgb(0 0 0 / ${Math.min(1, dark)})`
    pen.shadowBlur = soft
    pen.shadowOffsetX = away
    pen.shadowOffsetY = down
    pen.beginPath()
    pen.roundRect(x - away, y, width, height, round)
    pen.fill()
    pen.restore()
  }

  function drawBack(pen, look, back) {
    const { width, height } = canvas
    pen.fillStyle = isPicture(look.back) ? EMPTY : look.back
    pen.fillRect(0, 0, width, height)
    if (!back || !isPicture(look.back)) return
    const scale = Math.max(width / back.width, height / back.height)
    const [w, h] = [width / scale, height / scale]
    pen.imageSmoothingQuality = 'high'
    pen.drawImage(back, (back.width - w) / 2, (back.height - h) / 2, w, h, 0, 0, width, height)
  }

  // A picture with round corners. Chromium does not smooth the edges of clip(), but those of what it fills.
  function fillWith(pen, picture, [fromX, fromY, fromWidth, fromHeight], [x, y, w, h], shape, round, mirror) {
    const paint = pen.createPattern(picture, 'no-repeat')
    const [across, down] = [w / fromWidth, h / fromHeight]
    const f = y - fromY * down
    paint.setTransform(mirror ? { a: -across, d: down, e: x + w + fromX * across, f } : { a: across, d: down, e: x - fromX * across, f })
    pen.fillStyle = paint
    pen.beginPath()
    pen.roundRect(...shape, round)
    pen.fill()
  }

  // Of the shot, only what is seen now.
  function drawShot(pen, shot, cut, area, place) {
    const { width, height } = canvas
    const [left, top] = [Math.max(place.x, area.x * width), Math.max(place.y, area.y * height)]
    const w = Math.min(place.x + place.width, (area.x + area.size) * width) - left
    const h = Math.min(place.y + place.height, (area.y + area.size) * height) - top
    if (w <= 0 || h <= 0) return
    const on = (x, y) => [(x - area.x * width) / area.size, (y - area.y * height) / area.size]
    const [across, down] = [cut.width / place.width, cut.height / place.height] // pixels of the shot for one of the stage
    // One that stands still can be drawn as it is. Of all others, Chromium would keep each, see glass.js.
    const { picture, scale: by } = shot.displayWidth ? shotGlass(shot, area.size * across) : { picture: shot, scale: 1 }
    pen.imageSmoothingQuality = !shot.displayWidth || area.size * across < 1 ? 'high' : 'low' // keeps text sharp when it gets larger
    const from = [cut.x + (left - place.x) * across, cut.y + (top - place.y) * down, w * across, h * down].map((value) => value * by)
    pen.drawImage(picture, ...from, ...on(left, top), w / area.size, h / area.size)
  }

  // Lays the background over the corners of the screen again. Filling a round shape with the screen itself takes three times as long.
  function roundOff(pen, ground, { x, y, width, height }, area, round) {
    const paint = pen.createPattern(ground, 'no-repeat')
    const scale = 1 / area.size
    paint.setTransform({ a: scale, d: scale, e: -area.x * canvas.width * scale, f: -area.y * canvas.height * scale })
    pen.fillStyle = paint
    const [far, r] = [area.size, round] // one pixel more to the outside, where the edge is between two
    for (const [cx, cy, right, down] of [[x, y, 1, 1], [x + width, y, -1, 1], [x, y + height, 1, -1], [x + width, y + height, -1, -1]]) {
      pen.save()
      pen.setTransform(right * scale, 0, 0, down * scale, (cx - area.x * canvas.width) * scale, (cy - area.y * canvas.height) * scale)
      pen.beginPath()
      pen.moveTo(-far, -far)
      pen.lineTo(r, -far)
      pen.lineTo(r, 0)
      pen.arcTo(0, 0, 0, r, r)
      pen.lineTo(-far, r)
      pen.closePath()
      pen.restore() // the shape stays where it is, and the paint is not turned with it
      pen.fill()
    }
  }

  // A ring that grows and fades. With white around it, so it shows on everything.
  function drawClick({ age }, [x, y], size, colour) {
    const grown = 1 - (1 - age) ** 3
    pen.globalAlpha = (1 - age) ** 1.5
    pen.beginPath()
    pen.arc(x, y, (short() * between(0.012, 0.03, grown)) / size, 0, 2 * Math.PI)
    pen.fillStyle = `${colour}33`
    pen.fill()
    for (const [ink, line] of [['#fff', 0.0055], [colour, 0.003]]) {
      pen.strokeStyle = ink
      pen.lineWidth = Math.max(1, (short() * line) / size)
      pen.stroke()
    }
    pen.globalAlpha = 1
  }

  function drawHalo({ part = 1 }, [x, y], size, colour) {
    const radius = (short() * 0.045) / size
    const light = layer('halo', [colour], 256, 256, (pen) => {
      const shine = pen.createRadialGradient(128, 128, 0, 128, 128, 128)
      // Even in the middle, then softly to nothing.
      for (const [at, strength] of [[0, 1], [0.55, 1], [0.7, 0.8], [0.85, 0.3], [1, 0]]) {
        shine.addColorStop(at, colour + Math.round(255 * 0.35 * strength).toString(16).padStart(2, '0'))
      }
      pen.fillStyle = shine
      pen.fillRect(0, 0, 256, 256)
    })
    pen.globalAlpha = part
    pen.drawImage(light, x - radius, y - radius, 2 * radius, 2 * radius)
    pen.globalAlpha = 1
  }

  // One of the four shapes, or with `big` = 1 the whole picture, or anything on the way from one to the other.
  function drawFace(face, box, look, big) {
    if (big && !face.shown) return // the screen stays until there is something to see
    const { width, height } = canvas
    const half = Math.min(box.width, box.height) / 2
    const w = between(box.width, width, big)
    const h = between(box.height, height, big)
    const x = between(box.x, 0, big)
    const y = between(box.y, 0, big)
    const ring = look.faceRing && Math.max(2, (half * look.faceRing) / 100) * (1 - big)
    const round = cornersOf(look.faceShape, box, look.faceRound) * (1 - big)
    const floats = look.back !== 'none' // over a background everything does, over a screen that would be too much

    function drawFrame(pen) {
      const dark = look.faceShade / 50
      const near = { down: half * 0.02, soft: half * 0.08, dark: 0.35 * dark }
      if (floats) drawShadow(pen, { x, y, width: w, height: h }, round, { down: half * 0.14, soft: half * 0.45, dark: 0.32 * dark })
      if (!ring) return drawShadow(pen, { x, y, width: w, height: h }, round, near)
      pen.beginPath()
      pen.roundRect(x, y, w, h, round)
      pen.shadowColor = `rgb(0 0 0 / ${near.dark})`
      pen.shadowBlur = near.soft
      pen.shadowOffsetY = near.down
      pen.fillStyle = look.faceRingColour
      pen.fill()
      pen.shadowColor = 'transparent'
    }

    pen.save()
    if (big) {
      pen.globalAlpha = face.shown
      if (big < 1) drawFrame(pen)
    } else {
      const room = Math.ceil(half * 0.8)
      const [left, top] = [Math.floor(x) - room, Math.floor(y) - room]
      const key = [x, y, w, h, round, ring, look.faceRingColour, look.faceShade, floats, canvas.width]
      const frame = layer('frame', key, Math.ceil(w) + 2 * room + 1, Math.ceil(h) + 2 * room + 1, (pen) => {
        pen.translate(-left, -top)
        drawFrame(pen)
      })
      pen.drawImage(frame, left, top)
    }

    const inside = [x + ring, y + ring, w - 2 * ring, h - 2 * ring]
    if (face.frame) drawPerson()
    if (!big && face.shown < 1) {
      // The shutter is round. In the other shapes it reaches into the corners.
      const side = look.faceShape === 'circle' ? inside[2] : Math.hypot(inside[2], inside[3])
      pen.beginPath()
      pen.roundRect(...inside, Math.max(0, round - ring))
      pen.clip()
      pen.translate(x + (w - side) / 2, y + (h - side) / 2)
      drawIris(pen, side, face.shown)
    }
    pen.restore()

    function drawPerson() {
      // As much of the camera picture as fits the shape: only around the face in a small one, all of it when big.
      const { frame, size } = face
      const [wide, tall] = [frame.displayWidth, frame.displayHeight]
      const shape = w / h
      const near = partOf(face, shape, look.faceCloser)
      const all = { height: Math.min(tall, wide / shape) / (look.faceCloser / 100) }
      all.width = all.height * shape
      all.x = within(0, face.x + (size - all.width) / 2, wide - all.width)
      all.y = within(0, face.y + (size - all.height) / 2, tall - all.height)
      const part = Object.fromEntries(Object.keys(all).map((key) => [key, between(near[key], all[key], big)]))
      const { picture, scale } = faceGlass(frame, part.height / h)
      pen.imageSmoothingQuality = 'low'
      const from = [part.x, part.y, part.width, part.height].map((value) => value * scale)
      if (big < 1) fillWith(pen, picture, from, [x, y, w, h], inside, Math.max(0, round - ring), look.mirror)
      else {
        if (look.mirror) pen.setTransform(-1, 0, 0, 1, width, 0)
        pen.drawImage(picture, ...from, 0, 0, width, height)
      }
    }
  }

  // Looks like the keys in Dulo's own window. The face is not covered: then they stand above it, or below.
  function drawKeys({ keys, part }, look, box) {
    const { width, height } = canvas
    const names = keys.map((key) => KEY_NAMES[key] ?? key.replace(/^num/, ''))
    const font = (high) => `600 ${0.44 * high}px "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif`
    const measure = (high) => {
      pen.font = font(high)
      const wide = names.map((name) => Math.round(Math.max(high, pen.measureText(name).width + 0.7 * high)))
      return { high, wide, gap: Math.round(0.14 * high), all: wide.reduce((sum, one) => sum + one, 0) + Math.round(0.14 * high) * (names.length - 1) }
    }
    let size = measure(Math.round(short() * KEY[look.showKeysSize]))
    if (size.all > 0.9 * width) size = measure(Math.floor((size.high * 0.9 * width) / size.all)) // five keys in a video for phones
    const { high, wide, gap, all } = size
    const room = high // for the shadow
    const sign = layer('keys', [high, ...names], all + 2 * room, high + 2 * room, (pen) => {
      pen.font = font(high)
      pen.textAlign = 'center'
      const { actualBoundingBoxAscent: tall } = pen.measureText('H')
      let x = room
      names.forEach((name, i) => {
        const shape = [x, room, wide[i], high]
        drawShadow(pen, { x, y: room, width: wide[i], height: high }, 0.2 * high, { down: 0.06 * high, soft: 0.3 * high, dark: 0.4 })
        pen.beginPath()
        pen.roundRect(...shape, 0.2 * high)
        pen.fillStyle = '#1c1c1c'
        pen.fill()
        const line = Math.max(1, Math.round(high / 40)) // or nobody sees them on black
        pen.beginPath()
        pen.roundRect(x + line / 2, room + line / 2, wide[i] - line, high - line, 0.2 * high - line / 2)
        pen.strokeStyle = '#4a4a4a'
        pen.lineWidth = line
        pen.stroke()
        pen.fillStyle = '#fff'
        pen.fillText(name, x + wide[i] / 2, Math.round(room + (high + tall) / 2))
        x += wide[i] + gap
      })
    })
    const top = look.showKeysPlace === 'top'
    const edge = 0.075 * short() // the bar of Windows is lower than that
    const x = Math.round((width - all) / 2)
    let y = top ? edge : height - edge - high
    const beside = 0.4 * high
    if (box && box.x < x + all + beside && box.x + box.width > x - beside && box.y < y + high + beside && box.y + box.height > y - beside) {
      y = top ? box.y + box.height + beside : box.y - beside - high
    }
    pen.globalAlpha = part
    pen.drawImage(sign, x - room, Math.round(y) - room)
    pen.globalAlpha = 1
  }

  const paint = ({ shot, crop, area = ALL, clicks = [], halo, face, spot, big = 0, look, back, keys }) => {
    const { width, height } = canvas
    const cut = shot ? cutOf(shot, crop) : canvas
    const place = placeOf(cut, canvas, look)
    let box = face && faceBox(spot, look, place, canvas)
    if (box && look.faceShrink && area.size < 1) box = shrink(box, look, roomIn(canvas, box), area)
    if (big === 1 && face?.shown === 1) {
      drawFace(face, box, look, 1)
      if (keys) drawKeys(keys, look)
      return canvas
    }
    const still = shot && !shot.displayWidth
    const round = look.back === 'none' ? 0 : (look.corners * short()) / 1080
    const under = [width, height, look.back, back, look.shade, round, ...Object.values(place), Boolean(shot)]
    const ground = look.back !== 'none' && layer('ground', under, width, height, (pen) => {
      // On its own: making a large picture smaller takes several times as long as all the rest, and a slider only moves the shadow.
      pen.drawImage(layer('back', [width, height, look.back, back], width, height, (pen) => drawBack(pen, look, back)), 0, 0)
      if (!shot || !look.shade) return
      for (const { down, soft, dark } of SHADOWS) {
        drawShadow(pen, place, round, { down: down * short(), soft: soft * short(), dark: (dark * look.shade) / 50 })
      }
    })
    function drawStage(pen, area) {
      pen.imageSmoothingQuality = 'low'
      if (ground) pen.drawImage(ground, area.x * width, area.y * height, area.size * width, area.size * height, 0, 0, width, height)
      else {
        pen.fillStyle = '#000'
        pen.fillRect(0, 0, width, height)
      }
      if (!shot) return
      drawShot(pen, shot, cut, area, place)
      if (ground && round) roundOff(pen, ground, place, area, round)
    }
    // While nothing moves in it, it is there already.
    if (still && area.size === 1) {
      const key = [...under, shot, ...Object.values(cut)]
      pen.drawImage(layer('still', key, width, height, (pen) => drawStage(pen, ALL)), 0, 0)
    } else drawStage(pen, area)
    const at = ({ x, y }) => [(place.x + x * place.width - area.x * width) / area.size, (place.y + y * place.height - area.y * height) / area.size]
    if (halo) drawHalo(halo, at(halo), area.size, look.haloColour)
    for (const click of clicks) drawClick(click, at(click), area.size, look.clickColour)
    if (face) drawFace(face, box, look, big)
    if (keys) drawKeys(keys, look, big ? undefined : box)
    return canvas
  }
  paint.close = () => {
    shotGlass.close()
    faceGlass.close()
  }
  return paint
}

/** Keeps the clicks until their rings have faded. Gives them as the painter wants them. */
export function createClicks() {
  let clicks = []
  return {
    add: (x, y, now) => clicks.push({ x, y, from: now }),
    at(now) {
      clicks = clicks.filter(({ from }) => now - from < CLICK)
      return clicks.map(({ x, y, from }) => ({ x, y, age: (now - from) / CLICK }))
    }
  }
}

/** Keeps the newest shortcut until it has faded. Gives it as the painter wants it. */
export function createSigns() {
  let keys
  let from = -Infinity // when it came
  let until = -Infinity
  const at = (now) => {
    const part = Math.min((now - from) / 100, 1 - (now - until) / 250)
    return part > 0 || now <= from ? { keys, part: within(0, part, 1) } : undefined
  }
  return {
    at,
    show(news, now) {
      if (!at(now)) from = now // one right after another only changes the words
      keys = news
      until = now + KEYS_STAY
    }
  }
}

/** The light under the pointer. It glides after it, and comes and goes softly. Gives it as the painter wants it. */
export function createHalo() {
  const [x, y, part] = [0, 0, 0].map((at) => ({ at, speed: 0 }))
  let goal // undefined while the pointer is somewhere else
  let last
  return {
    point: (at) => (goal = at),
    get moving() {
      return Math.max(Math.abs(x.speed), Math.abs(y.speed), Math.abs(part.speed)) > 0.01
    },
    at(now) {
      const seconds = within(0, (now - last) / 1000, 0.1) || 0
      last = now
      if (goal && part.at < 0.01) {
        Object.assign(x, { at: goal.x, speed: 0 })
        Object.assign(y, { at: goal.y, speed: 0 })
      }
      if (goal) {
        pull(x, goal.x, 45, seconds)
        pull(y, goal.y, 45, seconds)
      }
      pull(part, goal ? 1 : 0, 20, seconds)
      return part.at > 0.01 ? { x: x.at, y: y.at, part: within(0, part.at, 1) } : undefined
    }
  }
}
