// The pages Settings and first start.
import { signIn, storage } from './account.js'
import { behindYou, SECTIONS } from './groups.js'
import { readKeys, writeKeys } from './keys.js'
import { ask, button, device, group, icon, keep, make, menu, meter, say, segment, toggle } from './kit.js'
import { firsts, KEYS } from './settings.js'
import { cornersOf, sidesOf } from './shapes.js'

const ALLOW =
  'macOS asks before an app may record the screen. Switch Dulo on under Privacy & Security, Screen & System Audio Recording. ' +
  'Then restart Dulo: macOS tells an app only at its start that it may. ' +
  'Is Dulo switched on already, but it does not work after an update? Remove it from the list with the minus button, then add it again.'
const ALLOWED = 'Screen recording is allowed now. If your screen stays black in a video, restart Dulo.'
const HEARD = 0.08 // a level above this is a sound
const SILENT = 6000 // milliseconds without one before Dulo asks
const KEPT = 'dulo.section' // where the browser keeps which section was open
const LEFT = ['welcome', 'encoder', 'chipFailed', 'looks', 'notes'] // what "Reset settings" leaves alone: what nobody chose, and what somebody made
const STAYS = 'Your videos, their folder, the looks you kept, your notes, your shortcuts and your Google account stay.'
const LOOKS = [['dark', 'Dark'], ['light', 'Light'], ['system', 'As the system']]
const GLASS = [['black', 'Black'], ['aurora', 'Aurora'], ['spatial', 'Spatial'], ['daylight', 'Daylight']]
const HOURS = [[1, '1 hour'], [24, '24 hours'], [168, '7 days'], [0, 'Never']]
const SHORTCUTS = {
  keys: ['Start and stop', 'record recording begin end'],
  keyPause: ['Pause and resume', 'go on break'],
  keyZoom: ['Zoom in and out', 'closer magnify'],
  keyBig: ['Show my face big', 'camera large full me'],
  keyMute: ['Mute my microphone', 'sound voice silent'],
  keyHide: ['Hide my face', 'camera me show'],
  keyDraw: ['Draw on the screen', 'pen marker arrow']
}
// In the settings a section of groups.js may have a longer name: there it stands alone, without the preview beside it.
const NAMES = { screen: 'Video look', zoom: 'Zoom and pointer' }

/** A row as the kit makes them, for what is not one setting: the name and a hint at the left, what can be done at the right. */
function line({ name, hint, words = '', key = '' }, ...controls) {
  const label = make('span', { className: 'name' }, name, hint && make('small', {}, hint))
  const right = controls.length > 1 ? make('div', { className: 'pair' }, controls) : controls[0]
  const element = make('fieldset', { className: 'row', role: 'presentation' }, label, right)
  Object.assign(element.dataset, { key, words: `${name} ${typeof hint === 'string' ? hint : ''} ${words}`.toLowerCase() })
  return element
}

/** Rows without a name above them. */
const rows = (name, ...all) =>
  make('section', { className: 'group', ariaLabel: name }, make('fieldset', { className: 'rows', role: 'presentation' }, all))

/**
 * The live picture of the camera, and words instead of it while there is none. `off`: what to say while the camera is off.
 * `shaped`: it looks like the round window, with its shape, ring and shadow.
 */
