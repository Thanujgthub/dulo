// The player on the page of a video, with controls of its own, and below it the strip to cut the start and the end.
import { button, icon, make, say } from './kit.js'
import { clock } from './words.js'

const LEAST = 0.5 // seconds that have to stay after a cut
const NEAR = 0.05 // closer than this to the start or the end is not a cut
const STEP = 5 // seconds, for the arrow keys
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2]
const PATIENCE = 4000 // for a picture out of a video, in milliseconds
const IDLE = 2500

/** Lets go of the file: it can be deleted then, and its sound does not end up in the next recording. */
export function letGo(video) {
  if (!video.hasAttribute('src')) return
  video.pause()
  video.removeAttribute('src')
  video.load()
}

const heard = (video, name) =>
  new Promise((done, failed) => {
    const stop = new AbortController()
    const end = (run, value) => () => {
      clearTimeout(late)
      stop.abort()
      run(value)
    }
    const late = setTimeout(end(failed, new Error(`no ${name}`)), PATIENCE)
    video.addEventListener(name, end(done), stop)
    video.addEventListener('error', end(failed, new Error('unreadable')), stop)
  })

/** Opens a film out of sight, only to take pictures from it. It has to be let go of afterwards. */
export async function peek(video, url) {
  Object.assign(video, { muted: true, preload: 'auto', src: url })
  await heard(video, 'loadedmetadata')
}

export async function pictureAt(video, time) {
  const there = heard(video, 'seeked')
  video.currentTime = time
  await there
}

/** "0:03.4" */
const exact = (seconds) => `${clock(Math.round(seconds * 10) * 100)}.${Math.round(seconds * 10) % 10}`

/**
 * known(): the film knows its length and size. drag(): takes the file into another app. cut({ from, to }): saves a shorter one.
 * startsOf(): the seconds where a shorter one can start.
 */
