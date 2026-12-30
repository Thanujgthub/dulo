// The video as it is going to look, live in the main window, drawn by the same painter. The person can move the face in it.
import { within } from './follow.js'
import { sizeOf } from './glass.js'
import { createClicks, createHalo, createPainter, createSigns, cutOf, faceBox, fills, isPicture, onStage, placeOf, roomIn, videoSize } from './painter.js'
import { cornersOf } from './shapes.js'
import { createZoom } from './zoom.js'

const WAITING = { displayWidth: 1280, displayHeight: 720 } // the size of a camera that has not sent anything yet
const STILL = 4 // a click may tremble this far before it moves the face, in CSS pixels
const NEAR = 0.045 // how close to a corner or a middle the face gets pulled there, as a part of its way
const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
const DEMO = { at: { x: 0.68, y: 0.38 }, clicks: [150, 420], closer: 420, out: 1900, end: 2300 } // when what happens, in milliseconds

/** Pulls a value softly to the ends and the middle: it stays there for a moment, and is never thrown. */
function snap(value) {
  const goal = Math.round(value * 2) / 2
  const away = value - goal
  return within(0, goal + Math.sign(away) * (Math.abs(away) < NEAR ? Math.max(0, 2 * Math.abs(away) - NEAR) : Math.abs(away)), 1)
}

const SAMPLE = ['Control', 'C'] // as it looks when somebody copies

const same = (one, other) => one === other || Boolean(one && other && ['x', 'y', 'width', 'height'].every((key) => one[key] === other[key]))

// Stands in for the picture of the screen until there is one.
function emptyScreen() {
  const canvas = new OffscreenCanvas(1920, 1080)
  const pen = canvas.getContext('2d')
  const light = pen.createLinearGradient(0, 0, 0, 1080)
  light.addColorStop(0, '#24262c')
  light.addColorStop(1, '#17181c')
  pen.fillStyle = light
  pen.fillRect(0, 0, 1920, 1080)
  return canvas
}

/**
 * Fills the element around the canvas as far as the shape of the video allows. That element needs a size of its own.
 * `picture` gets one for the background by its id, as an ImageBitmap.
 */