function mirror(ui, off, shaped) {
  const canvas = make('canvas', { data: { face: '' }, ariaHidden: 'true' })
  const words = make('p')
  // The camera fills a canvas in its own width and height, so these follow its size on the screen.
  new ResizeObserver(() => {
    const [width, height] = [canvas.clientWidth, canvas.clientHeight].map((side) => Math.round(side * devicePixelRatio))
    if (!width || (canvas.width === width && canvas.height === height)) return
    Object.assign(canvas, { width, height })
    ui.settle()
  }).observe(canvas)
  const box = make('div', {}, canvas, words)
  keep(() => {
    const { face, kind, faceShape, faceRound, faceRing, faceRingColour, faceShade } = ui.settings
    say(words, !face && kind !== 'camera' ? off : (ui.camera?.trouble?.text ?? ''))
    words.hidden = !words.textContent
    if (!shaped) return
    const plain = kind === 'camera' || !words.hidden
    box.classList.toggle('shaped', !plain)
    if (plain) return
    const { width, height } = sidesOf(faceShape, 1)
    const looks = { high: height / width, round: cornersOf(faceShape, { width: 1, height: 1 }, faceRound), ring: faceRing / 100, 'ring-colour': faceRingColour, shade: faceShade / 100 }
    for (const [name, value] of Object.entries(looks)) box.style.setProperty(`--${name}`, value)
  })
  // The canvas stays where it is while the camera is off: the camera only starts for a canvas that is there.
  return make('div', { className: 'mirror' }, box)
}

export function openPages(ui) {
  const parts = [openSettings(ui), openHello(ui)]
  return {
    show: (view, detail) => parts.forEach((part) => part.show(view, detail)),
    changed: (news) => parts.forEach((part) => part.changed(news))
  }
}

// Settings

