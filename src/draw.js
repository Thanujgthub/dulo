import { getStroke } from '../node_modules/perfect-freehand/dist/esm/index.mjs'

const $ = (id) => document.getElementById(id)
const ink = $('ink') // what is finished
const live = $('live') // what grows under the pointer
const ring = $('ring')
const still = matchMedia('(prefers-reduced-motion: reduce)')
const tools = ['pen', 'marker', 'arrow', 'box']
const done = [] // oldest first
const STAYS = 4000 // how long something that fades is there first

let tool = 'pen'
let colour = '#ff3b30'
let fades = false // what is drawn goes away by itself
let drawing
let pointer // where the ring belongs
let waiting = false
let size = [0, 0] // in screen pixels

const at = ({ clientX, clientY, pressure }) => [clientX, clientY, pressure]
const straight = ({ tool }) => tool === 'arrow' || tool === 'box'
const nothing = (thing) => straight(thing) && Math.hypot(thing.points.at(-1)[0] - thing.points[0][0], thing.points.at(-1)[1] - thing.points[0][1]) < 3

// Curves through the middle of each pair of points, so that no corner shows.
function curve(points) {
  const path = new Path2D()
  path.moveTo(points[0][0], points[0][1])
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i]
    path.quadraticCurveTo(x, y, (x + points[i + 1][0]) / 2, (y + points[i + 1][1]) / 2)
  }
  const [x, y] = points.at(-1)
  path.lineTo(x + 0.01, y) // a line of no length would not show at all
  return path
}

function arrow(to, [x, y], [tipX, tipY]) {
  const length = Math.hypot(tipX - x, tipY - y)
  const small = Math.min(1, length / 40) // a short arrow shrinks as a whole
  const [dx, dy] = [(tipX - x) / length, (tipY - y) / length]
  const back = (far, side) => [tipX - dx * far * small - dy * side * small, tipY - dy * far * small + dx * side * small]
  to.lineWidth = 5 * Math.max(small, 0.5)
  to.beginPath()
  to.moveTo(x, y)
  to.lineTo(...back(14, 0))
  to.stroke()
  to.lineWidth = 2 * small // rounds the corners of the head
  to.beginPath()
  to.moveTo(tipX, tipY)
  to.lineTo(...back(20, 10))
  to.lineTo(...back(15, 0))
  to.lineTo(...back(20, -10))
  to.closePath()
  to.fill()
  to.stroke()
}

function paint(to, thing) {
  if (nothing(thing)) return
  const { tool, colour, points, real } = thing
  to.fillStyle = to.strokeStyle = colour
  to.lineCap = to.lineJoin = 'round'
  to.globalAlpha = tool === 'marker' ? 0.4 : 1
  if (tool === 'pen') {
    const thinning = real ? 0.6 : 0.3 // a fast mouse must not starve the line
    const outline = getStroke(points, { size: 6, thinning, smoothing: 0.6, streamline: 0.35, simulatePressure: !real, last: true })
    to.fill(curve(outline))
  } else if (tool === 'marker') {
    to.lineWidth = 22
    to.stroke(curve(points)) // one call for the whole line, so a crossing gets no darker
  } else if (tool === 'box') {
    const [[x, y], [endX, endY]] = points
    const [width, height] = [Math.abs(endX - x), Math.abs(endY - y)]
    to.lineWidth = 5
    to.beginPath()
    to.roundRect(Math.min(x, endX), Math.min(y, endY), width, height, Math.min(8, width / 4, height / 4))
    to.stroke()
  } else arrow(to, ...points)
}

// Screen

const wipe = (canvas) => canvas.getContext('2d').clearRect(0, 0, ...size)

function fit(canvas) {
  ;[canvas.width, canvas.height] = size
  const to = canvas.getContext('2d')
  to.scale(devicePixelRatio, devicePixelRatio)
  return to
}

function redraw() {
  const to = ink.getContext('2d')
  wipe(ink)
  for (const thing of done) paint(to, thing)
}

function frame() {
  waiting = false
  if (drawing) {
    wipe(live)
    paint(live.getContext('2d'), drawing)
  }
  ring.hidden = !pointer
  if (pointer) ring.style.translate = `${pointer.clientX}px ${pointer.clientY}px`
}

function soon() {
  if (waiting) return
  waiting = true
  requestAnimationFrame(frame)
}

function dress() {
  ring.style.width = ring.style.height = `${tool === 'marker' ? 22 : 10}px`
  ring.style.borderColor = colour
}

// Drawing

function add(event) {
  // shortcut: a stroke is redrawn from its start every frame, so bake its older part when lines far beyond 5000 points lag.
  if (straight(drawing)) drawing.points[1] = at(event)
  else drawing.points.push(at(event))
}

function finish() {
  if (!drawing) return
  if (!nothing(drawing)) {
    const thing = drawing
    done.push(thing)
    paint(ink.getContext('2d'), thing)
    if (fades) setTimeout(() => done.includes(thing) && leave(done.splice(done.indexOf(thing), 1), 700), STAYS)
  }
  drawing = undefined
  wipe(live)
}

function remove(all) {
  finish() // the line under the pointer counts as the newest
  const gone = done.splice(all ? 0 : -1)
  if (gone.length) leave(gone, 150)
}

function leave(gone, duration) {
  if (!still.matches) {
    const ghost = document.createElement('canvas')
    live.before(ghost)
    const to = fit(ghost)
    for (const thing of gone) paint(to, thing)
    ghost.animate({ opacity: [1, 0] }, { duration, fill: 'forwards' }).onfinish = () => ghost.remove()
  }
  redraw()
}

addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || drawing) return
  document.body.setPointerCapture(event.pointerId)
  drawing = { id: event.pointerId, tool, colour, real: event.pointerType === 'pen', points: [at(event)] }
  pointer = event
  soon()
})

addEventListener('pointermove', (event) => {
  if (drawing) {
    if (event.pointerId !== drawing.id) return
    // With a second mouse button held, letting go of the first sends no pointerup.
    if (!(event.buttons & 1)) finish()
    else {
      const all = event.getCoalescedEvents()
      for (const each of all.length ? all : [event]) add(each)
    }
  }
  pointer = event
  soon()
})

addEventListener('pointerup', ({ pointerId, clientX, clientY }) => {
  if (pointerId !== drawing?.id) return
  add({ clientX, clientY, pressure: drawing.points.at(-1)[2] }) // a lifted pen reports no pressure
  finish()
})

for (const type of ['pointercancel', 'lostpointercapture']) {
  addEventListener(type, ({ pointerId }) => pointerId === drawing?.id && finish())
}

document.documentElement.addEventListener('pointerleave', ({ pointerId }) => {
  if (drawing && pointerId !== drawing.id) return
  pointer = undefined
  soon()
})

addEventListener('contextmenu', (event) => event.preventDefault())

window.dulo.on('draw', (command) => {
  if (tools.includes(command?.tool)) tool = command.tool
  if (/^#[0-9a-f]{6}$/i.test(command?.colour)) colour = command.colour
  if (typeof command?.fades === 'boolean') fades = command.fades
  dress()
  if (command?.clear === true) {
    pointer = undefined // hidden windows get no pointerleave
    remove(true)
    soon()
  } else if (command?.undo === true) remove(false)
})

// Watching screen pixels also reports a change of scale alone.
new ResizeObserver(([{ contentRect }]) => {
  size = [contentRect.width, contentRect.height].map((side) => Math.round(side * devicePixelRatio))
  fit(ink)
  fit(live)
  redraw()
  if (drawing) soon()
}).observe(ink, { box: 'device-pixel-content-box' })

dress()
