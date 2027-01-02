// The floating bar: ready to record, and from the countdown to the finished video. It is a window of its own, but its elements
// are made here and this page does all the work, so a recording goes on even when that window closes.
import { canEncodeVideo } from '../node_modules/mediabunny/dist/bundles/mediabunny.min.mjs'
import { blocks, OPEN_PRIVACY } from './devices.js'
import { writeKeys } from './keys.js'
import { icon, keep, make, meter, say } from './kit.js'
import { openNotes } from './notes.js'
import { record } from './recorder.js'
import { clock } from './words.js'

const RIM = 10 // transparent space around the bar, for its shadow. See bar.css
const TOOLS = [['pen', 'Pen', 'scribble'], ['marker', 'Marker', 'marker'], ['arrow', 'Arrow', 'arrow'], ['box', 'Box', 'box']]
// Each is at least 3:1 against white and against black, so a drawing shows on anything.
const COLOURS = { Pink: '#e93d9a', Orange: '#e8590c', Green: '#1b9e50', Blue: '#2f7bf0', Violet: '#8e5cf0' }
const SIGNS = { screen: 'screen', window: 'window', area: 'area', camera: 'person' }
const LOST = { face: 'your face', mic: 'your microphone', sound: 'the computer sound' }
const ENDED = {
  closed: 'The window was closed, so Dulo stopped and saved the video.',
  screen: 'The screen was unplugged, so Dulo stopped and saved the video.',
  locked: 'The computer was locked, so Dulo stopped and saved the video.',
  disk: 'Dulo could not write any more. The disk may be full. Everything up to that point is saved.',
  error: 'The recording stopped by itself. Everything up to that point is saved.'
}
// When there is no recording yet, so there is nothing to save.
const FAILED = {
  closed: 'That window was closed. Choose another one.',
  screen: 'That screen was unplugged. Choose another one.',
  locked: 'The computer was locked, so nothing was recorded.',
  disk: 'Dulo could not write the video. The disk may be full.'
}
const BUTTONS = { voice: 'mute', hide: 'hide', zoom: 'zoom', big: 'big', draw: 'draw', pause: 'pause' } // and what main.js calls their keys
const PATIENCE = 10_000 // how long the end of a recording may take, in milliseconds
const CANCELLED = new Error('cancelled')

const moment = (ms) => new Promise((done) => setTimeout(done, ms))

/** A button with a sign. The second one is there while it has the class "off" or "turned". */
const push = (id, name, ...signs) => make('button', { id, className: 'icon', title: name, ariaLabel: name }, signs.map(icon))
const line = () => make('hr')
const grip = () => make('span', { className: 'grip', title: 'Move the bar' }, icon('grip'))

function rename(element, name) {
  if (element.title !== name) element.title = element.ariaLabel = name
}

// A single quiet tone. It ends before the clock of the recording starts, so it is not in the sound of the computer.
async function chime(hz) {
  let audio
  try {
    audio = new AudioContext()
    const tone = audio.createOscillator()
    const gain = audio.createGain()
    tone.frequency.value = hz
    tone.connect(gain).connect(audio.destination)
    const now = audio.currentTime
    gain.gain.setValueAtTime(0, now)
    gain.gain.linearRampToValueAtTime(0.045, now + 0.012)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16)
    tone.start()
    tone.stop(now + 0.18)
    await moment(250)
  } catch (error) {
    console.warn(error)
  } finally {
    await audio?.close().catch(console.warn)
  }
}

