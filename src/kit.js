// The controls. Every setting gets its row from here, for the column beside the preview, the settings page and the bar.
// A row shows what ui.settings says, whenever redraw() is called. Which rows there are, and their words: groups.js
import { ROOMS, WALLS } from './backgrounds.js'
import { plainName } from './devices.js'
import { LOOK, SETTINGS } from './settings.js'
import { sidesOf } from './shapes.js'

const COLOURS = ['#000000', '#1c1c1c', '#8c8c8c', '#d9d9d9', '#ffffff', '#1d3557', '#2f6690', '#6fa3c7', '#1f4d3f', '#4f8a6b', '#c9d8c5', '#5a1e2c', '#b5533c', '#e3a857', '#efe3cf']
const GONE = 'Not connected'

let ui
let count = 0
const drawn = new Set() // what is drawn again when something changes
const meters = new Set()
const devices = { videoinput: [], audioinput: [] }
const known = new Map() // names of all devices ever seen, for one that is unplugged now
let own = [] // the person's own pictures: { id, url }

export function openKit(it) {
  ui = it
  keep(() => { document.documentElement.dataset.glass = ui.settings.glass })
  loadDevices()
  loadOwn()
  navigator.mediaDevices.addEventListener('devicechange', loadDevices)
}

export function redraw() {
  for (const draw of drawn) draw()
}

/** Is called now and whenever something changes. */
export function keep(draw) {
  drawn.add(draw)
  if (ui) draw()
  return draw
}

// Elements

/** `data` goes into dataset. Children are elements or words, what is false or undefined is left out. */
export function make(tag, { data, ...properties } = {}, ...children) {
  const element = Object.assign(document.createElement(tag), properties)
  Object.assign(element.dataset, data)
  element.append(...children.flat().filter((child) => child !== undefined && child !== false))
  return element
}

export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('aria-hidden', 'true')
  svg.innerHTML = `<use href="#i-${name}"/>`
  return svg
}

/** A button with a sign and words. With `tip` instead of words it is only the sign. */
export function button({ sign, name, tip, look = '', ...properties }) {
  return make('button', { className: tip ? `icon ${look}` : look, ...(tip && { title: tip, ariaLabel: tip }), ...properties }, sign && icon(sign), name)
}

/** The words change only when they are new, so that a screen reader does not read them again. */
export const say = (element, text) => element.textContent === text || (element.textContent = text)

// Rows. What all of them can have:
//   key    the setting
//   name   what stands there; hint: one more sentence, only if the name does not say it; words: more words for the search
//   only   (settings) => whether it is there at all: for rows that belong to a choice above them. why: what brings it back
//   when   (settings) => whether it does something now; why: what the person reads when it does not
//   tall   the control gets the whole width, below its name; bare: the name is only for screen readers

function row({ key, name, hint, words = '', only, when, why, tall, bare }, kind, control, draw) {
  const id = `row${++count}`
  const target = control.matches('input, select, textarea') ? control : undefined
  if (target) target.id = id
  const says = (hint || (when && why)) && make('small')
  const label = make(target ? 'label' : 'span', { className: 'name', ...(target && { htmlFor: id }) }, name, says)
  const element = make('fieldset', { className: ['row', kind, tall && 'tall', bare && 'bare'].filter(Boolean).join(' '), role: 'presentation' }, label, control)
  Object.assign(element.dataset, { key: key ?? '', words: `${name} ${hint ?? ''} ${words}`.toLowerCase(), ...(only && { why }) })
  keep(() => {
    const useful = !when || when(ui.settings)
    element.hidden = Boolean(only) && !only(ui.settings)
    element.disabled = !useful
    element.title = (useful ? hint : why) ?? ''
    if (says) say(says, element.title)
    draw?.()
  })
  return element
}

export function toggle({ key, ...rest }) {
  const input = flip(key)
  return row({ key, ...rest }, 'toggle', input)
}

/** Only the switch, for a row or the head of a group. */
export function flip(key, name) {
  const input = make('input', { type: 'checkbox', role: 'switch', className: 'switch', ...(name && { ariaLabel: name }) })
  input.onchange = () => ui.flip(key, input.checked)
  keep(() => {
    if (ui.waits(key)) return
    input.disabled = key === 'face' && alone()
    input.checked = isOn(key)
  })
  return input
}