function openSettings(ui) {
  const { dulo } = window
  const mac = ui.info.platform === 'darwin'
  const page = document.querySelector('[data-in="settings"]')
  const signedIn = () => ui.info.drive === 'signed-in'
  const inBucket = () => signedIn() && ui.info.provider === 's3'

  const LIST = [
    { id: 'general', name: 'General', sign: 'sliders', words: 'app window theme', fill: general },
    ...SECTIONS.map(({ id, name, sign, groups }) => ({ id, name: NAMES[id] ?? name, sign, words: name, fill: () => groups({ info: ui.info }) })),
    { id: 'shortcuts', name: 'Shortcuts', sign: 'keyboard', words: 'keys keyboard hotkey', fill: shortcuts },
    { line: true },
    { id: 'drive', name: 'Google Drive and links', sign: 'drive', words: 'sign in account share sharing', fill: drive },
    { id: 'storage', name: 'Own storage', sign: 'storage', words: 'server bucket space r2 s3 cloudflare amazon endpoint access key', fill: own },
    { line: true },
    { id: 'about', name: 'About', sign: 'info', words: 'version licence license privacy', fill: about }
  ]
  const sections = LIST.filter(({ id }) => id)
  const built = new Map() // id -> its element, made when it is first seen
  let now = sections.some(({ id }) => id === localStorage.getItem(KEPT)) ? localStorage.getItem(KEPT) : 'general'

  // General

  function general() {
    const name = 'look'
    const looks = make('div', { className: 'behind looks', role: 'radiogroup', ariaLabel: 'Appearance' })
    for (const [value, words] of LOOKS) {
      // Each picture is a window of four parts, see pages.css.
      const shot = (one) => make('i', { className: one }, make('i'), make('i'), make('i'), make('i'))
      const shots = (value === 'system' ? ['dark', 'light'] : [value]).map(shot)
      const input = make('input', { type: 'radio', name, value, onchange: () => ui.change({ look: value }) })
      looks.append(make('label', {}, input, make('span', {}, shots), words))
    }
    const look = line({ name: 'Appearance', key: 'look', words: 'dark light system theme look black white colour mode' }, looks)
    look.classList.add('tall', 'bare')
    keep(() => {
      look.disabled = ui.settings.glass === 'daylight' // see kit.css. What was chosen comes back with another glass
      looks.querySelectorAll('input').forEach((input) => (input.checked = input.value === (look.disabled ? 'light' : ui.settings.look)))
    })

    const glasses = make('div', { className: 'behind looks glasses', role: 'radiogroup', ariaLabel: 'Glass background' })
    for (const [value, words] of GLASS) {
      const shot = make('i', { className: `glass-${value}` }, make('i'), make('i'), make('i'), make('i'))
      const input = make('input', { type: 'radio', name: 'glass', value, onchange: () => ui.change({ glass: value }) })
      glasses.append(make('label', {}, input, make('span', {}, shot), words))
    }
    keep(() => glasses.querySelectorAll('input').forEach((input) => (input.checked = input.value === ui.settings.glass)))
    const glass = line(
      { name: 'Glass background', hint: 'Choose the frosted glass backdrop behind Dulo’s panels', key: 'glass', words: 'glass frosted liquid blur background black aurora spatial daylight apple' },
      glasses
    )
    glass.classList.add('tall')

    const path = make('bdi')
    const folder = line(
      { name: 'Videos are saved in', hint: path, key: 'folder', words: 'folder place directory disk where save location' },
      button({ name: 'Open', onclick: () => dulo.openFolder().catch((error) => ui.note(ui.plain(error))) }),
      button({ name: 'Change…', onclick: changeFolder })
    )
    keep(() => {
      say(path, ui.settings.folder ?? '')
      path.parentElement.title = ui.settings.folder ?? ''
    })

    return [
      group({ name: 'Appearance', resets: false, note: ({ glass }) => glass === 'daylight' && 'Daylight is always light. Choose another glass for a dark window.' }, look, glass),
      group(
        { name: 'Start and close', resets: false },
        toggle({ key: 'login', name: 'Open Dulo when the computer starts', words: 'login autostart startup boot launch' }),
        segment({
          key: 'closeTo', name: 'When you close the window', hint: 'Ready means that Dulo waits in the background, and the keys for Start still work',
          options: [['quit', 'Quit Dulo'], ['tray', 'Stay ready']], words: 'tray background exit minimise hide quit'
        })
      ),
      group({ name: 'Videos', resets: false }, folder),
      group(
        { name: 'Start again', resets: false },
        line(
          {
            name: 'Introduction',
            hint: 'The first steps, once more. Nothing changes unless you change it.',
            words: 'welcome first start tour walkthrough guide setup again'
          },
          button({ name: 'Show it again', onclick: () => ui.show('hello') })
        ),
        line(
          { name: 'All settings', hint: `Back to how they were at first. ${STAYS}`, words: 'reset default first values restore' },
          button({ name: 'Reset settings…', onclick: resetAll })
        )
      )
    ]
  }

  async function changeFolder() {
    try {
      await dulo.pickFolder()
      await ui.refresh()
    } catch (error) {
      ui.note(ui.plain(error))
    }
  }

  async function resetAll() {
    const sure = await ask({
      title: 'Reset all settings?',
      text: `Everything goes back to how it was at first. ${STAYS}`,
      yes: 'Reset settings'
    })
    if (!sure) return
    const first = Object.fromEntries(Object.entries(firsts()).filter(([key]) => !LEFT.includes(key)))
    const before = Object.fromEntries(Object.keys(first).map((key) => [key, ui.settings[key]]))
    ui.change(first)
    ui.note('All settings are as they were at first.', { label: 'Undo', run: () => ui.change(before) })
  }

  // Shortcuts

  const NOT_TAKEN = mac ? 'macOS or another app does not allow these keys. Choose others, with Command or Control.' : 'Another app uses these keys. Choose others.'
  let waiting // the name of the shortcut that waits for new keys
  const said = {} // name -> why the keys somebody wanted were not taken
  let drawKeys = () => {}

  function shortcuts() {
    const all = Object.entries(SHORTCUTS).map(([name, [words, more]]) => {
      const says = make('small', { className: 'error', role: 'status' })
      const set = make('button', { className: 'set', onclick: () => wait(name), onblur: () => waiting === name && stop() })
      const back = button({ sign: 'reset', tip: 'Back to the first keys', look: 'small', onclick: () => put(name, KEYS[name]) })
      const row = line({ name: words, key: name, words: `shortcut keys ${more}` }, back, set)
      row.firstChild.append(says)
      return { name, words, row, says, set, back }
    })
    const allBack = button({ sign: 'reset', name: 'Reset all', look: 'plain small', onclick: resetKeys })
    drawKeys = () => {
      for (const { name, words, says, set, back } of all) {
        const keys = ui.settings[name] ?? KEYS[name]
        const asks = waiting === name
        set.ariaPressed = asks
        const spoken = mac
          ? keys.replace('Alt', 'Option').replace('Super', 'Command')
          : keys.replace('Control', 'Ctrl').replace('Super', 'Windows')
        set.ariaLabel = asks ? 'Press the new keys' : `${words}: ${spoken.replaceAll('+', ' ')}. Change`
        set.title = asks ? 'Escape leaves them as they are' : 'Change these keys'
        set.replaceChildren(...(asks ? ['Press the new keys'] : writeKeys(keys, mac, 'kbd')))
        back.hidden = keys === KEYS[name]
        say(says, said[name] ?? (name === 'keys' && !asks && !ui.info.startsWithKeys ? NOT_TAKEN : ''))
      }
      allBack.hidden = all.every(({ back }) => back.hidden)
    }
    keep(drawKeys)
    return [
      make('p', { className: 'lead extra', textContent: 'Click the keys to change them. Start and stop works from anywhere, all the time. The others work while you record.' }),
      group({ name: 'Keys', resets: false, extra: allBack }, all.map(({ row }) => row))
    ]
  }

  function press(event) {
    const alone = !event.ctrlKey && !event.altKey && !event.metaKey
    if (event.key === 'Tab' && alone) return // moves on, which puts the old keys back
    event.preventDefault()
    event.stopPropagation()
    if (event.key === 'Escape' && alone) return stop()
    const keys = !event.repeat && readKeys(event, mac)
    if (keys) take(keys)
  }

  async function wait(name) {
    if (waiting === name) return
    stop()
    waiting = name
    delete said[name]
    addEventListener('keydown', press, true)
    drawKeys()
    // Until the new ones are there, the keys for Start are free: the system would keep them from the page.
    await dulo.setKeys(name, '').catch(console.error)
  }

  function end() {
    waiting = undefined
    removeEventListener('keydown', press, true)
  }

  function stop() {
    if (!waiting) return
    const name = waiting
    end()
    delete said[name]
    dulo.setKeys(name, ui.settings[name]).catch(console.error) // the keys for Start work again
    drawKeys()
  }

  async function take(keys) {
    const name = waiting
    const why = await dulo.setKeys(name, keys).catch(ui.plain)
    if (waiting !== name) return
    if (why) {
      said[name] = why.includes('others') ? why : `${why} Try others.`
      dulo.setKeys(name, '').catch(console.error) // it still waits, but main.js has taken the keys for Start back
    } else {
      end()
      delete said[name]
      ui.change({ [name]: keys })
    }
    drawKeys()
  }

  async function put(name, keys) {
    stop()
    const why = await dulo.setKeys(name, keys).catch(ui.plain)
    said[name] = why || undefined
    if (!why) ui.change({ [name]: keys })
    drawKeys()
  }

  async function resetKeys() {
    stop()
    try {
      const refused = await dulo.resetKeys() // together, because two can have the keys of each other
      for (const name in KEYS) said[name] = refused[name]
      drawKeys()
    } catch (error) {
      ui.note(ui.plain(error))
    }
  }

  // Google Drive, own storage, about

  function drive() {
    const select = make('select', {})
    select.onchange = () => ui.change({ hours: Number(select.value) })
    let shown
    keep(() => {
      const list = HOURS.filter(([hours]) => hours || ui.info.canNever)
      if (shown !== list.length) select.replaceChildren(...list.map(([hours, words]) => make('option', { value: String(hours), textContent: words })))
      shown = list.length
      select.value = String(ui.settings.hours)
    })
    const lasts = 'A new link stays open for'
    const words = 'expire expiry time hours days never closes link'
    const hours = line({ name: lasts, hint: 'After that it closes by itself', key: 'hours', words }, select)
    select.ariaLabel = lasts
    return [
      make('div', { className: 'account extra' }, signIn(ui)),
      group(
        { name: 'Links', idle: () => !signedIn() && 'Sign in first. Until then these do nothing.' },
        hours,
        toggle({
          key: 'preupload', name: 'Have the link ready sooner', words: 'upload early faster prepare send before',
          hint: 'Every new video goes to your own Google Drive as soon as it is done. Only you can open it before you make the link.',
          when: () => !inBucket(), why: 'Only with Google Drive. Your own storage gets a video when you make its link.'
        }),
        toggle({
          key: 'autoLink',
          name: 'Make a link after every recording',
          hint: 'Dulo makes it by itself and copies it',
          words: 'automatic auto copy clipboard share'
        })
      )
    ]
  }

  function own() {
    return [make('div', { className: 'extra' }, storage(ui))]
  }

  function about() {
    const logo = make('img', { src: '../assets/icon-small.png', width: 24, height: 24, alt: '' })
    const leaves = make('span')
    keep(() => {
      const early = signedIn() && !inBucket() && ui.settings.preupload
      const which = early ? 'Every new video, because “Have the link ready sooner” is on, and every video with a link' : 'Only videos with a link'
      say(leaves, `${which}. They go to your own ${inBucket() ? 'storage' : 'Google Drive'}. Nothing goes to the people who make Dulo.`)
    })
    return [
      rows(
        'About',
        line({ name: 'Dulo', hint: `Version ${ui.info.version}`, words: 'version number release' }, logo),
        line({
          name: 'Free and open source',
          hint: 'Under the MIT licence. Anybody may use it, read it and change it.',
          words: 'license mit cost price code'
        }),
        line({
          name: 'What leaves this computer', words: 'privacy data internet upload tracking private',
          hint: leaves
        })
      )
    ]
  }

  // The frame: search, the list of sections, and the one that is chosen

  const SEARCH = 'Search settings'
  const field = make('input', {
    type: 'search', placeholder: SEARCH, ariaLabel: SEARCH, spellcheck: false, autocomplete: 'off', title: mac ? '⌘F' : 'Ctrl+F'
  })
  const empty = button({ sign: 'x', tip: 'Clear the search', look: 'small', onclick: () => clear(true) })
  const list = make('div', { role: 'tablist', ariaLabel: 'Settings', ariaOrientation: 'vertical' })
  const tabs = new Map()
  for (const { id, name, sign, line: rule } of LIST) {
    if (rule) {
      list.append(make('hr', { role: 'none' }))
      continue
    }
    const tab = make('button', { id: `section-${id}`, role: 'tab', onclick: () => open(id) }, icon(sign), name)
    tab.setAttribute('aria-controls', `part-${id}`)
    tabs.set(id, tab)
    list.append(tab)
  }
  list.onkeydown = (event) => {
    const all = [...tabs.values()]
    const at = all.indexOf(document.activeElement)
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: -1 }[event.key]
    if (to === undefined || at < 0) return
    event.preventDefault()
    const next = all.at(to % all.length)
    next.focus()
    next.click()
  }

  const nothing = make('p')
  const clearIt = button({ name: 'Clear the search', onclick: () => clear(true) })
  const none = make('div', { className: 'none', role: 'status', hidden: true }, nothing, clearIt)
  const column = make('div', { className: 'wide' }, none)
  const pane = make('div', { className: 'pane scroll' }, column)
  page.append(make('nav', { ariaLabel: 'Settings' }, make('label', { className: 'find' }, icon('search'), field, empty), list), pane)

  function build(id) {
    if (!built.has(id)) {
      const { name, fill } = sections.find((one) => one.id === id)
      const part = make(
        'section',
        { id: `part-${id}`, className: 'part', role: 'tabpanel', hidden: true, data: { part: id } },
        make('h1', { textContent: name }),
        id === 'camera' && mirror(ui, 'The camera is off', true),
        make('div', {}, fill())
      )
      part.setAttribute('aria-labelledby', `section-${id}`)
      built.set(id, part)
      // In the order of the list, whenever each of them is made.
      const after = sections.slice(sections.findIndex((one) => one.id === id) + 1).map((one) => built.get(one.id)).find(Boolean)
      column.insertBefore(part, after ?? null)
    }
    return built.get(id)
  }

  /** Shows the chosen section, or with words in the search every row that has them, under the names of their sections. */
  function draw() {
    const asked = field.value.toLowerCase().split(/\s+/).filter(Boolean)
    const has = (text) => asked.every((word) => text.includes(word))
    let found = 0
    column.querySelectorAll('.later').forEach((one) => one.remove())
    for (const { id, name, words } of sections) {
      if (!asked.length && id !== now && !built.has(id)) continue
      const part = build(id)
      const title = `${name} ${words}`.toLowerCase()
      const whole = has(title)
      let hits = 0
      for (const one of part.querySelectorAll('.group')) {
        let some = 0
        let opener // the row whose choice decides whether the ones below it are there
        for (const row of one.querySelectorAll('.rows > *')) {
          const hit = has(`${title} ${one.ariaLabel.toLowerCase()} ${row.dataset.words ?? ''}`)
          const { why } = row.dataset
          row.classList.toggle('miss', !hit)
          if (!why) opener = row
          if (!hit) continue
          some++
          if (!asked.length || !why) continue
          opener.classList.remove('miss')
          if (row.hidden) row.before(make('p', { className: 'later' }, make('b', { textContent: row.querySelector('.name').firstChild.data }), ` ${why}`))
        }
        one.classList.toggle('miss', !some)
        hits += some
      }
      part.classList.toggle('whole', whole)
      part.hidden = asked.length ? !hits && !whole : id !== now
      if (!part.hidden) found++
    }
    page.classList.toggle('finding', asked.length > 0)
    empty.hidden = !field.value
    none.hidden = !asked.length || found > 0
    say(nothing, none.hidden ? '' : `No setting has “${field.value.trim()}” in it.`)
    for (const [id, tab] of tabs) {
      const here = !asked.length && id === now
      tab.ariaSelected = here
      tab.tabIndex = id === now ? 0 : -1
      tab.toggleAttribute('data-first', id === now)
    }
    ui.settle() // the picture of the camera and the level of the microphone may be seen now, or not any more
  }

  function open(id) {
    if (!tabs.has(id)) return
    stop()
    now = id
    localStorage.setItem(KEPT, id)
    field.value = ''
    draw()
    pane.scrollTop = 0
  }

  function clear(focus) {
    field.value = ''
    draw()
    if (focus) field.focus()
  }

  field.oninput = () => {
    draw()
    pane.scrollTop = 0
  }
  field.onkeydown = (event) => {
    if (event.key !== 'Escape' || !field.value) return
    event.preventDefault()
    clear()
  }
  addEventListener('keydown', (event) => {
    const { key, ctrlKey, metaKey, altKey, shiftKey } = event
    if (ui.view !== 'settings' || event.defaultPrevented || document.querySelector('dialog[open]') || altKey || shiftKey || key.toLowerCase() !== 'f' || !(mac ? metaKey : ctrlKey)) return
    event.preventDefault()
    field.focus()
    field.select()
  })

  /** Without "Never" a link has to close some day: the longest time there is comes nearest. */
  const noNever = () => !ui.info.canNever && ui.settings.hours === 0 && ui.change({ hours: 168 })

  return {
    show(view, detail) {
      if (view !== 'settings') return stop()
      noNever()
      if (typeof detail === 'string' && tabs.has(detail)) open(detail)
      else draw()
    },
    changed() {
      noNever()
      if (field.value && ui.view === 'settings') draw() // a row can have come or gone
    }
  }
}

