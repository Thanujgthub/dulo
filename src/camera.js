// The camera, opened once for all places that show it: the round window on the screen, canvases of the page, and the recording.
import { blocks, listen, openCamera, stop } from './devices.js'
import { createFollow } from './follow.js'
import { createGlass } from './glass.js'
import { drawIris, OPENING } from './iris.js'
import { kindOf } from './scene.js'
import { cornersOf, partOf, sidesOf } from './shapes.js'

// Times are in milliseconds.
const EVERY = 80 // how often to look for the face; while the view moves, in every picture
const WARM = 300 // for how long the light has to stay the same before a picture is worth showing
const PATIENCE = 2500 // the longest wait for that
const REMEMBER = 60_000 // for how long the last view is good for the next start
const LARGEST = 2560 // points of the long side of a picture for behind the person. More would only fill the memory of the graphics chip
const TONES = ['faceLight', 'faceContrast', 'faceWarmth', 'faceVivid']
// Phosphor, MIT, see assets/licenses/phosphor.txt
const NO_CAMERA = 'M251.77,73a8,8,0,0,0-8.21.39L208,97.05V72a16,16,0,0,0-16-16H113.06a8,8,0,0,0,0,16H192v87.63a8,8,0,0,0,16,0V159l35.56,23.71A8,8,0,0,0,248,184a8,8,0,0,0,8-8V80A8,8,0,0,0,251.77,73ZM240,161.05l-32-21.33V116.28L240,95ZM53.92,34.62A8,8,0,1,0,42.08,45.38L51.73,56H32A16,16,0,0,0,16,72V184a16,16,0,0,0,16,16H182.64l19.44,21.38a8,8,0,1,0,11.84-10.76ZM32,184V72H66.28L168.1,184Z'

// What is wrong, by code: for the round window, and for the panel with what to do.
const TROUBLE = {
  missing: ['No camera found', 'No camera found. Plug one in, and it starts by itself.'],
  busy: ['Does not start', 'The camera does not start. Another app may be using it.'],
  blocked: ['Not allowed', blocks('camera')],
  silent: ['No picture', 'The camera sends no picture. Unplug it and plug it in again.'],
  'no-blur': ['Background does not work', 'This computer can’t change what is behind you. Turn the background off to be seen.']
}
const CODES = { NotFoundError: 'missing', OverconstrainedError: 'missing', NotAllowedError: 'blocked', AbortError: 'silent' }

let last = {} // what was shown last, for the next start: { from, shape, view, when }

// The window belongs to this page, so both can use the same picture without a copy. Where it is and how large, main.js decides.
function openRoom() {
  const room = window.open('about:blank', 'face')
  if (!room) return // very rare. The next show() tries again
  const { document } = room
  document.title = 'Your face'
  document.documentElement.lang = 'en'
  document.body.innerHTML = `<main hidden>
    <canvas role="img" aria-label="Your camera"></canvas>
    <p role="status" hidden><svg viewBox="0 0 256 256" aria-hidden="true"><path d="${NO_CAMERA}"/></svg><span></span></p>
  </main>`
  const [disc, canvas, words, sign, text] = ['main', 'canvas', 'p', 'svg', 'span'].map((name) => document.querySelector(name))
  // Without its style, the disc would be a heap of large shapes for a moment.
  document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: new URL('face.css', import.meta.url).href, onload: () => (disc.hidden = false) }))
  return {
    canvas,
    get closed() {
      return room.closed
    },
    /** Shape, ring and shadow, see face.css. */
    dress({ faceShape, faceRound, faceRing, faceRingColour, faceShade }) {
      const round = cornersOf(faceShape, { width: 1, height: 1 }, faceRound)
      const looks = { round, ring: faceRing / 100, 'ring-colour': faceRingColour, shade: faceShade / 100 }
      for (const [name, value] of Object.entries(looks)) disc.style.setProperty(`--${name}`, value)
    },
    say(what, wrong) {
      text.textContent = what
      words.hidden = !what
      sign.toggleAttribute('hidden', !wrong)
    },
    // Without its name: a window with that name that is not quite gone yet would be taken for a new one.
    close: () => ((room.name = ''), room.close())
  }
}