/** Only the person is in the video, so there is no video without the camera. */
const alone = () => ui.settings.kind === 'camera'
const isOn = (key) => ui.settings[key] || (key === 'face' && alone())

/** unit: what stands behind the number. per: the setting is divided by it for the eye, 100 makes "1.8×" of 180. */
export function slider({ key, unit = '', per = 1, digits = 0, ...rest }) {
  const { least, most, step, first } = SETTINGS[key]
  const words = (value) => `${(value / per).toFixed(digits)}${unit}`
  const put = (value) => {
    const steps = Math.round((Math.min(most, Math.max(least, value)) - least) / step)
    ui.change({ [key]: Number((least + steps * step).toFixed(3)) })
  }
  const input = make('input', { type: 'range', min: least, max: most, step, className: least < 0 ? 'both' : '' })
  const field = make('input', { className: 'value', ariaLabel: `${rest.name}, exact`, spellcheck: false, autocomplete: 'off' })
  input.oninput = () => put(Number(input.value))
  input.ondblclick = () => put(first)
  input.onkeydown = (event) => {
    const way = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key]
    if (!way || !event.shiftKey) return
    event.preventDefault()
    put(Number(input.value) + way * step * 10)
  }
  field.onfocus = () => field.select()
  field.onkeydown = (event) => {
    if (event.key === 'Escape') field.value = words(ui.settings[key])
    else if (event.key !== 'Enter') return
    event.stopPropagation()
    field.blur()
  }
  field.onchange = () => {
    const typed = Number.parseFloat(field.value.replace(',', '.'))
    if (Number.isFinite(typed)) put(typed * per)
  }
  field.onblur = () => (field.value = words(ui.settings[key]))
  const element = row({ key, ...rest }, 'slider', input, () => {
    const value = ui.settings[key]
    input.value = value
    input.style.setProperty('--at', (value - least) / (most - least))
    input.setAttribute('aria-valuetext', words(value))
    if (field.ownerDocument.activeElement !== field) field.value = words(value)
  })
  element.append(field)
  return element
}

/** Radio buttons in any shape: `parts` makes what stands in the label. options: [[value, ...]] */
function radios(key, options, look, parts) {
  const name = `choice${++count}`
  const box = make('div', { className: look, role: 'radiogroup' })
  const inputs = options.map(([value, ...rest]) => {
    const input = make('input', { type: 'radio', name, onchange: () => ui.change({ [key]: value }) })
    box.append(make('label', {}, input, ...parts(...rest)))
    return [value, input]
  })
  return [box, () => inputs.forEach(([value, input]) => (input.checked = value === ui.settings[key]))]
}

/** Two to four short words of which one is chosen: options: [[value, words, sign]] */
export function segment({ key, options, ...rest }) {
  const [box, draw] = radios(key, options, 'segment', (words, sign) => (sign ? [icon(sign), make('span', { textContent: words })] : [words]))
  box.ariaLabel = rest.name
  return row({ key, ...rest }, '', box, draw)
}

/** More than four, or longer words. */
export function menu({ key, options, ...rest }) {
  const select = make('select', {}, options.map(([value, words]) => make('option', { value: String(value), textContent: words })))
  select.onchange = () => ui.change({ [key]: options[select.selectedIndex][0] })
  return row({ key, ...rest }, '', select, () => (select.selectedIndex = options.findIndex(([value]) => value === ui.settings[key])))
}

/** Several lines of the person's own words. asks: what stands there while it is empty, most: how many letters there can be. */
export function text({ key, asks, most, ...rest }) {
  const field = make('textarea', { className: 'scroll', placeholder: asks, maxLength: most, dir: 'auto' })
  field.oninput = () => ui.change({ [key]: field.value })
  return row({ key, tall: true, bare: true, ...rest }, '', field, () => {
    if (field.value !== ui.settings[key]) field.value = ui.settings[key]
  })
}