export function openPreview({ canvas, picture }) {
  const paint = createPainter(2, 2, canvas)
  const pen = canvas.getContext('2d') // the same as the painter has
  const empty = emptyScreen()
  const over = new AbortController()
  let settings
  let still
  let crop
  let spot
  let camera
  let back // the picture for the background
  let backId
  let room // for the canvas, in CSS pixels
  let seen = false // it is on the screen
  let asked // the next picture is ordered
  let changed = true
  let drawn = {} // what the last picture showed of the camera, and where: { frame, shown, box, reach, exact }
  let held // where the person has put the face, until the settings say the same: { x, y } from 0 to 1
  let grip // while it is dragged: from its corner to the pointer
  let hovered = false
  let byKeys = false
  let show // while demo() runs
  const signs = createSigns()
  let signed // how shortcuts are shown

  const preview = {
    onmove: undefined,
    onpick: undefined,
    set(news) {
      if ('settings' in news) settings = news.settings
      if ('still' in news) still = news.still
      if ('crop' in news) crop = news.crop
      const moved = 'spot' in news && !same(news.spot, spot) // the page may tell the old place again before the round window is there
      if ('spot' in news) spot = news.spot
      if ('camera' in news) camera = news.camera
      if (!grip && (moved || ('settings' in news && !drawn.exact))) held = undefined
      if (settings) load(settings.back)
      if ('settings' in news) sample()
      canvas.tabIndex = movable() ? 0 : -1
      redraw()
    },
    demo() {
      if (!settings || settings.kind === 'camera') return
      show = { from: performance.now(), zoom: createZoom(settings), clicks: createClicks(), halo: createHalo(), done: 0 }
      redraw()
    },
    close() {
      over.abort()
      watcher.disconnect()
      looker.disconnect()
      cancelAnimationFrame(asked)
      seen = false
      settings = still = camera = back = undefined
    }
  }

  const alive = () => Boolean(camera && (settings.face || settings.kind === 'camera'))
  const movable = () => Boolean(settings && alive() && settings.kind !== 'camera')

  async function load(id) {
    if (id === backId) return
    backId = id
    if (!isPicture(id)) return
    try {
      const got = await picture(id)
      if (id !== backId) return // another one was chosen meanwhile
      back = got
      redraw()
    } catch (error) {
      console.warn('No picture for the background:', error)
    }
  }

  /** Shows a shortcut whenever the person changes how they look. */
  function sample() {
    const { kind, showKeys, showKeysSize, showKeysPlace } = settings
    const now = String([showKeys, showKeysSize, showKeysPlace])
    if (signed && signed !== now && showKeys && kind !== 'camera') signs.show(SAMPLE, performance.now())
    signed = now
  }

  function redraw() {
    changed = true
    order()
  }

  const order = () => seen && settings && (asked ??= requestAnimationFrame(step))

  // Once for each picture of the camera, otherwise only when something has changed.
  function step(now) {
    asked = undefined
    if (!seen || !settings) return
    const live = alive()
    const signing = signs.at(now) || drawn.keys // once more when it is gone
    if (live || show || signing) order()
    if (live) camera.wide = settings.kind === 'camera'
    if (!changed && !show && !signing && !(live && (camera.picture?.frame !== drawn.frame || camera.shown !== drawn.shown))) return
    changed = false
    draw(now, live)
  }

  function fit(shot) {
    const { width, height } = videoSize(shot, settings)
    const scale = devicePixelRatio
    const by = Math.min(room.width / width, room.height / height) * scale
    const [w, h] = [Math.max(2, Math.round(width * by)), Math.max(2, Math.round(height * by))]
    if (canvas.width === w && canvas.height === h && canvas.style.width === `${w / scale}px`) return
    Object.assign(canvas, { width: w, height: h })
    Object.assign(canvas.style, { width: `${w / scale}px`, height: `${h / scale}px` })
  }

  function draw(now, live) {
    if (!(room?.width > 0 && room.height > 0)) return
    const alone = settings.kind === 'camera'
    const shot = alone ? undefined : (still ?? empty)
    const part = still && crop
    fit(alone ? (camera?.picture?.frame ?? WAITING) : cutOf(shot, part))
    const place = placeOf(shot ? cutOf(shot, part) : sizeOf(canvas), canvas, settings)
    const face = live ? { ...camera.picture, shown: camera.shown } : undefined
    let look = settings
    let where = settings.kind === 'screen' && fills(place, look) ? spot : undefined
    const keys = signs.at(now)
    drawn = { frame: face?.frame, shown: face?.shown, exact: Boolean(where), keys }
    if (face && !alone) {
      const box = faceBox(where, look, place, canvas)
      drawn.reach = roomIn(canvas, box)
      if (held) {
        box.x = drawn.reach.x + held.x * drawn.reach.width
        box.y = drawn.reach.y + held.y * drawn.reach.height
        if (where) where = { ...where, x: (box.x + box.width / 2 - place.x) / place.width, y: (box.y + box.height / 2 - place.y) / place.height }
        else look = { ...look, faceX: held.x, faceY: held.y }
      }
      drawn.box = box
    }
    const played = play(now, place)
    paint({ shot, crop: part, ...played, face, spot: where, big: alone ? 1 : 0, look, back, keys })
    if (drawn.box && !(played?.area.size < 1) && (hovered || grip || (byKeys && document.activeElement === canvas))) outline(drawn.box)
  }

  function outline({ x, y, width, height }) {
    const gap = 4 * devicePixelRatio
    pen.beginPath()
    pen.roundRect(x - gap, y - gap, width + 2 * gap, height + 2 * gap, cornersOf(settings.faceShape, { width, height }, settings.faceRound) + gap)
    for (const [colour, line] of [['rgb(0 0 0 / 0.35)', 3], ['#fff', 1.5]]) {
      pen.strokeStyle = colour
      pen.lineWidth = line * devicePixelRatio
      pen.stroke()
    }
  }

  // What demo() adds to the picture.
  function play(now, place) {
    if (!show) return
    const { from, zoom, clicks, halo } = show
    const time = now - from
    const when = (moment, act) => {
      if (time >= moment && show.done < moment) act()
    }
    zoom.point(onStage(DEMO.at, place, canvas))
    halo.point(settings.halo && time < DEMO.out ? DEMO.at : undefined)
    if (settings.clicks) for (const click of DEMO.clicks) when(click, () => clicks.add(DEMO.at.x, DEMO.at.y, now))
    if (settings.zoom) for (const turn of [DEMO.closer, DEMO.out]) when(turn, () => zoom.toggle(now))
    show.done = time
    const parts = { area: zoom.step(now), clicks: clicks.at(now), halo: halo.at(now) }
    if (time > DEMO.end && !zoom.moving && !halo.moving) {
      show = undefined
      redraw()
    }
    return parts
  }

  // Moving the face

  const at = ({ offsetX, offsetY }) => [offsetX * devicePixelRatio, offsetY * devicePixelRatio]
  const onFace = (event) => {
    const { box } = drawn
    const [x, y] = at(event)
    return Boolean(box && movable() && x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height)
  }
  function hover(on) {
    if (on === hovered) return
    hovered = on
    canvas.style.cursor = on ? 'grab' : ''
    redraw()
  }
  function move(x, y, done) {
    held = { x, y }
    redraw()
    preview.onmove?.(held, done)
  }
  function drop({ type }) {
    if (!grip) return
    const { moved } = grip
    grip = undefined
    canvas.style.cursor = hovered ? 'grab' : ''
    redraw()
    if (moved) preview.onmove?.(held, true)
    else if (type === 'pointerup') preview.onpick?.()
  }

  const hear = (name, run) => canvas.addEventListener(name, run, { signal: over.signal })
  hear('pointerdown', (event) => {
    byKeys = false
    if (event.button || !onFace(event)) return
    const [x, y] = at(event)
    grip = { x: x - drawn.box.x, y: y - drawn.box.y, from: [x, y] }
    canvas.setPointerCapture(event.pointerId)
    canvas.style.cursor = 'grabbing'
    redraw()
  })
  hear('pointermove', (event) => {
    if (!grip) return hover(onFace(event))
    const [x, y] = at(event)
    if (!grip.moved && Math.hypot(x - grip.from[0], y - grip.from[1]) < STILL * devicePixelRatio) return
    const { reach } = drawn
    const share = (value, from, length) => (length > 0 ? snap(within(0, (value - from) / length, 1)) : 0.5)
    grip.moved = true
    move(share(x - grip.x, reach.x, reach.width), share(y - grip.y, reach.y, reach.height), false)
  })
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) hear(name, drop)
  hear('pointerleave', () => grip || hover(false))
  hear('keydown', (event) => {
    const way = ARROWS[event.key]
    if (!(way || event.key === 'Enter') || !movable() || !drawn.reach || event.ctrlKey || event.altKey || event.metaKey) return
    event.preventDefault()
    if (!way) return event.repeat || preview.onpick?.()
    const { box, reach } = drawn
    const far = event.shiftKey ? 0.1 : 0.02
    byKeys = true
    const go = (value, from, length, step) => (length > 0 ? within(0, (value - from) / length + step * far, 1) : 0.5)
    move(go(box.x, reach.x, reach.width, way[0]), go(box.y, reach.y, reach.height, way[1]), false)
  })
  hear('keyup', (event) => event.key in ARROWS && held && preview.onmove?.(held, true))
  hear('focus', () => {
    byKeys = canvas.matches(':focus-visible')
    redraw()
  })
  hear('blur', redraw)

  const watcher = new ResizeObserver(([{ contentRect }]) => {
    room = contentRect
    redraw()
  })
  watcher.observe(canvas.parentElement)
  const looker = new IntersectionObserver((entries) => {
    seen = entries.at(-1).isIntersecting
    redraw()
  })
  looker.observe(canvas)
  return preview
}
