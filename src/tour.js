// Quick in-place spotlight guide on the Record home page: highlights each main control and explains what it does.
import { writeKeys } from './keys.js'
import { make, say } from './kit.js'
import { KEYS } from './settings.js'

const PAD = 6 // space around the highlighted button(s)
const GAP = 12 // gap between the highlight and the callout box
const EDGE = 12 // minimum distance from window edges
const TOP = 54 // clear the 48px OS title bar

const clamp = (low, value, high) => Math.max(low, Math.min(value, Math.max(low, high)))

export function openTour(ui) {
  const mac = ui.info.platform === 'darwin'
  const spot = document.getElementById('tour-spot')
  const card = document.getElementById('tour')
  const stepText = document.getElementById('tour-step')
  const title = document.getElementById('tour-title')
  const text = document.getElementById('tour-text')
  const back = document.getElementById('tour-back')
  const next = document.getElementById('tour-next')
  const closeButton = document.getElementById('tour-close')
  const recordPage = document.querySelector('[data-in="record"]')

  const STEPS = [
    {
      target: '[data-in="record"] .above > .row',
      side: 'bottom-start',
      title: 'What to record',
      text: () => ['Pick your whole screen, one app window, a custom area you drag out, or camera only.']
    },
    {
      target: '[data-in="record"] > footer .split',
      side: 'top-start',
      title: 'Camera, mic & computer sound',
      text: () => ['Click any button to turn it on or off. Open the arrow beside Camera or Mic to choose your device or blur and change what is behind you.']
    },
    {
      target: '[data-in="record"] > aside .tabs',
      side: 'left-start',
      prepare() {
        if (recordPage.classList.contains('folded')) recordPage.querySelector('.above > button.icon')?.click()
      },
      title: 'Looks, zoom & speaker notes',
      text: () => [
        ui.info.canHide
          ? 'Choose a one-click Look or wallpaper, let the camera follow your face, turn on smart zoom and live screen drawing, or add private speaker notes.'
          : 'Choose a one-click Look or wallpaper, let the camera follow your face, or turn on smart zoom and live screen drawing. Speaker notes are there for “One window” and “Only me”.'
      ]
    },
    {
      target: '[data-in="record"] > footer > button.plain, [data-in="record"] > footer > .record',
      side: 'top-end',
      title: 'Countdown & Record',
      text: () => [
        'Set a short countdown or turn it off, then press Record — or press ',
        make('span', { className: 'keys' }, writeKeys(ui.settings.keys ?? KEYS.keys, mac, 'kbd')),
        ' from any app to start and stop.'
      ]
    },
    {
      target: '#float',
      side: 'bottom-end',
      title: 'Floating bar',
      text: () => [
        'Switches Dulo to a small bar that stays on top of other windows. While recording, pause, zoom, draw on the screen, or mute from there.',
        mac ? ' It can be in a video of the screen. Dulo’s menu next to the clock can hide it.' : ''
      ]
    },
    {
      target: 'header [data-view-to="videos"]',
      side: 'bottom-start',
      title: 'Videos & temporary links',
      text: () => ['Find every recording here. Cut the start and end in a second without losing quality, or share an online link that closes by itself.']
    }
  ]

  let at = -1
  let frame = 0
  const observer = new ResizeObserver(() => at >= 0 && schedule())

  function boxOf(selector) {
    const boxes = [...document.querySelectorAll(selector)].filter(ui.seen).map((el) => el.getBoundingClientRect())
    if (!boxes.length) return
    return {
      left: Math.min(...boxes.map((b) => b.left)),
      top: Math.min(...boxes.map((b) => b.top)),
      right: Math.max(...boxes.map((b) => b.right)),
      bottom: Math.max(...boxes.map((b) => b.bottom))
    }
  }

  function paint(index) {
    const step = STEPS[index]
    say(stepText, `${index + 1} of ${STEPS.length}`)
    say(title, step.title)
    text.replaceChildren(...step.text())
    back.hidden = index === 0
    say(next, index === STEPS.length - 1 ? 'Done' : 'Next')
  }

  function place() {
    if (at < 0) return
    const step = STEPS[at]
    step.prepare?.()
    const target = boxOf(step.target)
    if (!target) return
    const sl = Math.max(2, Math.round(target.left - PAD))
    const st = Math.max(2, Math.round(target.top - PAD))
    const sr = Math.min(innerWidth - 2, Math.round(target.right + PAD))
    const sb = Math.min(innerHeight - 2, Math.round(target.bottom + PAD))
    const sw = Math.max(0, sr - sl)
    const sh = Math.max(0, sb - st)
    Object.assign(spot.style, { left: `${sl}px`, top: `${st}px`, width: `${sw}px`, height: `${sh}px` })

    const box = card.getBoundingClientRect()
    let left = sl
    let top = st
    if (step.side === 'bottom-start') {
      left = sl
      top = st + sh + GAP
    } else if (step.side === 'bottom-end') {
      left = sl + sw - box.width
      top = st + sh + GAP
    } else if (step.side === 'top-start') {
      left = sl
      top = st - box.height - GAP
    } else if (step.side === 'top-end') {
      left = sl + sw - box.width
      top = st - box.height - GAP
    } else if (step.side === 'left-start') {
      left = sl - box.width - GAP
      top = st
    }
    left = Math.round(clamp(EDGE, left, innerWidth - box.width - EDGE))
    top = Math.round(clamp(TOP, top, innerHeight - box.height - EDGE))
    Object.assign(card.style, { left: `${left}px`, top: `${top}px` })
  }

  function schedule() {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(place)
  }

  function go(index, focus = true) {
    const first = at < 0
    at = index
    paint(index)
    if (first) {
      spot.classList.add('jump')
      spot.hidden = card.hidden = false
      place()
      spot.getBoundingClientRect() // commit initial geometry before enabling transitions
      spot.classList.remove('jump')
      observer.observe(recordPage)
      addEventListener('resize', schedule)
    } else {
      place()
      schedule()
    }
    if (focus) title.focus({ preventScroll: true })
  }

  function open(index = 0) {
    if (ui.view !== 'record' || ui.form !== 'studio' || ui.busy) return
    go(clamp(0, index, STEPS.length - 1))
  }

  function close() {
    if (at < 0) return
    at = -1
    cancelAnimationFrame(frame)
    observer.disconnect()
    removeEventListener('resize', schedule)
    spot.hidden = card.hidden = true
    if (ui.settings.welcome === 'tour') ui.change({ welcome: 'done' })
  }

  function advance() {
    if (at < STEPS.length - 1) go(at + 1)
    else close()
  }

  function retreat() {
    if (at > 0) go(at - 1)
  }

  back.onclick = retreat
  next.onclick = advance
  closeButton.onclick = close

  addEventListener('keydown', (event) => {
    if (at < 0 || event.defaultPrevented || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return
    if (document.querySelector('dialog[open], :popover-open')) return
    if (event.key === 'Escape') close()
    else if (event.key === 'ArrowRight') advance()
    else if (event.key === 'ArrowLeft') retreat()
    else return
    event.preventDefault()
  })

  return {
    open,
    close,
    show(view, detail) {
      if (view !== 'record') close()
      else if (detail?.tour) open()
    },
    changed() {
      if (at < 0) return
      if (ui.view !== 'record' || ui.form !== 'studio' || ui.busy) return close()
      paint(at)
      schedule()
    }
  }
}