/** Outlines: options: [[value, words, width, height, radius]] */
export function shapes({ key, options, ...rest }) {
  const [box, draw] = radios(key, options, 'shapes', (words, width, height, radius = 2) => {
    const outline = make('i')
    for (const [name, value] of [['--w', width], ['--h', height], ['--r', radius]]) outline.style.setProperty(name, value)
    return [outline, words]
  })
  box.ariaLabel = rest.name
  return row({ key, tall: true, ...rest }, '', box, draw)
}

/** Colours to choose from, and an own one. */
export function colours({ key, list = COLOURS, ...rest }) {
  const box = swatches(key, list)
  box.ariaLabel = rest.name
  return row({ key, tall: true, ...rest }, '', box, box.draw)
}

function swatches(key, list) {
  const [box, draw] = radios(key, list.map((colour) => [colour, colour]), 'swatches', () => [])
  list.forEach((colour, i) => {
    box.children[i].style.setProperty('--colour', colour)
    box.children[i].title = box.children[i].firstChild.ariaLabel = colour
  })
  const input = make('input', { type: 'color', ariaLabel: 'Own colour', oninput: () => ui.change({ [key]: input.value }) })
  const mine = make('label', { className: 'own', title: 'Own colour' }, icon('plus'), input)
  box.append(mine)
  box.draw = () => {
    draw()
    const value = ui.settings[key]
    const used = value.startsWith('#') && !list.includes(value)
    if (used) input.value = value
    mine.classList.toggle('used', used)
    mine.style.setProperty('--colour', used ? value : '')
  }
  return box
}

/** Nine places for the face. Dragging it in the preview is exact. */
export function places({ name, ...rest }) {
  const spots = [0, 0.5, 1].flatMap((y) => [0, 0.5, 1].map((x) => ({ x, y })))
  const box = make('div', { className: 'places', role: 'group', ariaLabel: name })
  const words = ['left', 'middle', 'right']
  for (const { x, y } of spots) {
    const where = `${['Top', 'Middle', 'Bottom'][y * 2]}, ${words[x * 2]}`
    box.append(make('button', { title: where, ariaLabel: where, onclick: () => ui.change({ faceX: x, faceY: y }) }))
  }
  return row({ key: 'faceX', name, ...rest }, '', box, () => {
    const { faceX, faceY } = ui.settings
    spots.forEach(({ x, y }, i) => (box.children[i].ariaPressed = Math.abs(faceX - x) < 0.02 && Math.abs(faceY - y) < 0.02))
  })
}

// Looks: everything about how a video looks, with one click. These come with Dulo, and the person keeps more under a name.

const FACE = { faceShape: 'circle', faceRound: 22, faceSize: 232, faceX: 1, faceY: 1, faceRing: 4, faceRingColour: '#ffffff', faceShade: 50 }
const LOOKS = [
  { name: 'Plain', set: { ...FACE, back: 'none', ratio: 'screen' } },
  { name: 'Silk', set: { ...FACE, back: 'blue-silk', padding: 7, corners: 16, shade: 60, ratio: '16:9' } },
  { name: 'Night', set: { ...FACE, back: 'graphite', padding: 5, corners: 20, shade: 80, ratio: '16:9', faceShape: 'square', faceRound: 26, faceRing: 0 } },
  { name: 'Lake', set: { ...FACE, back: 'lake-sunset', padding: 9, corners: 14, shade: 60, ratio: '16:9', faceShape: 'wide', faceRound: 14, faceRing: 0, faceX: 0 } },
  { name: 'Paper', set: { ...FACE, back: 'white-silk', padding: 8, corners: 12, shade: 35, ratio: '4:3', faceShape: 'tall', faceRound: 16, faceRing: 0 } },
  { name: 'Phone', set: { ...FACE, back: 'dusk', padding: 5, corners: 18, shade: 60, ratio: '9:16', faceSize: 420, faceX: 0.5 } }
]
const MOST = 12 // as in settings.js
let picked // the place of the look that was chosen or kept at last: two can have the same settings, and only one is marked

const back = (value) => (value.startsWith('#') ? value : `url("${value.startsWith('own:') ? own.find(({ id }) => id === value)?.url : `../assets/backgrounds/small/${value}.webp`}")`)

