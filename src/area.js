const query = new URLSearchParams(location.search)
const outline = query.get('outline') === 'true'
const area = JSON.parse(query.get('area')) ?? { x: 0.15, y: 0.15, width: 0.7, height: 0.7 }
const box = document.querySelector('#selection')
const actions = document.querySelector('#actions')
const size = document.querySelector('output')
const hint = document.querySelector('p')
const limit = (value, min, max) => Math.min(max, Math.max(min, value))
const pixels = (value) => value + 'px'
const least = 32
const inset = Number(query.get('top')) || 0 // what the system covers at the top
let rect
let drag

function layout() {
  rect = {
    x: Math.round(area.x * innerWidth), y: Math.round(area.y * innerHeight),
    width: Math.round(area.width * innerWidth), height: Math.round(area.height * innerHeight)
  }
  paint()
}

function paint() {
  const { x, y, width, height } = rect
  Object.assign(box.style, { left: pixels(x), top: pixels(y), width: pixels(width), height: pixels(height) })
  if (outline) return
  const real = (n) => Math.round(n * devicePixelRatio)
  size.value = real(width) + ' × ' + real(height) + ' px'
  const below = y + height + 14
  const above = y - actions.offsetHeight - 14
  const top = below + actions.offsetHeight <= innerHeight ? below : above >= 0 ? above : y + height - actions.offsetHeight - 16
  actions.style.top = pixels(limit(top, 0, innerHeight - actions.offsetHeight))
  actions.style.left = pixels(limit(x + width - actions.offsetWidth, 0, innerWidth - actions.offsetWidth))
  hint.hidden = Math.min(top, y) < 72 + inset
}

function move(before, dx, dy) {
  rect.x = limit(before.x + dx, 0, innerWidth - rect.width)
  rect.y = limit(before.y + dy, 0, innerHeight - rect.height)
}

function stretch(before, dir, dx, dy) {
  const { x, y, width, height } = before
  if (dir.includes('e')) rect.width = limit(width + dx, least, innerWidth - x)
  if (dir.includes('s')) rect.height = limit(height + dy, least, innerHeight - y)
  if (dir.includes('w')) {
    rect.x = limit(x + dx, 0, x + width - least)
    rect.width = width + x - rect.x
  }
  if (dir.includes('n')) {
    rect.y = limit(y + dy, 0, y + height - least)
    rect.height = height + y - rect.y
  }
}

function change({ clientX, clientY }) {
  if (!drag) return
  const { x, y, before, dir } = drag
  const dx = clientX - x
  const dy = clientY - y
  if (dir === 'move') move(before, dx, dy)
  else if (dir) stretch(before, dir, dx, dy)
  else {
    rect.width = limit(Math.abs(dx), least, dx < 0 ? Math.max(least, x) : Math.max(least, innerWidth - x))
    rect.height = limit(Math.abs(dy), least, dy < 0 ? Math.max(least, y) : Math.max(least, innerHeight - y))
    move({ x, y }, dx < 0 ? -rect.width : 0, dy < 0 ? -rect.height : 0)
  }
  paint()
}

function accept() {
  const { x, y, width, height } = rect
  window.dulo.selected({ x: x / innerWidth, y: y / innerHeight, width: width / innerWidth, height: height / innerHeight })
}

function choose() {
  for (const dir of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) {
    const handle = document.createElement('i')
    handle.dataset.dir = dir
    handle.style.left = dir.includes('e') ? '100%' : dir.includes('w') ? '0' : '50%'
    handle.style.top = dir.includes('s') ? '100%' : dir.includes('n') ? '0' : '50%'
    handle.style.cursor = dir + '-resize'
    box.append(handle)
  }
  addEventListener('pointerdown', ({ target, button, pointerId, clientX: x, clientY: y }) => {
    if (button || actions.contains(target)) return
    drag = { x, y, before: { ...rect }, dir: target === box ? 'move' : target.dataset.dir }
    document.body.setPointerCapture(pointerId)
  })
  addEventListener('pointermove', change)
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) addEventListener(name, () => (drag = undefined))
  addEventListener('keydown', (event) => {
    const { key, shiftKey } = event
    if (key === 'Escape') return window.dulo.selected()
    if (key === 'Enter') {
      event.preventDefault()
      return accept()
    }
    if (!key.startsWith('Arrow')) return
    event.preventDefault()
    const dx = Number(key === 'ArrowRight') - Number(key === 'ArrowLeft')
    const dy = Number(key === 'ArrowDown') - Number(key === 'ArrowUp')
    if (shiftKey) stretch(rect, 'se', dx, dy)
    else move(rect, dx, dy)
    paint()
  })
  document.querySelector('button').onclick = accept
}

document.body.classList.toggle('outline', outline)
hint.style.top = pixels(16 + inset)
if (!outline) choose()
layout()
addEventListener('resize', layout)