export function openFilm(ui, { known, drag, cut, broken, startsOf }) {
  const film = make('video', { ariaLabel: 'Your video', draggable: true, preload: 'auto' })
  let url
  let start = 0 // where to go on when it opens
  let from = 0
  let to = 0
  let starts // where the shorter video can start, undefined until that is known
  let saving = false

  // The controls

  const play = make('button', { className: 'icon', onclick: () => toggle() }, icon('play'), icon('pause'))
  const time = make('span', { className: 'time' })
  const seek = make('input', { type: 'range', min: 0, max: 1, step: 'any', value: 0, ariaLabel: 'Position' })
  const mute = make('button', { className: 'icon', onclick: () => (film.muted = !film.muted) }, icon('volume'), icon('volume-off'))
  const volume = make('input', { type: 'range', min: 0, max: 1, step: 0.05, value: 1, ariaLabel: 'Volume' })
  const speeds = SPEEDS.map((one) => make('option', { value: one, textContent: `${one}×`, selected: one === 1 }))
  const speed = make('select', { title: 'Speed', ariaLabel: 'Speed' }, speeds)
  const full = button({ sign: 'full', tip: 'Full screen (F)', onclick: () => screen() })
  const controls = make('div', { className: 'controls' }, play, time, seek, mute, volume, speed, full)
  play.dataset.first = ''
  const player = make('div', { className: 'player' }, make('div', { className: 'screen' }, film), controls)

  const lengthOf = () => (Number.isFinite(film.duration) ? film.duration : 0)

  let frame
  function drawPosition() {
    cancelAnimationFrame(frame)
    const { currentTime, paused } = film
    const length = lengthOf()
    // Only what stays is played, so that one hears and sees the cut.
    if (!paused && !film.seeking && isCut() && currentTime >= to) film.pause()
    const at = length ? currentTime / length : 0
    player.classList.toggle('playing', !paused)
    play.title = play.ariaLabel = paused ? 'Play' : 'Pause'
    say(time, isCut() ? `${exact(currentTime)} / ${exact(length)}` : `${clock(currentTime * 1000)} / ${clock(length * 1000)}`)
    seek.value = at
    seek.style.setProperty('--at', at)
    strip.style.setProperty('--now', at)
    seek.setAttribute('aria-valuetext', `${clock(currentTime * 1000)} of ${clock(length * 1000)}`)
    if (!film.paused) frame = requestAnimationFrame(drawPosition)
  }

  function drawVolume() {
    const at = film.muted ? 0 : film.volume
    volume.value = at
    volume.style.setProperty('--at', at)
    mute.classList.toggle('off', !at)
    mute.title = mute.ariaLabel = at ? 'Sound off (M)' : 'Sound on (M)'
  }

  function toggle() {
    if (!film.paused) return film.pause()
    if (isCut() && (film.currentTime < from - NEAR || film.currentTime >= to - NEAR)) film.currentTime = from
    film.play().catch(() => {}) // onerror says what is wrong with a film
  }

  // A film cannot keep up with a hand, so it goes to the newest place when it has arrived at the one before.
  let wanted
  function go(seconds) {
    const place = Math.min(lengthOf(), Math.max(0, seconds))
    if (film.seeking) wanted = place
    else film.currentTime = place
  }
  film.onseeked = () => {
    if (wanted !== undefined) film.currentTime = wanted
    wanted = undefined
    drawPosition()
  }

  const screen = () => (document.fullscreenElement ? document.exitFullscreen() : player.requestFullscreen()).catch(() => {})
  let idle
  player.onpointermove = player.onfullscreenchange = () => {
    clearTimeout(idle)
    player.classList.remove('idle')
    if (document.fullscreenElement) idle = setTimeout(() => player.classList.toggle('idle', !film.paused), IDLE)
  }

  film.onplay = film.onpause = film.onseeking = film.ontimeupdate = film.onemptied = drawPosition
  film.onvolumechange = drawVolume
  film.onclick = toggle
  film.ondblclick = screen
  film.ondragstart = drag
  film.onerror = () => url && broken()
  film.onloadedmetadata = () => {
    film.style.setProperty('--shape', film.videoWidth / film.videoHeight || 16 / 9)
    if (start) film.currentTime = start
    start = 0
    from = 0
    to = lengthOf()
    drawPosition()
    drawCut()
    findStarts()
    takeStrip()
    known({ seconds: lengthOf(), width: film.videoWidth, height: film.videoHeight })
  }
  seek.oninput = () => go(seek.value * lengthOf())
  volume.oninput = () => Object.assign(film, { volume: volume.value, muted: volume.value === '0' })
  speed.onchange = () => (film.playbackRate = film.defaultPlaybackRate = Number(speed.value)) // the next film starts with the default one

  // The strip

  const canvas = make('canvas')
  const track = make('div', { className: 'track' }, canvas, ['gone', 'gone last', 'kept', 'now'].map((className) => make('i', { className })))
  const handles = ['Start of the video', 'End of the video'].map((ariaLabel, i) =>
    make('div', { className: i ? 'handle last' : 'handle', role: 'slider', tabIndex: 0, ariaLabel })
  )
  track.append(...handles)
  const strip = make('div', { className: 'strip' }, track)
  const stays = make('span', { className: 'stays' })
  const reset = button({ name: 'Undo the cut', look: 'plain', onclick: () => setCut(0, lengthOf()) })
  const save = make('button', { textContent: 'Save as new video' })
  const line = make('div', { className: 'line' }, icon('cut'), stays, reset, save)
  const cutter = make('section', { className: 'cutter', ariaLabel: 'Cut the video' }, line, strip)

  const isCut = () => from > NEAR || to < lengthOf() - NEAR

  async function findStarts() {
    const mine = url
    const found = await startsOf().catch((error) => console.warn('This video cannot be cut:', error))
    if (mine !== url || !found) return
    starts = found
    if (isCut()) setCut(startNear(from), to)
    else drawCut()
  }

  /** A shorter video cannot start anywhere, and must not hold anything from before its start. So the page shows only what is possible. */
  function startNear(seconds) {
    if (!starts) return seconds
    const far = (time) => Math.abs(time - seconds)
    return starts.filter((time) => time <= to - LEAST).reduce((best, time) => (far(time) < far(best) ? time : best), starts[0] ?? 0)
  }

  function setCut(first, last) {
    from = first
    to = last
    drawCut()
    drawPosition()
  }

  function drawCut() {
    const length = lengthOf()
    const cuts = isCut()
    strip.style.setProperty('--from', length ? from / length : 0)
    strip.style.setProperty('--to', length ? to / length : 1)
    const how = starts?.length === 1 ? 'Drag the right end to cut the end. The start of this video cannot be cut.'
      : 'Drag the two ends to cut the start and the end. The start moves in steps.'
    say(stays, cuts ? `${exact(from)} to ${exact(to)} · ${exact(to - from)} stays` : how)
    const had = document.activeElement
    reset.hidden = save.hidden = !cuts
    save.disabled = !starts
    if (!cuts && [reset, save].includes(had)) handles[0].focus()
    ;[from, to].forEach((value, i) => {
      Object.assign(handles[i], { ariaValueMin: 0, ariaValueMax: length.toFixed(1), ariaValueNow: value.toFixed(1), ariaValueText: exact(value) })
    })
  }

  /** Moves one end, and the player shows what is there. */
  function move(last, seconds) {
    film.pause()
    if (last) {
      from = startNear(from) // also without a cut there, a video may not be able to start at 0
      setCut(from, Math.min(lengthOf(), Math.max(from + LEAST, seconds)))
    } else setCut(startNear(Math.max(0, Math.min(to - LEAST, seconds))), to)
    go(last ? to : from)
  }

  const secondsAt = ({ clientX }) => {
    const { left, width } = track.getBoundingClientRect()
    return ((clientX - left) / width) * lengthOf()
  }

  /** Follows the pointer from `element` until it is let go. */
  function drags(element, follow) {
    element.onpointerdown = (event) => {
      if (event.button || saving) return
      event.stopPropagation()
      element.setPointerCapture(event.pointerId)
      const run = follow(event)
      element.onpointermove = run
      element.onpointerup = element.onpointercancel = () => (element.onpointermove = null)
    }
  }
  handles.forEach((handle, last) => {
    // It stays below the pointer where it was taken.
    drags(handle, (event) => {
      const off = secondsAt(event) - (last ? to : from)
      return (next) => move(last, secondsAt(next) - off)
    })
    handle.onkeydown = (event) => {
      const now = last ? to : from
      const far = event.shiftKey ? 1 : 0.1
      const [less, more] = last || !starts ? [now - far, now + far]
        : [starts.findLast((time) => time < now) ?? now, starts.find((time) => time > now) ?? now]
      const next = { ArrowRight: more, ArrowUp: more, ArrowLeft: less, ArrowDown: less, Home: 0, End: lengthOf() }[event.key]
      if (next === undefined || saving) return
      event.preventDefault()
      move(last, next)
    }
  })
  drags(track, (event) => {
    go(secondsAt(event))
    return (next) => go(secondsAt(next))
  })

  save.onclick = async () => {
    if (saving) return
    saving = true
    film.pause()
    say(save, 'Saving…')
    await cut({ from, to })
    saving = false
    say(save, 'Save as new video')
  }

  // The small pictures
  let helper = make('video')
  let taking = 0
  let taken = '' // of which film, and how wide
  async function takeStrip() {
    const { clientWidth: width, clientHeight: height } = canvas
    const now = `${url} ${width}`
    if (!width || !lengthOf() || taken === now) return
    taken = now
    const mine = ++taking
    const length = lengthOf()
    const count = Math.max(1, Math.round(width / Math.max(64, (height * film.videoWidth) / film.videoHeight)))
    const pen = canvas.getContext('2d')
    letGo(helper)
    const video = (helper = make('video')) // a new one, so that nothing hears what the one before still says
    try {
      await peek(video, url)
      for (let i = 0; i < count; i++) {
        await pictureAt(video, ((i + 0.5) / count) * length)
        if (mine !== taking) return letGo(video)
        // The old pictures stay until the first new one is there.
        if (!i) Object.assign(canvas, { width: width * devicePixelRatio, height: height * devicePixelRatio })
        cover(pen, video, Math.round((i * canvas.width) / count), 0, Math.ceil(canvas.width / count), canvas.height)
      }
    } catch (error) {
      if (mine === taking) console.warn('No small pictures:', error.message)
    }
    letGo(video)
  }
  let later
  new ResizeObserver(() => {
    clearTimeout(later)
    later = setTimeout(takeStrip, 200)
  }).observe(canvas)

  // Keys

  document.addEventListener('keydown', (event) => {
    const { key, target } = event
    if (!url || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return
    if (document.querySelector('dialog[open], :popover-open')) return
    if (target !== seek && target.matches('input, select, [role="slider"]')) return
    const run = {
      ' ': target.tagName !== 'BUTTON' && (() => event.repeat || toggle()),
      ArrowRight: () => go((wanted ?? film.currentTime) + STEP),
      ArrowLeft: () => go((wanted ?? film.currentTime) - STEP),
      f: screen,
      m: () => (film.muted = !film.muted)
    }[key.length === 1 ? key.toLowerCase() : key]
    if (!run) return
    event.preventDefault()
    run()
  })

  drawVolume()

  return {
    player,
    cutter,
    get time() {
      return film.currentTime
    },
    open(next, at = 0) {
      url = next
      start = at
      from = to = 0
      starts = wanted = undefined
      canvas.width = 0
      taken = ''
      film.src = url
      drawPosition()
      drawCut()
    },
    close() {
      url = undefined
      taking++
      if (document.fullscreenElement) document.exitFullscreen()
      letGo(film)
      letGo(helper)
    },
    pause: () => film.pause()
  }
}

/** Fills a rectangle with the middle of a picture. */
export function cover(pen, video, x, y, width, height) {
  const scale = Math.max(width / video.videoWidth, height / video.videoHeight)
  const [w, h] = [width / scale, height / scale]
  pen.drawImage(video, (video.videoWidth - w) / 2, (video.videoHeight - h) / 2, w, h, x, y, width, height)
}