/** A small picture of what a look does to a video. */
function sketch(set) {
  const all = { ...ui.settings, ...set }
  const [across, down] = all.ratio === 'screen' ? [16, 10] : all.ratio.split(':').map(Number)
  const [width, height] = [across / down, 1]
  const short = Math.min(width, height)
  const space = all.back === 'none' ? 0 : (all.padding / 100) * short
  const high = Math.min((width - 2 * space) / 1.6, height - 2 * space)
  const face = sidesOf(all.faceShape, (all.faceSize / 900) * short)
  const free = (side, own) => side - own - 0.08 * short
  const put = (element, x, y, w, h) => {
    for (const [name, value, side] of [['left', x, width], ['top', y, height], ['width', w, width], ['height', h, height]]) element.style[name] = `${(value / side) * 100}%`
    return element
  }
  const video = make(
    'span',
    {},
    put(make('i'), (width - 1.6 * high) / 2, (height - high) / 2, 1.6 * high, high),
    ui.settings.face && put(make('b'), 0.04 * short + free(width, face.width) * all.faceX, 0.04 * short + free(height, face.height) * all.faceY, face.width, face.height)
  )
  video.style.setProperty('--ratio', width / height)
  if (all.back !== 'none') video.style.background = `${back(all.back)} center / cover`
  if (video.lastChild.matches('b')) video.lastChild.style.borderRadius = all.faceShape === 'circle' ? '50%' : `${all.faceRound / 2}%`
  return make('span', {}, video)
}

export function looks() {
  const name = `choice${++count}`
  const box = make('div', { className: 'behind looks', role: 'radiogroup', ariaLabel: 'Looks' })
  const keepOne = button({ sign: 'plus', name: 'Keep this one', look: 'plain small' })
  const element = group({ name: 'Looks', extra: keepOne }, make('div', { className: 'row tall' }, box))
  const mine = () => ui.settings.looks
  let shown = '' // for which looks it was made
  let screen // the picture that is in them

  const tile = ({ name: called, set }, i) => {
    const input = make('input', { type: 'radio', name, ariaLabel: called, onchange: () => {
      picked = i
      ui.change(set)
    } })
    if (i < LOOKS.length) return make('label', {}, input, sketch(set), called)
    const at = i - LOOKS.length
    const field = make('input', { className: 'called', value: called, maxLength: 30, ariaLabel: 'Name of this look', spellcheck: false, autocomplete: 'off' })
    field.onkeydown = (event) => {
      if (event.key === 'Escape') field.value = called
      if (['Escape', 'Enter'].includes(event.key)) field.blur()
      event.stopPropagation()
    }
    field.onchange = () => ui.change({ looks: mine().map((one, k) => (k === at ? { ...one, name: field.value.trim() || called } : one)) })
    const away = button({ sign: 'x', tip: 'Remove this look', onclick: () => ui.change({ looks: mine().filter((_, k) => k !== at) }) })
    away.classList.add('away')
    return make('label', {}, input, sketch(set), field, away)
  }

  keepOne.onclick = () => {
    const names = mine().map((one) => one.name)
    let number = 1
    while (names.includes(`My look ${number}`)) number++
    picked = LOOKS.length + mine().length
    ui.change({ looks: [...mine(), { name: `My look ${number}`, set: Object.fromEntries(LOOK.map((key) => [key, ui.settings[key]])) }] })
    box.lastElementChild.querySelector('.called').select()
  }

  let shownShape = ''
  keep(() => {
    const all = [...LOOKS, ...mine()]
    const shape = JSON.stringify([mine().map((one) => one.set), ui.settings.face, own.map((one) => one.id)])
    const now = JSON.stringify([mine(), ui.settings.face, own.map((one) => one.id)])
    if (shape !== shownShape) {
      shownShape = shape
      shown = now
      box.replaceChildren(...all.map(tile))
    } else if (now !== shown) {
      shown = now
      const labels = box.querySelectorAll('label')
      mine().forEach(({ name: called }, k) => {
        const label = labels[LOOKS.length + k]
        if (!label) return
        const radio = label.querySelector('input[type=radio]')
        const field = label.querySelector('.called')
        if (radio) radio.ariaLabel = called
        if (field && document.activeElement !== field) field.value = called
      })
    }
    keepOne.disabled = mine().length >= MOST
    const picture = ui.source?.picture
    if (picture && picture !== screen) box.style.setProperty('--screen', `url("${(screen = picture)}")`)
    const fits = all.map(({ set }) => Object.entries(set).every(([key, value]) => ui.settings[key] === value))
    const marked = fits[picked] ? picked : fits.indexOf(true)
    box.querySelectorAll('input[type=radio]').forEach((input, i) => (input.checked = i === marked))
  })
  return element
}