export function openBar(ui) {
  const { dulo } = window
  const windows = ui.info.platform === 'win32'
  const mac = ui.info.platform === 'darwin'

  let room // the window
  let form = 'studio'
  let opening
  let dressed = false // it has its styles, so its size can be measured
  let fitted // the size main.js knows
  let early = false // the recording was started from the bar
  const notes = openNotes(ui)
  keep(() => { if (room && !room.closed) room.document.documentElement.dataset.glass = ui.settings.glass })

  // Ready: what is recorded, what goes in, and Record

  const sign = make('span')
  const name = make('span', { dir: 'auto' })
  const list = make('select', { id: 'choose', ariaLabel: 'What to record' })
  let choices = []
  let listed = -Infinity // when they were asked for
  async function look() {
    if (performance.now() - listed < 3000) return
    listed = performance.now()
    choices = await ui.studio.choices()
    const groups = [make('optgroup', { label: 'Record' }), make('optgroup', { label: 'One window' })]
    for (const { kind, name } of choices) groups[Number(kind === 'window')].append(make('option', { textContent: name }))
    list.replaceChildren(...groups.filter((group) => group.children.length))
    list.selectedIndex = choices.findIndex(({ kind, id }) => kind === ui.settings.kind && (!id || id === ui.source?.id))
  }
  list.onpointerenter = list.onfocus = look
  list.onchange = () => ui.studio.choose(choices[list.selectedIndex])

  const inputs = [['face', 'Camera', 'camera'], ['mic', 'Microphone', 'mic'], ['sound', 'Computer sound', 'sound']].map(([key, words, sign]) => {
    const on = push(key, words, sign, `${sign}-off`)
    if (key === 'mic') on.append(meter(true))
    on.onclick = () => ui.flip(key, !ui.settings[key])
    keep(() => {
      const alone = key === 'face' && ui.settings.kind === 'camera'
      const active = alone || ui.settings[key]
      const trouble = active && { face: ui.camera, mic: ui.ear }[key]?.trouble
      on.ariaPressed = Boolean(active)
      on.disabled = alone
      on.classList.toggle('off', !active)
      on.classList.toggle('bad', Boolean(trouble))
      rename(on, trouble ? trouble.text : `${words}: ${active ? 'on' : 'off'}`)
    })
    return on
  })
  const go = make('button', { id: 'record', className: 'record', onclick: ui.start }, make('span', { ariaHidden: 'true' }, make('i')), 'Record')
  const home = push('studio', 'Open Dulo', 'focus')
  home.onclick = () => dulo.float(false)
  const news = make('span', { id: 'news', role: 'status', hidden: true }) // about the last video
  const ready = make('div', { className: 'controls' }, grip(), make('label', { className: 'what' }, sign, name, icon('down'), list), line(), inputs, line(), news, go, home)
  keep(() => {
    const { kind } = ui.settings
    const words = { area: 'Part of the screen', camera: 'Only me' }[kind] ?? ui.source?.name ?? (kind === 'window' ? 'Choose a window' : 'Whole screen')
    say(name, kind === 'screen' ? 'Whole screen' : words)
    if (sign.dataset.kind !== kind) sign.replaceChildren(icon(SIGNS[kind]))
    sign.dataset.kind = kind
    fit()
  })

  // Recording

  const time = make('span', { id: 'time', role: 'timer', ariaLive: 'off' })
  const silent = make('span', { id: 'silent', role: 'status' })
  const pause = push('pause', 'Pause', 'pause', 'play')
  const loud = make('span', { className: 'meter small', ariaHidden: 'true' }, [6, 12, 9, 13, 7].map((tall) => {
    const bar = make('i')
    bar.style.setProperty('--tall', tall)
    return bar
  }))
  const voice = push('voice', 'Mute my microphone', 'mic', 'mic-off')
  voice.append(loud)
  const hide = push('hide', 'Hide my face', 'camera', 'camera-off')
  const zoom = push('zoom', 'Zoom in', 'zoom')
  const big = push('big', 'Show my face big', 'big')
  const draw = push('draw', 'Draw on the screen', 'pencil')
  const paper = push('notes', 'Show my notes', 'note')
  const discard = push('discard', 'Throw away', 'trash')
  const stopper = make('button', { id: 'stop', className: 'stop' }, make('i'), make('span'))
  const live = make('div', { className: 'controls' }, grip(), make('i', { className: 'dot' }), time, silent, line(), pause, voice, hide, line(), zoom, big, draw, paper, line(), discard, stopper)
  const does = { voice, hide, zoom, big, draw, pause }

  // Drawing

  const radio = (name, value, words, checked, ...rest) => make('label', { title: words }, make('input', { type: 'radio', name, value, checked, ariaLabel: words }), ...rest)
  const tool = make('fieldset', { id: 'tool', ariaLabel: 'Tool' }, TOOLS.map(([value, words, sign], i) => radio('tool', value, words, !i, icon(sign))))
  const colours = make('fieldset', { id: 'colours', ariaLabel: 'Colour' }, Object.entries(COLOURS).map(([words, value], i) => {
    const dot = make('i')
    dot.style.setProperty('--colour', value)
    return radio('colour', value, words, !i, dot)
  }))
  const undo = push('undo', 'Undo', 'undo')
  const clear = make('button', { id: 'clear', className: 'plain', textContent: 'Clear', title: 'Clear the drawing' })
  const tools = make('div', { id: 'tools', className: 'controls', hidden: true }, tool, line(), colours, line(), undo, clear)

  // The question, and the end

  const yes = make('button', { id: 'keep', className: 'main', textContent: 'Keep going' })
  const again = make('button', { id: 'restart', textContent: 'Start over' })
  const away = make('button', { id: 'throw', className: 'bad', textContent: 'Throw away' })
  const question = make('div', { id: 'sure', className: 'controls', role: 'alertdialog', ariaLabel: 'Throw this away?' }, make('b', { textContent: 'Throw this away?' }), yes, again, away)
  const saving = make('div', { className: 'controls' }, make('i', { className: 'wait' }), make('span', { role: 'status', textContent: 'Saving your video…' }))

  const rows = [ready, live, question, saving]
  const all = make('main', { className: 'bar' }, tools, rows)
  const hold = document.createDocumentFragment() // keeps the elements while there is no window for them
  hold.append(all)

  // The window

  function see(row) {
    for (const one of rows) one.hidden = one !== row
    fit()
    ui.settle() // the microphone is heard only while its level is to be seen
  }

  /** Main.js gives the window the size of what is in it. Its lower edge and its middle stay where they are. */
  function fit() {
    if (!dressed || !room || room.closed) return
    const { width, height } = all.getBoundingClientRect()
    const size = { width: Math.ceil(width) + 2 * RIM, height: Math.ceil(height) + 2 * RIM }
    if (fitted?.width === size.width && fitted.height === size.height) return
    fitted = size
    return dulo.barSize(size)
  }

  async function changeForm(next) {
    form = next
    if (next !== 'bar') notes.show(false)
    if (next === 'studio') {
      hold.append(all)
      if (room) room.name = '' // or a window with that name that is not quite gone yet would be taken for a new one
      room?.close()
      room = opening = fitted = undefined
      dressed = false
      return
    }
    if (!room || room.closed) {
      await dulo.barSize({ width: 560, height: 56 + 2 * RIM }) // about what it is going to be
      if (form !== next) return
      room = window.open('about:blank', 'bar')
      if (!room) {
        if (form === 'float') await dulo.float(false)
        else stop()
        return
      }
      const page = room.document
      page.title = 'Dulo bar'
      page.documentElement.lang = 'en'
      page.documentElement.dataset.glass = ui.settings.glass
      page.body.dataset.system = document.body.dataset.system
      page.body.append(document.querySelector('svg:has(symbol)').cloneNode(true), all)
      room.addEventListener('keydown', escape)
      opening = Promise.all(['kit.css', 'bar.css'].map((name) => new Promise((done) => {
        page.head.append(Object.assign(page.createElement('link'), { rel: 'stylesheet', href: new URL(name, import.meta.url).href, onload: done, onerror: done }))
      })))
    }
    await opening
    if (form !== next || !room) return
    dressed = true
    if (next === 'float') see(ready)
    await fit()
    await new Promise((done) => room.requestAnimationFrame(() => done()))
    if (form === next) await dulo.shown()
  }
  dulo.on('form', changeForm)

  // Recording

  let what // the screen or window that is recorded
  let scene // what main.js says about it: { spot, filmed, faceless, upright, area, keys }, where the last one tells which keys no other app has
  let starting // there until the first picture is taken: an AbortController
  let counted // the countdown is over
  let locked = false // the computer, during this recording. The capture ends then, and can be the first to say so
  let recording
  let heard = false // whether the microphone has picked up anything yet
  let chip = true // the graphics chip may encode. After a failure it rests until Dulo starts again
  let goOn = false // the recording goes on when the question is answered
  let kept = -Infinity // when it was answered with "Keep going"
  let told // to main.js, see tellMenu()
  let faceless = false // the round window is away

  async function start(source) {
    if (starting || recording || ui.busy) return
    starting = new AbortController()
    what = source
    early = form === 'float'
    await ui.answered() // who switches the camera on and presses Record at once wants it in the video
    return begin()
  }

  /** `same` is what "Start over" keeps: { muted, hidden }. */
  async function begin(same) {
    const { kind } = ui.settings
    locked = false
    const over = new Promise((done) => (counted = done))
    try {
      scene = await dulo.begin({ sourceId: what?.id, displayId: what?.displayId })
    } catch (error) {
      return giveUp(ui.plain(error))
    }
    const { id } = scene
    faceless = scene.faceless || Boolean(same?.hidden) // who was hidden before "Start over" stays so during the countdown
    const { face, mic, encoder } = ui.settings // now: opening the file can take seconds
    heard = false
    voice.hidden = !mic
    silent.hidden = true
    hide.hidden = big.hidden = !face || kind === 'camera'
    zoom.hidden = kind === 'camera' || (kind === 'window' && !windows)
    draw.hidden = !['screen', 'area'].includes(kind)
    paper.hidden = !notes.useful
    notes.start(same ? notes.shown : ui.settings.showNotes)
    for (const id in BUTTONS) caption(id)
    quiet('Get ready…')
    try {
      recording = await record({
        ...same, kind, scene, settings: ui.settings, picture: ui.picture, ready: over,
        encoder: chip ? encoder : 'software',
        camera: ui.camera,
        signal: starting.signal,
        write: (bytes) => dulo.write(id, bytes),
        onEnd: stop
      })
    } catch (error) {
      await dulo.cancel({}).catch(console.error) // the file may be held by another program
      if (error === CANCELLED) return giveUp()
      const message = locked ? 'locked' : error.message
      if (FAILED[message]) return giveUp(FAILED[message])
      console.error(error)
      await ui.refresh() // a Mac may have taken the screen away
      if (kind === 'camera') return giveUp('Dulo could not record your camera. Check your camera and try again.')
      if (kind !== 'window') return giveUp('Dulo could not record the screen. Try again.')
      return giveUp(message === 'no picture' ? 'That window is minimised. Open it, then try again.' : 'Dulo could not record that window. Choose it again.')
    }
    starting = undefined
    live.classList.remove('counting')
    stopper.lastElementChild.textContent = 'Stop'
    press()
    tick()
    fit()
  }

  /** The bar while nothing is recorded: before the first picture, and while everything is thrown away. */
  function quiet(words, last) {
    live.classList.remove('paused')
    live.classList.add('counting')
    say(time, words)
    stopper.lastElementChild.textContent = 'Cancel'
    stopper.hidden = Boolean(last)
    showTools(false)
    see(live)
  }

  async function giveUp(why) {
    starting = undefined
    if (!why) return leave(early ? 'float' : 'studio', 'record')
    await leave('studio', 'record')
    dulo.front()
    ui.note(why)
  }

  /** Main.js changes what is to be seen out of sight, then the page draws the view and lets it come back. */
  async function leave(next, view, detail) {
    faceless = false
    await dulo.shape(next)
    if (next === 'studio') await ui.turn(view, detail)
    else ui.show(view)
    ui.refresh() // how much room the disk has now
  }

  /** Says what a button does, and which keys do the same. A switch keeps its name, and `tip` says what the next click does. */
  function caption(id, words = does[id].dataset.does ?? does[id].ariaLabel, tip = words) {
    const button = does[id]
    const key = BUTTONS[id]
    button.dataset.does = words
    const signs = writeKeys(ui.settings[`key${key[0].toUpperCase()}${key.slice(1)}`], mac, 'span').map((part) => part.firstElementChild?.textContent ?? part.textContent)
    const title = tip + (scene.keys.includes(key) ? ` (${signs.join(mac ? '' : '+')})` : '')
    if (button.ariaLabel !== words) button.ariaLabel = words
    if (button.title !== title) button.title = title
  }

  // Shows on the buttons what the recording does.
  function press() {
    const { paused, muted, hidden, closer } = recording
    live.classList.toggle('paused', paused)
    // On a Mac the round window is filmed, and nobody wants to see there what is wrong with a camera.
    const now = hidden || scene.faceless || Boolean(scene.filmed && ui.camera?.trouble)
    if (faceless !== now) {
      faceless = now
      ui.settle()
    }
    caption('pause', paused ? 'Resume' : 'Pause')
    caption('voice', 'Mute my microphone', muted ? 'Unmute my microphone' : undefined)
    caption('hide', 'Hide my face', hidden ? 'Show my face' : undefined)
    pause.classList.toggle('turned', paused)
    for (const [button, on] of [[voice, muted], [hide, hidden], [zoom, closer], [big, recording.big]]) button.ariaPressed = Boolean(on)
    rename(paper, notes.shown ? 'Hide my notes' : 'Show my notes')
    notes.run(!paused)
    voice.classList.toggle('off', muted)
    hide.classList.toggle('off', hidden)
    if (mac) tellMenu({ paused, muted, hidden, closer: Boolean(closer), big: Boolean(recording.big) })
  }

  /** While a Mac records the whole screen, there is a menu next to its clock as well. It can hide the bar, which is in the video. */
  function tellMenu(now) {
    const news = { time: clock(recording.elapsed()), asking: !question.hidden, ...now }
    if (JSON.stringify(news) === told) return
    told = JSON.stringify(news)
    dulo.state(news)
  }

  function tick() {
    if (!recording) return
    const { stopAfter } = ui.settings
    if (stopAfter && recording.elapsed() >= stopAfter * 60_000) return stop()
    say(time, clock(recording.elapsed()))
    press()
    const level = recording.paused || recording.muted ? 0 : recording.level()
    heard ||= level > 0.03 || recording.muted
    const deaf = recording.missing.has('mic') ? 'No microphone' : ui.settings.mic && !heard && recording.elapsed() > 6000 ? 'Can’t hear you' : ''
    if (silent.textContent !== deaf) {
      silent.textContent = deaf
      silent.hidden = !deaf
      voice.hidden = !ui.settings.mic || Boolean(deaf)
    }
    loud.style.setProperty('--level', level.toFixed(2))
    fit()
    setTimeout(tick, 100)
  }

  // What the buttons, the keys and the menu ask for, while there is a recording.
  const DO = {
    pause: () => (recording.paused ? recording.resume() : recording.pause()),
    zoom: () => recording.toggleZoom(),
    big: () => ui.settings.face && recording.toggleBig(),
    voice: () => ui.settings.mic && recording.mute(),
    hide: () => ui.settings.face && recording.hide()
  }
  function act(name) {
    if (!recording || !question.hidden) return
    DO[name]()
    press()
  }

  /** What is on the disk can be finished even when the recorder does not answer any more. Answers with what went wrong in writing it. */
  async function end(finished) {
    recording = undefined
    notes.run(false)
    dulo.draw(false)
    showTools(false)
    const problem = await Promise.race([finished.stop().catch((error) => (console.error(error), error)), moment(PATIENCE)])
    const { chipFailed } = ui.settings
    if (finished.hardwareFailed) {
      chip = false
      // Twice in a row is no bad luck: then not again, until there is a new Dulo.
      ui.change(chipFailed ? { encoder: 'software' } : { chipFailed: true })
    } else if (chip && chipFailed) ui.change({ chipFailed: false })
    return problem
  }

  async function stop(reason = 'asked') {
    locked ||= reason === 'locked'
    if (starting) return starting.abort(reason === 'asked' ? CANCELLED : new Error(reason))
    if (!recording) return
    const finished = recording
    const trouble = ui.camera?.trouble
    see(saving)
    const ending = end(finished)
    if (mac) dulo.state({ time: clock(finished.elapsed()), saving: true }) // nothing is filmed any more, so the bar may come up to say so
    const problem = await ending
    if (ui.settings.chime) chime(440)
    let video
    try {
      video = await dulo.finish()
    } catch {
      await leave('studio', 'record')
      return ui.note(`Dulo could not finish the video. Is ${ui.settings.folder} still there? Dulo tries again when it starts.`)
    }
    if (!video) return // Dulo is closing
    const without = [...finished.missing].map((name) => LOST[name])
    if (locked) reason = 'locked'
    if (problem && reason !== 'error') reason = 'disk' // the last seconds are missing, whatever it ended for
    const stays = ui.settings.after === 'stay'
    const words = ENDED[reason] ?? (without.length ? `Recorded without ${without.join(' and ')}. ` : '')
    const show = { label: 'Show it', run: () => ui.show('video', { ...video, saved: true }) }
    const link = stays ? linkFor(video) : undefined
    if (stays && early && !words) {
      await leave('float', 'record')
      const answer = await link
      if (!answer) return
      if (!answer.why) return tell('Link copied')
      if (!ui.busy) dulo.front()
      return ui.note(`Your video is saved. ${answer.words}`, show)
    }
    await leave('studio', stays ? 'record' : 'video', { ...video, seconds: finished.elapsed() / 1000, saved: true })
    let said = [words, undefined]
    if (!ENDED[reason] && words) {
      const { why, kind } = await whyWithout(finished.missing, trouble)
      said = [words + why, kind && { label: OPEN_PRIVACY, run: () => dulo.openPrivacy(kind) }]
    } else if (!words && stays) said = ['Your video is saved.', show]
    if (said[0]) ui.note(...said)
    const answer = await link
    if (answer) ui.note(`${said[0]} ${answer.words}`, said[1] ?? show)
  }

  /** The link that the page of a new video would make, which nobody opens with "Stay ready for the next one". Answers nothing when none is wanted. */
  async function linkFor(video) {
    if (!ui.settings.autoLink || ui.info.drive !== 'signed-in') return
    const why = await ui.linkFor(video).catch(ui.plain)
    return { why, words: why ? `There is no link. ${why}` : 'The link is copied.' }
  }

  /** Says something in the bar that is ready, for a moment. */
  let telling
  function tell(words) {
    clearTimeout(telling)
    news.hidden = !words
    say(news, words)
    fit()
    if (words) telling = setTimeout(tell, 6000, '')
  }

  /** Why something is not in the video, and what the system has to allow for it. */
  async function whyWithout(missing, trouble) {
    const kind = missing.has('mic') ? 'microphone' : missing.has('face') ? 'camera' : 'screen' // which on a Mac includes its sound
    if (kind === 'camera' && trouble?.code === 'no-blur') return { why: trouble.text }
    if ((kind === 'camera' && trouble?.code === 'blocked') || (await dulo.access())[kind] === 'denied') return { why: blocks(kind), kind }
    if (mac && kind === 'screen') return { why: 'Allow Dulo to record the sound of your Mac.', kind }
    return { why: kind === 'screen' ? 'Your computer did not give it.' : 'It was unplugged, or another app used it.' }
  }

  // Throwing away

  function ask() {
    if (!recording || !question.hidden) return
    goOn = !recording.paused
    if (goOn) recording.pause()
    showTools(false)
    dulo.draw(false)
    see(question)
    yes.focus()
  }

  async function goOnThen() {
    kept = performance.now()
    see(live)
    discard.focus()
    press()
    if (!goOn) return
    if (mac) await moment(150) // where the person has hidden the bar, it came up for the question and has to be out of the picture again
    if (recording?.paused) recording.resume()
    if (recording) press()
  }

  async function throwAway(over) {
    if (!recording) return
    if (over) starting = new AbortController()
    const { muted, hidden } = recording
    quiet(over ? 'Get ready…' : 'Throwing it away…', !over)
    await end(recording)
    await dulo.cancel({ again: over }).catch(console.error)
    if (over) return begin({ muted, hidden })
    await leave(early ? 'float' : 'studio', 'record')
    if (!early) ui.note('Thrown away. Nothing was saved.', { brief: true })
  }

  // Drawing

  const chosen = (fields) => fields.querySelector(':checked').value

  function showTools(on) {
    if (tools.hidden === on) {
      tools.hidden = !on
      fit()
    }
    draw.ariaPressed = on
    if (on) dulo.ink({ tool: chosen(tool), colour: chosen(colours) })
  }
  tool.onchange = () => dulo.ink({ tool: chosen(tool) })
  colours.onchange = () => dulo.ink({ colour: chosen(colours) })
  undo.onclick = () => dulo.ink({ undo: true })
  clear.onclick = () => dulo.ink({ clear: true })
  draw.onclick = () => {
    if (!recording) return
    const on = tools.hidden
    showTools(on)
    dulo.draw(on)
  }

  paper.onclick = () => {
    notes.show(!notes.shown)
    if (recording) press()
  }

  // Wiring

  // Not the second click of a double click on "Keep going" or on the bin: others come up right under it.
  const meant = ({ detail }) => detail < 2 || performance.now() - kept > 500
  for (const id in DO) does[id].onclick = (event) => meant(event) && act(id)
  stopper.onclick = (event) => meant(event) && stop()
  discard.onclick = ask
  yes.onclick = goOnThen
  again.onclick = ({ detail }) => detail < 2 && throwAway(true)
  away.onclick = ({ detail }) => detail < 2 && throwAway(false)
  function escape(event) {
    if (event.key !== 'Escape' || question.hidden) return
    event.preventDefault()
    goOnThen()
  }

  dulo.on('counted', async () => {
    const done = counted
    if (ui.settings.chime) await chime(660)
    if (done !== counted) return
    done?.()
    if (starting) say(time, 'Starting…')
  })
  dulo.on('stop', stop)
  dulo.on('pause', (orResume) => recording && (orResume || !recording.paused) && act('pause'))
  dulo.on('pointer', (news) => recording?.point(news))
  for (const [event, id] of [['zoom', 'zoom'], ['big', 'big'], ['mute', 'voice'], ['hide', 'hide']]) dulo.on(event, () => act(id))
  dulo.on('throw', ask) // from the menu of a Mac, where the bar comes up for the question
  dulo.on('spot', (spot) => scene && (scene.spot = spot))
  dulo.on('drawing', showTools)

  // Windows offers the graphics chips of some computers only in a newer way, which main.js can switch on at the next start.
  async function findEncoder() {
    if (!windows || ui.settings.encoder) return
    if (!(await canEncodeVideo('avc', { width: 1920, height: 1080, hardwareAcceleration: 'prefer-hardware' }))) ui.change({ encoder: 'd3d12' })
  }
  findEncoder()

  return {
    start,
    get busy() {
      return Boolean(starting || recording)
    },
    get faceless() {
      return faceless
    }
  }
}