// Tells whether a camera has got used to the light. It starts with dark pictures, or black ones, and needs a moment to find
// the right exposure and colours.
function createMeter() {
  const side = 16
  const pen = new OffscreenCanvas(side, side).getContext('2d', { willReadFrequently: true })
  let before
  let since
  return (frame, now) => {
    pen.drawImage(frame, 0, 0, side, side)
    const light = [0, 0, 0] // red, green and blue, up to 255
    pen.getImageData(0, 0, side, side).data.forEach((value, i) => i % 4 < 3 && (light[i % 4] += value / side ** 2))
    const black = Math.max(...light) < 10
    if (!before || black || light.some((value, i) => Math.abs(value - before[i]) > 6)) [before, since] = [light, now]
    return now - since > WARM
  }
}

// A worker for camera pictures. It gets one at a time: `free` says whether it wants the next. One that fails is let go with
// the picture it has, because a camera has only a few and stands still without them. Then another one tries, and `fresh`
// hears of it, because it knows nothing of what the one before was told.
function employ(file, load, receive, fail, fresh) {
  let worker
  let tries = 3 // without an answer
  const helper = {
    free: false,
    ask(question, more = []) {
      helper.free = false
      worker.postMessage(question, [question.picture, ...more])
    },
    dismiss() {
      tries = 0
      drop()
    }
  }
  function drop() {
    helper.free = false
    worker?.terminate()
    worker = undefined
  }
  async function start() {
    if (!tries) return
    const mine = (worker = new Worker(new URL(file, import.meta.url), { type: 'module' }))
    const lose = (why) => {
      if (worker !== mine) return // it is gone already
      console.warn(`${file} has failed:`, why)
      drop()
      if (--tries) setTimeout(start, 500)
      else fail?.()
    }
    mine.onerror = ({ message }) => lose(message)
    mine.onmessage = ({ data }) => {
      tries = 3
      helper.free = true
      receive(data)
    }
    try {
      const files = await load()
      if (worker !== mine) return
      mine.postMessage(files, [files.wasm, files.model])
      fresh?.()
      helper.free = true
    } catch (error) {
      lose(error)
    }
  }
  start()
  return helper
}

/**
 * `settings` are those of settings.js. `load` gets the files for a worker: 'face' for the one that looks for it, 'person'
 * for the one that changes what is behind. `picture` gets a picture for behind the person as an ImageBitmap.
 */