// Pictures behind the screen or behind the person

async function loadOwn() {
  own = await window.dulo.pictures().catch(() => [])
  redraw()
}

async function addOwn(key) {
  try {
    const id = await window.dulo.addPicture()
    if (!id) return
    await loadOwn()
    ui.change({ [key]: id })
  } catch (error) {
    ui.note(ui.plain(error))
  }
}

async function removeOwn(id) {
  // Nothing may show a picture that is not there any more.
  const without = (set) => Object.fromEntries(['back', 'faceBack'].filter((key) => set[key] === id).map((key) => [key, 'none']))
  ui.change({ ...without(ui.settings), looks: ui.settings.looks.map(({ name, set }) => ({ name, set: { ...set, ...without(set) } })) })
  await ui.save()
  await window.dulo.removePicture(id).catch((error) => ui.note(ui.plain(error)))
  loadOwn()
}

const wayOf = (value) =>
  value === 'none' || value === 'blur' ? value : value.startsWith('#') ? 'colour' : value.startsWith('own:') ? 'own' : ROOMS.some(({ id }) => id === value) ? 'room' : 'wall'

/**
 * First the way (none, blur, a room, a wallpaper, a colour, an own picture), below it what there is of it.
 * ways: [[way, words, picture]]. With pictures the ways are small pictures themselves.
 */
export function pictures({ key, ways, ...rest }) {
  const last = { colour: key === 'back' ? '#1c1c1c' : '#8c8c8c', room: ROOMS[0]?.id, wall: WALLS[0]?.id } // what each way was at last
  const way = () => (waiting ? 'own' : wayOf(ui.settings[key]))
  let waiting = false // "own picture" is chosen, but there is none yet
  const name = `choice${++count}`
  const box = make('div', { className: ways[0][2] ? 'behind' : 'segment', role: 'radiogroup', ariaLabel: rest.name })
  for (const [value, words, picture] of ways) {
    const input = make('input', { type: 'radio', name, value })
    input.onchange = () => {
      waiting = value === 'own' && !own.length
      if (waiting) redraw()
      else ui.change({ [key]: value === 'own' ? (own.some(({ id }) => id === last.own) ? last.own : own[0].id) : (last[value] ?? value) })
    }
    box.append(make('label', {}, input, picture && make('span', {}, make('img', { src: picture, alt: '' })), words))
  }

  const lists = { room: tiles(key, ROOMS), wall: tiles(key, WALLS), colour: swatches(key, COLOURS), own: ownTiles(key) }
  const body = make('div', {}, Object.entries(lists).filter(([one]) => ways.some(([value]) => value === one)).map(([, list]) => list))
  const element = row({ key, tall: true, ...rest }, 'pictures', box, () => {
    const now = way()
    if (!waiting && !['none', 'blur'].includes(now)) last[now] = ui.settings[key]
    if (own.length && ui.settings[key].startsWith('own:')) waiting = false
    for (const input of box.querySelectorAll('input')) input.checked = input.value === now
    for (const [one, list] of Object.entries(lists)) {
      list.hidden = one !== now
      if (one === now) list.draw()
    }
    body.hidden = !lists[now]
  })
  element.append(body)
  return element
}

function tiles(key, list) {
  const [box, draw] = radios(key, list.map(({ id, name }) => [id, id, name]), 'tiles', (id, name) => [
    make('img', { src: `../assets/backgrounds/small/${id}.webp`, alt: name, title: name, loading: 'lazy', draggable: false })
  ])
  box.draw = draw
  return box
}