// First start

function openHello(ui) {
  const { dulo } = window
  const mac = ui.info.platform === 'darwin'
  const page = document.querySelector('[data-in="hello"]')
  const signedIn = () => ui.info.drive === 'signed-in'

  let step // the one that is shown
  let order = [] // the steps this time
  let fresh = false // nobody has been through it yet: where somebody is gets stored
  let home = 'record' // the view somebody came from
  let signed = signedIn()
  let allowed = false // the screen of a Mac
  let asked = false // System Settings were opened

  // What Dulo is, and Google

  const google = signIn(ui)
  const free = make('p', { className: 'lead', textContent: 'It is free, and your videos stay on your computer.' })
  const later = button({ name: 'Not now', onclick: () => go('inputs') })
  const hello = make(
    'section',
    { data: { step: 'hello' } },
    make('h1', { tabIndex: -1, textContent: 'Dulo records your screen, your face and your voice.' }),
    google,
    free,
    foot(later)
  )

  // Camera and microphone

  const hears = make('p', { className: 'hears', role: 'status' })
  const start = button({ name: 'Start', look: 'main', onclick: () => go('screen') })
  const inputs = make(
    'section',
    { data: { step: 'inputs' } },
    make('h1', { tabIndex: -1, textContent: 'This is how you look and sound.' }),
    mirror(ui, 'Switch the camera on to see yourself'),
    make(
      'div',
      { className: 'scroll' },
      group({ name: 'Camera', on: 'face', resets: false }, device({ key: 'faceId', name: 'Which camera' })),
      group(
        { name: 'Microphone', on: 'mic', resets: false },
        device({ key: 'micId', name: 'Which microphone' }),
        make('div', { className: 'row tall' }, meter()),
        hears
      ),
      behindYou()
    ),
    foot(start)
  )

  let ear // the microphone that is listened to
  let heard = false
  let since = 0 // when the silence began
  let ticking
  function listen() {
    const time = performance.now()
    if (ear !== ui.ear) {
      ear = ui.ear
      heard = false
      since = time
    }
    if (!ear || ear.trouble) since = time
    if ((ear?.level() ?? 0) > HEARD) heard = true
    const waits = time - since > SILENT ? 'Nothing yet. Is the right microphone chosen?' : 'Say something. The bar should move.'
    say(hears, !ui.settings.mic ? '' : (ear?.trouble?.text ?? (heard ? 'Dulo hears you.' : waits)))
    hears.classList.toggle('error', Boolean(ear?.trouble))
  }

  // The screen of a Mac

  const says = make('p', { className: 'lead', role: 'status' })
  const allow = button({ name: 'Open System Settings', onclick: openPrivacy })
  const again = button({ name: 'Restart Dulo', onclick: () => dulo.restart().catch((error) => ui.note(ui.plain(error))) })
  const skip = button({ name: 'Not now', onclick: finish })
  const screen = make(
    'section',
    { data: { step: 'screen' } },
    make('h1', { tabIndex: -1, textContent: 'Allow Dulo to record your screen.' }),
    says,
    make('div', { className: 'acts' }, allow, again),
    foot(skip)
  )

  async function openPrivacy() {
    try {
      await dulo.askAccess('screen')
      await dulo.openPrivacy('screen')
    } catch (error) {
      return ui.note(ui.plain(error))
    }
    asked = true
    draw()
  }

  addEventListener('focus', async () => {
    if (ui.view !== 'hello' || step !== 'screen' || allowed) return
    if ((await dulo.access()).screen !== 'granted') return
    allowed = true
    draw()
  })

  // From step to step

  function foot(...forward) {
    const back = button({ sign: 'back', name: 'Back', look: 'plain', onclick: goBack })
    return make('footer', {}, back, make('span', { className: 'count' }), forward)
  }

  function draw() {
    const at = order.indexOf(step)
    for (const one of page.children) {
      const [back, count] = one.lastElementChild.children
      back.hidden = at < 1 && fresh
      say(count, order.length > 2 ? `${at + 1} of ${order.length}` : '') // two pages need no numbers
    }
    // Nothing to answer: somebody is signed in already, or this copy of Dulo cannot do it.
    const over = ui.info.drive !== 'signed-out'
    google.hidden = !(free.hidden = ui.info.drive !== 'off')
    say(later, over ? 'Continue' : 'Not now')
    later.classList.toggle('main', over)
    later.classList.toggle('plain', !over)
    say(start, order.includes('screen') ? 'Continue' : 'Start')
    // One white button at a time: first the one that opens the settings of the Mac, then the one that goes on.
    say(says, allowed ? ALLOWED : ALLOW)
    allow.hidden = allowed
    allow.classList.toggle('main', !asked && !allowed)
    again.classList.toggle('main', asked && !allowed)
    say(skip, allowed ? 'Continue' : 'Not now')
    skip.classList.toggle('main', allowed)
  }

  function go(to) {
    // After the restart that a Mac wants, nothing is left to do here.
    if (!order.includes(to)) return queueMicrotask(finish)
    const way = Math.sign(order.indexOf(to) - order.indexOf(step))
    const came = step
    step = to
    for (const one of page.children) one.hidden = one.dataset.step !== step
    if (fresh) ui.change({ welcome: step })
    draw()
    ui.settle()
    clearInterval(ticking)
    if (step === 'inputs') ticking = setInterval(listen, 100)
    const shown = page.querySelector(`[data-step="${step}"]`)
    if (came && way && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      shown.animate({ opacity: [0.4, 1], translate: [`${way * 8}px 0`, '0 0'] }, { duration: 250, easing: 'cubic-bezier(0, 0, 0, 1)' })
    }
    shown.querySelector('h1').focus() // so that it is read out
  }

  function goBack() {
    const before = order[order.indexOf(step) - 1]
    if (before) go(before)
    else if (!fresh) ui.show(home)
  }

  function finish() {
    if (ui.view !== 'hello') return
    const showTour = fresh
    if (ui.settings.welcome !== 'done') ui.change({ welcome: showTour ? 'tour' : 'done' })
    ui.show('record', showTour ? { tour: true } : undefined)
  }

  addEventListener('keydown', (event) => {
    const { key, target } = event
    const main = () => page.querySelector(`[data-step="${step}"] .main:not([hidden])`)
    // A menu or a field that is open takes Escape for itself.
    const taken = target.closest?.('select, input:not([type="checkbox"], [type="radio"]), dialog, [popover]')
    if (ui.view !== 'hello' || !step || event.defaultPrevented || event.repeat || taken) return
    if (key === 'Escape') goBack()
    else if (key === 'Enter' && (target === document.body || target.tagName === 'H1')) main()?.click()
    else return
    event.preventDefault()
  })

  page.append(hello, inputs, screen)
  for (const one of page.children) one.hidden = true

  return {
    show(view, detail) {
      if (view !== 'hello') {
        home = view
        step = undefined
        clearInterval(ticking)
        return
      }
      if (step && !detail?.step) return // show() can come again while the first start is open
      const { welcome } = ui.settings
      const blocked = mac && ui.info.screenBlocked
      fresh = welcome !== 'done'
      signed = signedIn()
      allowed = asked = false
      // Somebody who only has to allow the screen sees only that.
      order = !fresh && detail?.step === 'screen' ? ['screen'] : ['hello', 'inputs', ...(blocked ? ['screen'] : [])]
      step = undefined
      go(detail?.step ?? (fresh && ['inputs', 'screen'].includes(welcome) ? welcome : 'hello'))
    },
    changed() {
      if (ui.view !== 'hello') return
      const on = signedIn()
      const came = on && !signed
      signed = on
      draw()
      if (came && step === 'hello') go('inputs') // the sign-in worked
    }
  }
}