export function openFace({ settings, load, picture: fetch }) {
  settings = { ...settings }
  const glass = createGlass()
  const lenses = new Map() // the canvases that show it, each with what draws on it and what watches its size
  let room // the round window, while it is there
  let run = 0 // each start of a camera has a number, so that a late answer to an earlier one does no harm
  let stream
  let guide // decides which part of the picture to show, there once the camera is
  let picture
  let looker // the worker that finds faces
  let blurrer // the worker that changes the pictures
  let waiting // for that one: the newest picture
  let back // what it puts behind the person, as in settings.faceBack. Nothing while the first picture for it is on its way
  let wall // that picture
  let hung // a copy of it that the worker has not got yet
  let looked = 0
  let timers = []
  let late // the timer for a camera that sends nothing
  let slow = false // it takes long to start
  let calm // tells whether the light is steady, see createMeter()
  let first // when the first picture came
  let opened // since when people see it. Before, the shutter is closed: no dark picture, and no search for the face
  let code // what is wrong with the camera
  let noBlur = false

  const behind = () => settings.faceBack !== 'none' // the room is not to be seen
  const worked = () => behind() || TONES.some((key) => settings[key]) // the pictures go through blur.js

  const camera = {
    /** Which camera it really is: another one while the picked one is not there. */
    get from() {
      return stream?.getVideoTracks()[0].getSettings().deviceId
    },
    /**
     * The newest picture: { frame, x, y, size }, where the last three are the square around the person, in pixels of the
     * frame. See partOf() in shapes.js for what a shape shows of it. It is not mirrored, apart from a picture behind the
     * person: that one is the right way round after whoever draws it has mirrored it all.
     */
    get picture() {
      return picture
    },
    /** How far the shutter is through its opening, from 0 to 1. */
    get shown() {
      return opened ? Math.min(1, (performance.now() - opened) / OPENING) : 0
    },
    onpicture: undefined, // called for each new one
    // What recorder.js of 0.2.0 asks for. They can go when it reads the settings itself.
    get mirror() {
      return settings.mirror
    },
    get blur() {
      return behind()
    },
    wide: false, // whether all of the camera picture is needed, and not only what the shape shows
    get trouble() {
      const now = code ?? (behind() && noBlur ? 'no-blur' : undefined)
      return now && { code: now, text: TROUBLE[now][1] }
    },
    ontrouble: undefined,
    /** Other settings, at any time. Only another camera or another size of its pictures opens it again. */
    change(news) {
      const before = settings
      settings = { ...settings, ...news }
      const other = (key) => settings[key] !== before[key]
      if (before.faceBack === 'none' && behind()) forget() // it still shows the room
      if (other('faceBack')) hang()
      hire()
      // Naming the camera once more tries it again, when another one stands in for it.
      if (other('faceId') || other('faceHd') || (news.faceId && stream && camera.from !== news.faceId)) start()
      room?.dress(settings)
      tell()
      draw()
    },
    /** Where it is seen: `window` for the round one, `on` for canvases of the page. Each is filled in its own width and height. */
    show({ window: round, on }) {
      if (room && (!round || room.closed)) {
        room.close()
        room = undefined
      }
      if (round && !room) {
        room = openRoom()
        room?.dress(settings)
        tell()
      }
      const wanted = new Set(room ? [room.canvas, ...on] : on)
      for (const [canvas, { watcher }] of lenses) {
        if (wanted.has(canvas)) continue
        watcher.disconnect()
        lenses.delete(canvas)
      }
      for (const canvas of wanted) {
        if (lenses.has(canvas)) continue
        const watcher = new canvas.ownerDocument.defaultView.ResizeObserver(draw)
        watcher.observe(canvas)
        lenses.set(canvas, { pen: canvas.getContext('2d', { alpha: false }), watcher })
      }
      draw()
    },
    close() {
      run++
      looker?.dismiss()
      blurrer?.dismiss()
      leave()
      camera.show({ window: false, on: [] })
      glass.close()
    }
  }

  // What is behind the person needs to know which of all the people is in front, too.
  function hire() {
    if (settings.follow || behind()) looker ??= employ('look.js', () => load('face'), ({ faces, when }) => guide?.see(faces, when))
    if (worked()) blurrer ??= employ('blur.js', async () => ({ ...(await load('person')), warm: behind() }), receive, () => {
      noBlur = true
      if (behind()) forget()
      tell()
    }, hand)
  }

  // Puts what settings.faceBack says behind the person. Until a picture has come, what was there before stays, but never the room.
  let handTurn = 0
  async function hang() {
    const wanted = settings.faceBack
    if (kindOf(wanted) !== 'picture') {
      handTurn++
      hung?.close()
      hung = undefined
      return (back = wanted)
    }
    if (back === 'none') back = undefined
    try {
      const bitmap = await fetch(wanted)
      if (settings.faceBack !== wanted) return
      wall = bitmap
      await hand()
      if (settings.faceBack === wanted) back = wanted
    } catch (error) {
      console.warn(`No picture ${wanted}:`, error)
      if (settings.faceBack === wanted) back = 'blur'
    }
  }

  // The worker gets a copy with its next picture of the camera: ours stays, for a worker that has to start again.
  async function hand() {
    if (!wall) return
    const mine = ++handTurn
    const smaller = Math.min(1, LARGEST / Math.max(wall.width, wall.height))
    const [resizeWidth, resizeHeight] = [Math.round(wall.width * smaller), Math.round(wall.height * smaller)]
    const copy = await createImageBitmap(wall, { resizeWidth, resizeHeight, resizeQuality: 'high' })
    if (mine !== handTurn) return copy.close()
    hung?.close()
    hung = copy
  }

  let told
  function tell() {
    const { trouble } = camera
    if (trouble) room?.say(TROUBLE[trouble.code][0], true)
    else room?.say(slow ? 'Starting the camera' : '', false)
    if (told === trouble?.code) return
    told = trouble?.code
    camera.ontrouble?.()
  }

  // The picture goes through the graphics chip once, as fine as the place that needs the most points. Over it lies the shutter
  // that opens, or it comes softly for people who want less motion.
  function draw() {
    const places = []
    for (const [canvas, lens] of lenses) {
      const scale = canvas.ownerDocument.defaultView?.devicePixelRatio ?? 0
      const [width, height] = [Math.round(canvas.clientWidth * scale), Math.round(canvas.clientHeight * scale)]
      lens.shape = width && height ? width / height : undefined
      if (!lens.shape) continue // not on the screen, or its style is not there yet
      if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height })
      places.push({ pen: lens.pen, width, height, part: picture && partOf(picture, lens.shape, settings.faceCloser) })
    }
    if (!places.length) return
    const { shown } = camera
    const soft = matchMedia('(prefers-reduced-motion: reduce)').matches
    const small = picture && shown ? glass(picture.frame, Math.min(...places.map(({ part, width }) => part.width / width))) : undefined
    for (const { pen, width, height, part } of places) {
      // The blades are made for a circle. Another shape lies inside of one, so that they cover its corners too.
      const across = settings.faceShape === 'circle' && width === height ? width : Math.hypot(width, height)
      const shutter = (open) => {
        pen.save()
        pen.translate((width - across) / 2, (height - across) / 2)
        drawIris(pen, across, open)
        pen.restore()
      }
      if (soft && shown < 1) shutter(0)
      if (small) {
        const { picture: glassy, scale } = small
        pen.save()
        if (soft) pen.globalAlpha = shown
        if (settings.mirror) pen.setTransform(-1, 0, 0, 1, width, 0)
        pen.imageSmoothingQuality = (part.width * scale) / width > 2 ? 'high' : 'low' // a canvas that has to skip points makes edges flicker
        pen.drawImage(glassy, part.x * scale, part.y * scale, part.width * scale, part.height * scale, 0, 0, width, height)
        pen.restore()
      }
      if (!soft) shutter(shown)
    }
  }

  function open() {
    slow = false
    tell()
    opened = performance.now()
    const more = () => {
      draw()
      if (opened && camera.shown < 1) requestAnimationFrame(more)
    }
    more()
  }

  // An answer of the worker. Not shown when it was for another camera, or has something else behind the person than is
  // wanted now: the room that is not to be seen any more, or the colour from before.
  function receive({ frame, about: { run: from, back: with_, ...next } }) {
    if (from === run && guide && worked() && with_ === back) present({ frame, ...next })
    else frame.close()
    blurNext()
  }

  function blurNext() {
    if (!waiting || !blurrer.free) return
    if (hung) waiting.wall = hung
    blurrer.ask(waiting, hung ? [hung] : [])
    waiting = hung = undefined
  }

  function forget() {
    waiting?.picture.close()
    picture?.frame.close()
    waiting = picture = first = opened = undefined
    draw()
  }

  const letGo = () => Promise.all((stream?.getTracks() ?? []).map(stop))

  function leave() {
    clearTimeout(late)
    timers.forEach(clearTimeout)
    const stopping = letGo()
    stream = guide = undefined
    slow = false
    forget()
    return stopping
  }

  // Some cameras hang, and Windows stops them while the computer is locked. Neither says so.
  function stall() {
    code = 'silent'
    letGo() // which ends listen(), so it gets opened again
  }

  function present({ good, ...next }) {
    picture?.frame.close()
    picture = next
    if (good && !opened) open()
    else if (opened) draw()
    try {
      camera.onpicture?.()
    } catch (error) {
      console.error(error)
    }
  }

  // The part of the camera picture that is needed: what the shape of the face shows, and what every canvas shows.
  function needed(view) {
    const { displayWidth: width, displayHeight: height } = view.frame
    if (camera.wide || settings.kind === 'camera') return { x: 0, y: 0, width, height }
    const sides = sidesOf(settings.faceShape, 1)
    const shapes = new Set([sides.width / sides.height, ...[...lenses.values()].map(({ shape }) => shape).filter(Boolean)])
    const parts = [...shapes].map((shape) => partOf(view, shape, settings.faceCloser))
    const [left, top] = [Math.min(...parts.map(({ x }) => x)), Math.min(...parts.map(({ y }) => y))]
    const [right, bottom] = [Math.max(...parts.map((part) => part.x + part.width)), Math.max(...parts.map((part) => part.y + part.height))]
    return { x: left, y: top, width: right - left, height: bottom - top }
  }

  // No picture for so long, and the camera counts as silent. The time also runs out while this page was too busy to take
  // the pictures that wait for it. So it looks a second time, after they have had their turn.
  function expect(ms) {
    clearTimeout(late)
    late = setTimeout(() => (late = setTimeout(stall, 1500)), ms)
  }

  function show(frame) {
    expect(5000)
    if (code) {
      code = undefined
      tell()
    }
    const now = performance.now()
    const [width, height] = [frame.displayWidth, frame.displayHeight]
    const unit = Math.min(width, height)
    const shape = width / height
    if (guide?.shape !== shape) {
      // Some cameras can be turned, and then it starts anew.
      forget()
      const again = last.from === camera.from && last.shape === shape && now - last.when < REMEMBER
      guide = createFollow({ width, height, view: again ? last.view : undefined })
    }
    first ??= now
    guide.on = settings.follow
    const area = guide.step(now)
    const view = { frame, x: area.x * unit, y: area.y * unit, size: area.size * unit }
    // Worth showing is a picture with the right light that shows the person. What is behind them has to know that person as
    // well, or it would leave those who are further back. The guide itself knows when to stop looking.
    const light = opened || calm(frame, now)
    const enough = now - first > PATIENCE
    const good = Boolean(opened || (guide.ready && (light || enough) && (!behind() || guide.faces.length || enough)))
    if (opened) last = { from: camera.from, shape, view: area, when: now }
    if ((settings.follow || behind()) && looker.free && (guide.moving || now - looked >= EVERY)) {
      looked = now
      looker.ask({ picture: frame.clone(), area: guide.area(), when: now })
    }
    waiting?.picture.close()
    waiting = undefined
    // Without the worker, the light and the colours stay as they are. The room does not come back.
    if (!worked() || (noBlur && !behind())) return present({ ...view, good })
    if (noBlur || !back) return frame.close()
    const part = needed(view)
    const look = { ...Object.fromEntries(['faceBlur', 'mirror', ...TONES].map((key) => [key, settings[key]])), faceBack: back }
    const about = { x: view.x - part.x, y: view.y - part.y, size: view.size, good, run, back }
    waiting = { picture: frame, part, faces: guide.faces, when: now, look, about }
    blurNext()
  }

  async function start() {
    const mine = ++run
    const stopping = leave()
    calm = createMeter()
    timers = [setTimeout(() => {
      slow = !opened
      tell()
    }, PATIENCE)]
    try {
      await stopping
      if (mine !== run) return
      const got = await openCamera(settings.faceId, settings.faceHd)
      if (mine !== run) return got.getTracks().forEach((track) => stop(track))
      stream = got
      expect(15_000) // some take long to wake up
      await listen(stream.getVideoTracks()[0], (frame) => (mine === run ? show(frame) : frame.close()))
      // Unplugged, or its driver has crashed: take the camera that is there then.
    } catch (error) {
      if (mine !== run) return
      console.warn('No camera:', error)
      code = CODES[error.name] ?? 'busy'
    }
    if (mine !== run) return
    leave()
    tell()
    timers = [setTimeout(start, 2000)] // it may be plugged in, or the other app may let go of it
  }

  hang()
  hire()
  start()
  return camera
}
