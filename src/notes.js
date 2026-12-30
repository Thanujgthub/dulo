// What the person wants to say, in a small window to read from while recording. It is not in the video and never gets the
// keyboard. As for the bar, main.js has the window and the elements are made here.
import { button, icon, make } from './kit.js'

const REST = 1000 // after somebody has turned the wheel, in milliseconds
const EYES = 0.3 // people read the line this far below the top. Before they get there nothing has to move

export function openNotes(ui) {
  let room // the window
  let runs = false // the recording goes on
  let held = false // the person has stopped the scrolling
  let at // how far it is scrolled. The page itself keeps only whole pixels, and at first this is above its top
  let last
  let turned = -Infinity // when the wheel was
  let count = 1 // words

  const text = make('p', { dir: 'auto' })
  const sheet = make('div', { className: 'text scroll' }, text)
  const hold = button({ sign: 'pause', tip: 'Stop the scrolling', look: 'small', onclick: () => stopIt(!held) })
  const away = button({ sign: 'x', tip: 'Hide the notes', look: 'small', onclick: () => show(false) })
  const head = make('header', { title: 'Move the notes' }, icon('grip'), make('b', { textContent: 'Notes' }), hold, away)
  const edges = ['right', 'bottom', 'right bottom'].map((edges) => make('i', { data: { edges } }))
  const all = make('main', {}, head, sheet, edges)
  const kept = document.createDocumentFragment() // keeps the elements while there is no window for them
  kept.append(all)

  let raf = 0

  const shown = () => Boolean(room && !room.closed)

  function kick() {
    if (!shown() || raf || !runs || held || !ui.settings.notesSpeed) return
    last = performance.now()
    raf = room.requestAnimationFrame(step)
  }

  function stopIt(on) {
    held = on
    hold.replaceChildren(icon(on ? 'play' : 'pause'))
    hold.title = hold.ariaLabel = on ? 'Go on scrolling' : 'Stop the scrolling'
    if (on) {
      if (raf && room && !room.closed) room.cancelAnimationFrame(raf)
      raf = 0
    } else kick()
  }

  function show(on) {
    if (on === shown()) return
    if (!on) {
      kept.append(all)
      if (raf && room && !room.closed) room.cancelAnimationFrame(raf)
      raf = 0
      const old = room
      room = undefined
      old.name = ''
      old.close()
      return
    }
    room = window.open('about:blank', 'notes')
    if (!room) return
    const page = room.document
    page.title = 'Notes'
    page.documentElement.lang = 'en'
    page.body.dataset.system = document.body.dataset.system
    const { notes, notesSize, notesSpeed } = ui.settings
    text.textContent = notes.trim()
    text.style.fontSize = `${notesSize}px`
    count = Math.max(1, [...new Intl.Segmenter(undefined, { granularity: 'word' }).segment(notes)].filter(({ isWordLike }) => isWordLike).length)
    hold.hidden = !notesSpeed
    const styles = ['kit.css', 'notes.css'].map((name) => new Promise((done) => {
      page.head.append(Object.assign(page.createElement('link'), { rel: 'stylesheet', href: new URL(name, import.meta.url).href, onload: done, onerror: done }))
    }))
    const mine = room
    Promise.all(styles).then(() => {
      if (mine.closed || mine !== room) return
      page.body.append(document.querySelector('svg:has(symbol)').cloneNode(true), all)
      sheet.scrollTop = at ?? 0
      kick()
    })
  }

  // The speed is in words, so the text is as fast as the person speaks, whatever its size and the width of the window.
  function step() {
    raf = 0
    if (!shown()) return
    const now = performance.now()
    const seconds = Math.min(0.1, (now - last) / 1000) || 0
    last = now
    at ??= -EYES * sheet.clientHeight
    if (Math.abs(sheet.scrollTop - Math.max(0, at)) > 1) at = sheet.scrollTop // somebody has moved it
    if (runs && !held && now - turned > REST) {
      at = Math.min(sheet.scrollHeight - sheet.clientHeight, at + (text.offsetHeight / count) * (ui.settings.notesSpeed / 60) * seconds)
      sheet.scrollTop = at
    }
    if (runs && !held && ui.settings.notesSpeed) raf = room.requestAnimationFrame(step)
  }
  sheet.onwheel = () => {
    turned = performance.now()
    kick()
  }

  // Moving the window by its head, and changing its size at its edges

  function drag(element, change) {
    element.onpointerdown = (event) => {
      if (event.button || event.target.closest('button')) return
      element.setPointerCapture(event.pointerId)
      // Not screenX of the window: on Windows that counts a border nobody sees.
      const [x, y] = [event.screenX - event.clientX, event.screenY - event.clientY]
      const { innerWidth: width, innerHeight: height } = room
      element.onpointermove = ({ screenX, screenY }) => window.dulo.placeNotes(change({ x, y, width, height }, screenX - event.screenX, screenY - event.screenY))
    }
    element.onlostpointercapture = () => (element.onpointermove = undefined)
  }
  drag(head, ({ x, y, ...size }, right, down) => ({ x: x + right, y: y + down, ...size }))
  for (const edge of edges) {
    const has = (side) => Number(edge.dataset.edges.includes(side))
    drag(edge, ({ x, y, width, height }, right, down) => ({ x, y, width: width + has('right') * right, height: height + has('bottom') * down }))
  }

  return {
    show,
    get shown() {
      return shown()
    },
    /** Whether there is something to read, and a window for it would not be in the video. */
    get useful() {
      return Boolean(ui.settings.notes.trim()) && (ui.info.canHide || ['window', 'camera'].includes(ui.settings.kind))
    },
    /** A new recording: from the first word. */
    start(on) {
      at = undefined
      if (shown()) sheet.scrollTop = 0
      stopIt(false)
      show(Boolean(on) && this.useful)
    },
    run: (on) => {
      runs = on
      if (on) kick()
      else if (raf && room && !room.closed) {
        room.cancelAnimationFrame(raf)
        raf = 0
      }
    }
  }
}