function ownTiles(key) {
  const box = make('div', { className: 'tiles', role: 'radiogroup', ariaLabel: 'Own pictures' })
  const add = make('button', { title: 'Choose a picture', ariaLabel: 'Choose a picture', onclick: () => addOwn(key) }, icon('plus'))
  const first = button({ sign: 'image', name: 'Choose a picture…', look: 'first', onclick: () => addOwn(key) }) // while there is none
  const name = `choice${++count}`
  let shown = '' // for which pictures it was made
  box.append(first)
  box.draw = () => {
    const now = own.map(({ id }) => id).join()
    if (now !== shown) {
      shown = now
      box.replaceChildren(
        ...own.map(({ id, url }, i) =>
          make(
            'label',
            {},
            make('input', { type: 'radio', name, value: id, ariaLabel: `Own picture ${i + 1}`, onchange: () => ui.change({ [key]: id }) }),
            make('img', { src: url, alt: '', draggable: false }),
            make('button', { className: 'away', title: 'Remove', ariaLabel: `Remove picture ${i + 1}`, onclick: () => removeOwn(id) }, icon('x'))
          )
        ),
        now ? add : first
      )
    }
    for (const input of box.querySelectorAll('input')) input.checked = input.value === ui.settings[key]
  }
  return box
}

// Cameras and microphones

/** The system tells the names only after the first permission, so this is also called then. */
export async function loadDevices() {
  const found = await navigator.mediaDevices.enumerateDevices().catch(() => [])
  for (const kind in devices) {
    // A microphone called "default" is the one of the system, which has a line of its own.
    devices[kind] = found.filter((one) => one.kind === kind && one.deviceId && !['default', 'communications'].includes(one.deviceId))
    for (const { deviceId, label } of devices[kind]) if (label) known.set(deviceId, plainName(label))
  }
  redraw()
}

/** What there is to choose from: [[id, name, gone]] */
export function devicesOf(key) {
  const [kind, word] = key === 'faceId' ? ['videoinput', 'Camera'] : ['audioinput', 'Microphone']
  const list = devices[kind].map(({ deviceId }, i) => [deviceId, known.get(deviceId) ?? `${word} ${i + 1}`])
  if (kind === 'audioinput' && list.length) list.unshift(['', 'System default'])
  const chosen = ui.settings[key]
  if (chosen && !list.some(([id]) => id === chosen)) list.push([chosen, known.get(chosen) ?? `Saved ${word.toLowerCase()}`, true])
  return list
}

/** The one that is used now: without a choice it is the first camera. */
export function deviceNow(key) {
  const list = devicesOf(key)
  return (key === 'faceId' && list.find(([id]) => id === (ui.camera?.from ?? ui.settings.faceId))) || list.find(([id]) => id === ui.settings[key]) || list[0]
}

/** key: faceId or micId */
export function device({ key, ...rest }) {
  const shows = make('button', {}, make('selectedcontent')) // so that a long name ends in dots
  const select = make('select', {}, shows)
  select.onchange = () => ui.change({ [key]: select.value })
  let shown = ''
  return row({ key, tall: true, bare: true, ...rest }, 'device', select, () => {
    const list = devicesOf(key)
    const now = JSON.stringify(list)
    if (now !== shown) {
      shown = now
      select.replaceChildren(shows, ...list.map(([value, name, gone]) => make('option', { value, textContent: gone ? `${name} (${GONE.toLowerCase()})` : name })))
      if (!list.length) select.append(make('option', { value: '', textContent: key === 'faceId' ? 'No camera found' : 'No microphone found' }))
    }
    select.value = deviceNow(key)?.[0] ?? ''
  })
}

/** How loud the microphone is, while it is to be seen. `small`: a few bars for a button. */
export function meter(small) {
  const element = make('div', { className: small ? 'meter small' : 'meter', ariaHidden: 'true' })
  if (small) {
    for (const tall of [6, 12, 9, 13, 7]) {
      const bar = make('i')
      bar.style.setProperty('--tall', tall)
      element.append(bar)
    }
  }
  meters.add(element)
  return element
}

export const listening = () => [...meters].some(ui.seen)

let ticking
/** Is called again when a microphone opens. */
export function listen() {
  clearTimeout(ticking)
  const level = ui.ear?.level() ?? 0
  for (const element of meters) element.style.setProperty('--level', level.toFixed(2))
  if (ui.ear && listening()) ticking = setTimeout(listen, 50)
}

