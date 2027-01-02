// The page Record: what is recorded, a live picture of the video, what goes in, and beside it everything that changes how it looks.
import { detailOf } from './budget.js'
import { SECTIONS } from './groups.js'
import { writeKeys } from './keys.js'
import { button, deviceNow, devicesOf, icon, keep, make, menuAt, meter, popover, redraw, say, segment } from './kit.js'
import { cutOf, videoSize } from './painter.js'
import { openPreview } from './preview.js'

const NOTHING = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>' // an image without a source gets a grey frame
const SHORT = { missing: 'Not found', busy: 'In use', blocked: 'Not allowed', silent: 'No picture', unplugged: 'Unplugged' }
const LOW = 30 // minutes that still fit on the disk, before Dulo says so
const FRESH = { screen: 2000, window: 15_000 } // for how long the large picture is new enough, in milliseconds. One of a window costs pictures of all windows
const COUNTDOWNS = [[0, 'No countdown'], [3, '3 seconds'], [5, '5 seconds'], [10, '10 seconds']]

export function openStudio(ui) {
  const { dulo } = window
  const mac = ui.info.platform === 'darwin'
  const page = document.querySelector('[data-in="record"]')

  let sources = [] // screens or windows, as they are shown
  let picked // the id of one of them
  let known = false // main.js has answered for this kind
  let asked = 0 // how often it was asked
  let newest // the answer to the last time
  let pictured = -Infinity // when the small pictures were made
  let still // the large picture of the chosen one: { id, time, picture }
  const tiles = new Map()

  const kindOf = () => (ui.settings.kind === 'area' ? 'screen' : ui.settings.kind)
  /** The screen or window that is recorded. For a part of the screen, the screen it is on. */
  function source() {
    if (ui.settings.kind !== 'area') return sources.find(({ id }) => id === picked)
    return ui.settings.area && sources.find(({ displayId }) => displayId === ui.settings.area.displayId)
  }
  const nameOf = (one) => (one.displayId ? `Screen ${sources.indexOf(one) + 1}` : one.name)

  // What gets recorded

  // Pictures of all windows can take seconds, their names and icons come at once. They also cost memory that Windows
  // does not give back, so the ones that are there do for a while.
  const load = () => (newest = look())
  async function look() {
    const mine = ++asked
    const kind = kindOf()
    if (kind === 'camera' || ui.info.screenBlocked) return
    let before = sources
    try {
      for (const withPictures of [false, true]) {
        const found = await dulo.sources(kind, withPictures)
        if (mine !== asked) return newest // switched, or asked again meanwhile
        ui.solved('sources')
        // Windows leaves out the windows of a program that is busy just then, so one goes only when it is missing twice.
        const gone = before.filter(({ id }) => !found.some((one) => one.id === id))
        take([...found, ...gone])
        before = found
        if (withPictures) pictured = performance.now()
        if (!gone.length && performance.now() - pictured < (kind === 'screen' ? 3000 : 20_000) && sources.every(({ picture }) => picture)) return
      }
    } catch (error) {
      console.error(error)
      if (mine !== asked) return newest
      ui.note(`Dulo could not see your ${kind}s.`, { label: 'Try again', run: load, about: 'sources' })
    }
  }

  function take(found) {
    const fresh = new Map(found.map((one) => [one.id, one]))
    // Each stays where it is, or a click could hit its neighbour: the system puts the window that was used last first.
    const old = sources.filter(({ id }) => fresh.has(id)).map((one) => ({ ...fresh.get(one.id), picture: fresh.get(one.id).picture ?? one.picture }))
    sources = [...old, ...found.filter(({ id }) => !tiles.has(id))]
    known = true
    if (kindOf() === 'screen' && !sources.some(({ id }) => id === picked)) picked = sources[0]?.id
    for (const [id, tile] of tiles) {
      if (fresh.has(id)) continue
      tile.remove()
      tiles.delete(id)
    }
    for (const one of sources) {
      const tile = tiles.get(one.id) ?? makeTile(one.id)
      const [, image, sign, name] = tile.children
      if (image.src !== one.picture) image.src = one.picture ?? NOTHING
      sign.hidden = !one.icon
      if (one.icon && sign.src !== one.icon) sign.src = one.icon
      name.textContent = tile.title = nameOf(one)
    }
    redraw() // the looks show the screen as well
  }

  const list = make('div', { className: 'sources', role: 'radiogroup', ariaLabel: 'Windows and screens' })
  function makeTile(id) {
    const input = make('input', { type: 'radio', name: 'source' })
    const tile = make('label', {}, input, make('img', { alt: '', draggable: false }), make('img', { className: 'sign', alt: '', draggable: false }), make('span', { dir: 'auto' }))
    // The arrow keys only look around. A click, Enter or the space bar decides.
    tile.onclick = ({ detail }) => detail && pick(id)
    input.onkeydown = (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return
      event.preventDefault()
      pick(id)
      chooser.focus()
    }
    tiles.set(id, tile)
    list.append(tile)
    return tile
  }

  function pick(id) {
    picked = id
    choices.hidePopover()
    render()
  }

  function forget() {
    sources = []
    picked = undefined
    known = false
    pictured = -Infinity
    tiles.clear()
    list.replaceChildren()
  }

  /** The large picture of what is chosen, for the preview. */
  let taking
  async function renew() {
    const one = source()
    if (!one || taking || !ui.seen(canvas)) return
    if (still?.id === one.id && performance.now() - still.time < FRESH[kindOf()]) return
    taking = true
    try {
      const bytes = await dulo.still(one.id)
      const picture = bytes && (await createImageBitmap(new Blob([bytes])))
      const old = still
      still = { id: one.id, time: performance.now(), picture: picture || (old?.id === one.id ? old.picture : undefined) }
      if (old?.picture !== still.picture) old?.picture?.close()
    } catch (error) {
      console.warn('No picture of the screen:', error)
      still = { id: one.id, time: performance.now() }
    }
    taking = false
    render()
    if (source()?.id !== one.id) renew() // another one was chosen meanwhile
  }

  async function chooseArea(displayId = source()?.displayId ?? sources[0]?.displayId) {
    try {
      const area = await dulo.pickArea(displayId)
      if (area) ui.change({ area })
    } catch (error) {
      ui.note(ui.plain(error))
    }
  }

  // The bar above the preview

  const kinds = segment({
    key: 'kind', name: 'What to record', bare: true, tall: true,
    options: [['screen', 'Whole screen', 'screen'], ['window', 'One window', 'window'], ['area', 'Part of the screen', 'area'], ['camera', 'Only me', 'person']]
  })
  const chooser = make('button', { className: 'chooser' }, make('img', { alt: '' }), make('span', { dir: 'auto' }), icon('down'))
  const choices = make('div', { className: 'choices scroll', ariaLabel: 'Choose what to record' })
  const draw = button({ sign: 'area', name: 'Choose another part', onclick: () => chooseArea() })
  const more = button({ sign: 'sliders', tip: 'Hide the settings beside the preview', onclick: () => fold(!page.classList.contains('folded')) })
  popover(chooser, choices)
  choices.addEventListener('toggle', ({ newState }) => {
    if (newState !== 'open') return
    load()
    tiles.get(picked)?.firstElementChild.focus()
  })

  function fold(on) {
    page.classList.toggle('folded', on)
    more.ariaPressed = !on
    more.title = more.ariaLabel = on ? 'Show the settings beside the preview' : 'Hide the settings beside the preview'
  }

  // The preview

  const canvas = make('canvas', { ariaLabel: 'Preview of the video. With the arrow keys you move your picture.', role: 'img' })
  const words = make('p')
  const act = make('button')
  const over = make('div', { className: 'over' }, make('div', {}, words, act)) // when there is nothing to show yet
  const which = make('div', { className: 'over which' }, make('h2', { textContent: 'Which window?' }))
  const stage = make('div', { className: 'stage' }, canvas, over, which)
  const size = make('span')
  const tip = make('span')
  const preview = openPreview({ canvas, picture: ui.picture })
  preview.onmove = ({ x, y }) => ui.change({ faceX: x, faceY: y })
  preview.onpick = () => open('camera')

  /** What the middle says instead of a preview: { words, label, run }, or nothing. */
  function obstacle() {
    const { kind } = ui.settings
    if (kind === 'camera') return ui.camera?.trouble && { words: ui.camera.trouble.text, label: 'Choose another camera', run: () => open('camera') }
    if (ui.info.screenBlocked) return { words: 'Dulo needs your permission to record the screen.', label: 'Give permission', run: () => ui.show('hello', { step: 'screen' }) }
    if (!known) return { words: `Looking for your ${kindOf()}s…`, soon: true }
    if (!sources.length) return { words: kind === 'window' ? 'No window is open.' : 'Dulo cannot see a screen.', label: 'Look again', run: load }
    if (kind === 'area' && !source()) return { words: 'Choose the part of your screen that goes into the video.', label: 'Choose a part', run: () => chooseArea() }
  }

  /** What has to be done before a recording can start, in words. */
  function missing() {
    const { kind } = ui.settings
    if (kind === 'camera') return ui.camera?.trouble?.text
    if (ui.info.screenBlocked) return 'Dulo needs your permission to record the screen.'
    if (!source()) return { window: 'Choose a window first.', area: 'Choose a part of the screen first.' }[kind] ?? 'Dulo cannot see a screen.'
  }

  // What goes in

  function split(key, sign, name, items, extra) {
    const label = make('span')
    const on = make('button', { onclick: () => ui.flip(key, !ui.settings[key]) }, icon(sign), icon(`${sign}-off`), label, extra)
    const arrow = button({ sign: 'up', tip: `${name}: choose` })
    const element = make('div', { className: 'split', role: 'group', ariaLabel: name }, on, arrow)
    menuAt(arrow, items, 'left')
    keep(() => {
      const active = key === 'face' && ui.settings.kind === 'camera' ? true : ui.settings[key]
      const trouble = active && (key === 'face' ? ui.camera : key === 'mic' ? ui.ear : undefined)?.trouble
      on.ariaPressed = Boolean(active)
      on.disabled = key === 'face' && ui.settings.kind === 'camera'
      element.classList.toggle('trouble', Boolean(trouble))
      say(label, trouble ? (SHORT[trouble.code] ?? 'Not found') : name)
      on.title = trouble ? trouble.text : `${name}: ${active ? 'on' : 'off'}${active && key !== 'sound' && deviceNow(`${key}Id`) ? `, ${deviceNow(`${key}Id`)[1]}` : ''}`
      if (extra) extra.hidden = !active || Boolean(trouble)
    })
    return element
  }
  const choose = (key) => devicesOf(key).map(([id, name, gone]) => ({ name: gone ? `${name} (not connected)` : name, chosen: deviceNow(key)?.[0] === id, run: () => ui.change({ [key]: id }) }))

  const camera = split('face', 'camera', 'Camera', () => [
    ...choose('faceId'),
    false,
    ...[['none', 'Normal background'], ['blur', 'Blurred background']].map(([value, name]) => ({ name, chosen: ui.settings.faceBack === value, run: () => ui.change({ faceBack: value }) })),
    { name: 'Rooms, wallpapers, colours…', run: () => open('camera') },
    false,
    { name: 'All camera settings', sign: 'sliders', run: () => open('camera') }
  ])
  const voice = split('mic', 'mic', 'Mic', () => [...choose('micId'), false, { name: 'All sound settings', sign: 'sliders', run: () => open('sound') }], meter(true))
  const sound = split('sound', 'sound', 'Sound', () => [
    { name: 'Computer sound', chosen: ui.settings.sound, run: () => ui.flip('sound', !ui.settings.sound) },
    false,
    { name: 'All sound settings', sign: 'sliders', run: () => open('sound') }
  ])

  const keys = make('span', { className: 'keys' })
  const clock = button({ sign: 'timer', name: '3 s', look: 'plain' })
  const record = make('button', { className: 'record', onclick: ui.start }, make('span', { ariaHidden: 'true' }, make('i')), 'Record')

  // The settings beside the preview

  const tabs = make('div', { className: 'tabs', role: 'tablist', ariaLabel: 'Settings for this video' })
  const panels = new Map()
  for (const { id, name, sign } of SECTIONS) {
    const tab = make('button', { id: `tab-${id}`, role: 'tab', onclick: () => open(id) }, icon(sign), name)
    tab.setAttribute('aria-controls', `panel-${id}`)
    tabs.append(tab)
  }
  tabs.onkeydown = (event) => {
    const all = [...tabs.children]
    const to = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
    if (!to) return
    event.preventDefault()
    const next = all[(all.indexOf(document.activeElement) + to + all.length) % all.length]
    next.focus()
    next.click()
  }
  const beside = make('aside', { ariaLabel: 'Settings for this video' }, tabs)

  function open(id) {
    fold(false)
    if (!panels.has(id)) {
      const panel = make('div', { id: `panel-${id}`, className: 'scroll', role: 'tabpanel', tabIndex: -1 }, SECTIONS.find((one) => one.id === id).groups({ demo: () => preview.demo(), info: ui.info }))
      panel.setAttribute('aria-labelledby', `tab-${id}`)
      panels.set(id, panel)
      beside.append(panel)
    }
    for (const [name, panel] of panels) panel.hidden = name !== id
    for (const tab of tabs.children) {
      const here = tab.id === `tab-${id}`
      tab.ariaSelected = here
      tab.tabIndex = here ? 0 : -1
    }
    ui.settle() // the level of the microphone may be seen now
  }

  page.append(
    make('div', { className: 'above' }, kinds, chooser, choices, draw, more),
    stage,
    make('div', { className: 'facts' }, size, tip),
    make('footer', {}, camera, voice, sound, keys, clock, record),
    beside
  )
  menuAt(clock, () => COUNTDOWNS.map(([value, name]) => ({ name, chosen: ui.settings.countdown === value, run: () => ui.change({ countdown: value }) })))
  fold(false)
  open('screen')

  // Drawing it all

  function facts(seen) {
    const { kind, fps } = ui.settings
    const one = source()
    const shot = kind === 'camera' ? undefined : one?.width ? { width: one.width, height: one.height } : undefined
    const made = shot && videoSize(kind === 'area' ? cutOf(shot, ui.settings.area) : shot, ui.settings)
    const parts = []
    if (made) parts.push(`${made.width} × ${made.height}`)
    parts.push(`${fps} fps`)
    say(size, parts.join(' · '))

    const { free } = ui.info
    const sound = 160_000
    const minutes = Math.floor((free * 8) / (detailOf(made ?? { width: 1920, height: 1080 }, ui.settings).bitrate + sound) / 60)
    const bad = minutes < LOW ? `Your disk has room for about ${minutes} more ${minutes === 1 ? 'minute' : 'minutes'}` : (kind !== 'camera' && ui.camera?.trouble?.text) || ui.ear?.trouble?.text
    // Only the system of Windows can keep the bar out of the picture.
    const barSeen = mac && ['screen', 'area'].includes(kind) && 'The bar can be in the video. To hide it, use Dulo’s menu next to the clock.'
    say(tip, bad || barSeen || (seen && kind !== 'camera' && ui.settings.face ? 'Drag yourself to where you want to be' : ''))
    tip.classList.toggle('error', Boolean(bad))
  }

  function render() {
    const { kind, area, countdown, keys: starts } = ui.settings
    const one = source()
    const stop = obstacle()
    const asks = !stop && kind === 'window' && !one // the windows themselves are to be seen, in the middle
    const home = asks ? which : choices
    if (list.parentNode !== home) home.append(list) // once more would take the focus out of it
    which.hidden = !asks
    over.hidden = !stop
    over.classList.toggle('late', Boolean(stop?.soon))
    canvas.hidden = Boolean(stop) || asks
    if (stop) {
      say(words, stop.words)
      act.hidden = !stop.run
      say(act, stop.label ?? '')
      act.onclick = stop.run
    }

    for (const [id, tile] of tiles) tile.firstElementChild.checked = id === picked
    chooser.hidden = !one || kind === 'area' || (kind === 'screen' && sources.length < 2)
    draw.hidden = kind !== 'area' || !one
    if (one) {
      const [image, name] = chooser.children
      image.hidden = !one.icon
      if (one.icon && image.src !== one.icon) image.src = one.icon
      name.textContent = nameOf(one)
      chooser.title = `${nameOf(one)}. Choose another one`
    }

    const { startsWithKeys } = ui.info
    keys.title = startsWithKeys ? 'These keys start and stop a recording from anywhere'
      : mac ? 'macOS or another app does not allow the start keys. Choose others in Settings, with Command or Control.'
      : 'Another app uses the start keys. Choose others in Settings.'
    keys.hidden = !startsWithKeys
    keys.replaceChildren(...writeKeys(starts, mac, 'kbd'))
    clock.lastChild.textContent = countdown ? `${countdown} s` : 'Off'
    clock.title = clock.ariaLabel = countdown ? `Countdown: ${countdown} seconds` : 'No countdown'
    record.disabled = Boolean(missing())
    record.title = missing() ?? ''
    facts(!canvas.hidden)

    preview.set({
      settings: ui.settings,
      camera: ui.camera?.trouble || ui.form !== 'studio' ? undefined : ui.camera, // nobody sees the preview then
      still: still?.id === one?.id ? still?.picture : undefined,
      crop: kind === 'area' ? area : undefined,
      spot: ui.info.places?.[one?.displayId]
    })
    if (still?.id !== one?.id && ui.form === 'studio') renew()
  }

  // Wiring

  keep(render)
  dulo.on('place', (places) => {
    ui.info.places = places
    render()
  })
  dulo.on('screens', () => ui.view === 'record' && load())
  addEventListener('focus', () => {
    if (ui.view !== 'record') return
    load()
    renew()
  })

  return {
    get source() {
      return ui.settings.kind === 'camera' ? {} : source()
    },
    get missing() {
      return missing()
    },
    /** Resolves when it is known what is there to record. */
    async ready() {
      if (!source() && (kindOf() === 'screen' || picked)) await load()
    },
    /** Everything that can be recorded, for the bar: [{ kind, id, name }] */
    async choices() {
      const [screens, windows] = await Promise.all(['screen', 'window'].map((kind) => dulo.sources(kind, false).catch(() => [])))
      return [
        ...screens.map(({ id }, i) => ({ kind: 'screen', id, name: i || screens.length > 1 ? `Screen ${i + 1}` : 'Whole screen' })),
        { kind: 'area', name: 'Part of the screen' },
        { kind: 'camera', name: 'Only me' },
        ...windows.map(({ id, name }) => ({ kind: 'window', id, name }))
      ]
    },
    choose({ kind, id }) {
      const display = source()?.displayId ?? sources[0]?.displayId // a window has none
      const other = kind !== ui.settings.kind
      if (other) ui.change({ kind })
      if (id) picked = id
      redraw()
      if (kind === 'area') display ? chooseArea(display) : load().then(() => ui.settings.kind === 'area' && chooseArea())
      else if (!other && id && !source()) load() // it is newer than the list
    },
    show(view) {
      if (view !== 'record') return
      load()
      renew()
    },
    changed(news) {
      if ('keys' in news) ui.info.startsWithKeys = true
      if (!('kind' in news)) return
      // Nothing is picked until the new list is there, or the keys could record what was picked before.
      forget()
      render()
      load()
    }
  }
}