// Groups, menus and questions

/**
 * Rows under a name. on: the setting that switches all of them; resets: false leaves out the button for the first values.
 * The button is only there when something is not as it was at first.
 * idle: (settings) => words when the whole group does nothing now. note: (settings) => words that only say something.
 */
export function group({ name, on, resets = true, extra, idle, note }, ...rows) {
  const body = make('fieldset', { className: 'rows', role: 'presentation' }, ...rows)
  const keys = rows.map((one) => one.dataset?.key).filter((key) => SETTINGS[key] && !['faceId', 'micId', 'notes'].includes(key))
  if (keys.includes('faceX')) keys.push('faceY')
  const back = button({ sign: 'reset', tip: 'Back to the first values', look: 'small', onclick: () => ui.change(Object.fromEntries(keys.map((key) => [key, SETTINGS[key].first]))) })
  const why = make('p', { className: 'idle' })
  const element = make('section', { className: 'group', ariaLabel: name }, make('div', { className: 'head' }, make('h3', { textContent: name }), extra, resets && back, on && flip(on, name)), why, body)
  keep(() => {
    const words = idle?.(ui.settings)
    say(why, words || note?.(ui.settings) || '')
    back.hidden = Boolean(words) || keys.every((key) => ui.settings[key] === SETTINGS[key].first)
    body.disabled = Boolean(words) || (Boolean(on) && !isOn(on))
  })
  return element
}

/** Opens `panel` at `opener`. Escape and a click beside it close it, and the focus goes back. side: 'left' keeps their left edges together. */
export function popover(opener, panel, side = '') {
  const anchor = `--at${++count}`
  panel.popover = 'auto'
  if (side) panel.classList.add(side)
  opener.style.anchorName = panel.style.positionAnchor = anchor
  opener.popoverTargetElement = panel
  opener.after(panel)
  panel.addEventListener('toggle', ({ newState }) => (opener.ariaExpanded = newState === 'open'))
  return panel
}

/** A menu at a button, which must be in its parent already. items() is asked each time it opens: [{ name, sign, keys, bad, run }], and false for a line. */
export function menuAt(opener, items, side) {
  const panel = popover(opener, make('div', { className: 'menu', role: 'menu' }), side)
  opener.ariaHasPopup = 'menu'
  panel.addEventListener('beforetoggle', ({ newState }) => {
    if (newState !== 'open') return
    panel.replaceChildren(
      ...items().map((item) => {
        if (!item) return make('hr')
        const { name, sign, keys, bad, run, chosen } = item
        const one = make('button', { role: chosen === undefined ? 'menuitem' : 'menuitemradio', className: bad ? 'bad' : '', ...(chosen !== undefined && { ariaChecked: chosen }) }, sign && icon(sign), name)
        if (keys) one.append(make('kbd', { textContent: keys }))
        if (chosen) one.append(icon('check'))
        one.onclick = () => {
          panel.hidePopover()
          run()
        }
        return one
      })
    )
  })
  panel.addEventListener('toggle', ({ newState }) => newState === 'open' && panel.querySelector('button')?.focus())
  panel.onkeydown = (event) => {
    const all = [...panel.querySelectorAll('button')]
    const at = all.indexOf(panel.ownerDocument.activeElement)
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: -1 }[event.key]
    if (to === undefined) return
    event.preventDefault()
    all.at(to % all.length).focus()
  }
  return panel
}

/** A question before something is lost. `yes` says what happens then: "Delete video". Answers whether the person said it. */
export function ask({ title, text, yes, no = 'Cancel' }) {
  return new Promise((answer) => {
    const agree = make('button', { className: 'bad', textContent: yes, value: 'yes' })
    const dialog = make('dialog', {}, make('h2', { textContent: title }), make('p', { textContent: text }), make('form', { method: 'dialog', className: 'pair' }, make('button', { textContent: no, value: '' }), agree))
    dialog.onclose = () => {
      answer(dialog.returnValue === 'yes')
      dialog.remove()
    }
    document.body.append(dialog)
    dialog.showModal()
  })
}
