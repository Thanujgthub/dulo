// All videos and their links: what is known about them, and the page of one video. The page Videos is in shelf.js, the player in film.js.
// Only send() lets others see a video, and only a click calls it, or a recording that ended while "autoLink" is on.
import { openAccount, OWED, signIn } from './account.js'
import { openFilm } from './film.js'
import { ask, button, icon, make, say } from './kit.js'
import { openShelf } from './shelf.js'
import { clock, day, recorded, timeIn, weight, when } from './words.js'

const MINUTE = 60_000
const TIMES = [
  [1, '1 hour', 'Close in 1 hour'],
  [24, '24 hours', 'Close in 24 hours'],
  [168, '7 days', 'Close in 7 days'],
  [0, 'Never', 'Never close']
]
const hour = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })
const whole = new Intl.DateTimeFormat('en-GB', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })

export function openShare(ui) {
  const { dulo } = window
  const page = document.querySelector('[data-in="video"]')

  const items = new Map() // name of a video, or id of a link whose video is not here -> what is known about it
  const news = new Map() // id of a link -> what its upload said last: { state, done, message }
  const renamed = new Map() // id of a link -> the new name of its video, because the storage goes on telling the old one
  let links = [] // the open ones: { id, name, link, until }
  let item // the one whose page is open
  let account // whose links these are
  let listed = false // the folder has been read
  let unread = '' // why the videos cannot be listed
  let unlisted = '' // why links may be missing in the list
  let owed = false // links have to be closed, but Google has ended the sign-in
  let changes = 0 // goes up when something changes here: what main.js was asked before that is old
  let timer // the next minute, or the end of a link
  let copied // "Copied" goes back to "Copy link"

  const inFolder = ui.info.platform === 'darwin' ? 'Show in Finder' : 'Show in folder'
  const orSay = (promise) => promise.catch((error) => ui.note(ui.plain(error)))

  // What is known

  const linkOf = ({ id, name }) => links.find((link) => (id ? link.id === id : link.name === name))
  const upload = (link) => news.get(link.id) ?? { state: 'finished' }
  const failed = (link) => upload(link).state === 'failed'
  const running = (link) => upload(link).state === 'running'
  const percent = (link) => `${Math.floor(upload(link).done * 100)}%`
  const lost = (one) => Boolean(one.why || (linkOf(one) && failed(linkOf(one))))
  const timeOf = ({ name, time }) => timeIn(name) ?? time ?? 0
  const hoursOf = (one) => one.hours ?? ui.settings.hours
  const inBucket = () => ui.info.provider === 's3'
  const times = () => TIMES.filter(([hours]) => hours || ui.info.canNever)

  /** "Today, 22:46 (cut)" for the names that Dulo gives. */
  function titleOf(name) {
    const [, start, end = ''] = /^(.*?)( \(cut(?: \d+)?\))?\.mp4$/i.exec(name) ?? [, name]
    return recorded(`${start}.mp4`) + end
  }
  const stamp = (one) => `${day(timeOf(one))}, ${hour.format(timeOf(one))}`
  const aboutOf = (one) => [titleOf(one.name).startsWith(stamp(one)) ? '' : stamp(one), weight(one.size)].filter(Boolean).join(' · ')

  function stateWords(one) {
    const link = linkOf(one)
    if (one.working === 'end') return 'Closing link…'
    if (one.working) return link && one.working === 'choose' ? 'Changing the time…' : 'Creating link…'
    if (lost(one)) return 'Link could not be made'
    if (!link) return ''
    if (running(link)) return `Uploading ${percent(link)}`
    return link.until ? `Link closes ${when(link.until)}` : 'Link stays open'
  }

  function keep(key, facts) {
    if (!items.has(key)) items.set(key, {})
    return Object.assign(items.get(key), facts)
  }

  /** The video of a link. When it is not on this computer, there is only the link. */
  function itemOf({ id, name }) {
    const video = items.get(name)
    return video?.url && linkOf(video)?.id === id ? video : keep(id, { id, name })
  }

  const videos = () => [...items.values()].filter(({ url }) => url).sort((a, b) => timeOf(b) - timeOf(a))

  function orphans() {
    if (!listed || unread) return [] // nobody knows then what is on this computer
    const taken = new Set(videos().map((one) => linkOf(one)?.id))
    return links.filter(({ id }) => !taken.has(id)).map(itemOf)
  }

  /** What the part about the link shows. */
  function stateOf(one) {
    const link = linkOf(one)
    if (one.working && one.working !== 'end') return one.working
    if (link) return failed(link) ? 'failed' : one.asking || 'made'
    if (one.why) return 'failed'
    return ui.info.drive === 'signed-in' ? 'choose' : 'signed-out'
  }

  /** Asks again when something changed here while main.js was answering. */
  async function newest(call) {
    for (;;) {
      const before = changes
      const answer = await call()
      if (before === changes) return answer
    }
  }

  async function loadVideos() {
    try {
      const found = await newest(dulo.videos)
      const names = new Set(found.map(({ name }) => name))
      for (const [key, { url, name }] of items) if (url && !names.has(name)) items.delete(key)
      for (const video of found) keep(video.name, video)
      unread = ''
    } catch (error) {
      unread = ui.plain(error)
      for (const [key, { url }] of items) if (url) items.delete(key)
    }
    listed = true
    update()
  }

  async function loadLinks() {
    if (ui.info.drive !== 'signed-in') return
    try {
      const found = (await newest(dulo.links)).map((link) => ({ ...link, name: renamed.get(link.id) ?? link.name }))
      // A link whose upload failed is not open, but the person still has to know.
      links = [...found, ...links.filter((link) => failed(link) && !found.some(({ id }) => id === link.id))]
      unlisted = ''
    } catch (error) {
      if (ui.info.drive !== 'signed-in') return
      unlisted = `Links may be missing here. ${ui.plain(error)}`
      ui.refresh() // the sign-in may be lost
    }
    update()
  }

  /** Another account has other links. */
  function follow() {
    const { drive, who, canNever } = ui.info
    const now = inBucket() ? `bucket ${who}` : drive
    if (now !== account) {
      account = now
      changes++
      links = []
      news.clear()
      unlisted = ''
      for (const one of items.values()) Object.assign(one, { hours: undefined, asking: '', why: '', sending: false })
      if (['videos', 'video'].includes(ui.view)) loadLinks()
    }
    if (!canNever && !ui.settings.hours) ui.change({ hours: 168 })
    const told = owed
    owed = Boolean(ui.info.owed)
    if (owed && !told) ui.note(OWED, { label: 'Sign in', run: () => ui.$('account').click() })
  }

  dulo.on('upload', ({ id, ...said }) => {
    news.set(id, said)
    const link = links.find((one) => one.id === id)
    if (link && said.link) Object.assign(link, { link: said.link, until: said.until }) // another time, which Google set late
    // Without a link it is the private copy of the video that was just recorded.
    if (item?.sending && !link) item.sending = { running: 'going', finished: 'there' }[said.state]
    if (said.state === 'failed') {
      ui.refresh() // the sign-in may be lost
      const one = link && itemOf(link)
      if (one?.url && one !== item && ui.view !== 'videos') {
        const words = `The link for “${titleOf(one.name)}” could not be made. ${said.message}`
        ui.note(words, { label: 'Show it', run: () => ui.show('video', one) })
      }
    }
    update()
  })

  // The link of a video

  /** Makes a link, gives the open one another time, or tries again after a failure. Answers what main.js did. `quiet`: says nothing. */
  async function send(one, hours = hoursOf(one), quiet = false) {
    if (one.working) return
    const from = ui.view
    const again = lost(one)
    const old = linkOf(one)
    Object.assign(one, { working: again ? 'failed' : 'choose', seen: false })
    if (again && old) news.delete(old.id)
    changes++
    update()
    let answer
    try {
      answer = old && !again ? await dulo.extend({ id: old.id, hours }) : await dulo.share({ name: one.name, hours })
    } catch (error) {
      answer = { message: ui.plain(error) }
    }
    changes++
    one.working = ''
    if (answer.link) made(one, { old, again, hours, from, quiet, link: { id: answer.id, name: one.name, link: answer.link, until: answer.until } })
    else {
      if (!old) one.why = answer.message
      else if (again) news.set(old.id, { state: 'failed', message: answer.message })
      else {
        ui.note(answer.late ? answer.message : `The time did not change. ${answer.message}`)
        loadLinks() // the link may be gone
      }
      if (!quiet && from === 'videos' && (!old || again)) ui.note(`The link could not be made. ${answer.message}`)
      ui.refresh() // the sign-in may be lost
    }
    update()
    return answer
  }

  /** For a video that was just recorded, without its page: the link and the copy of it, if that is wanted. Answers what went wrong. */
  async function linkFor(about) {
    const one = keep(about.name, about)
    if (!ui.settings.autoLink || ui.info.drive !== 'signed-in' || linkOf(one)) return ''
    const { link, message = '' } = (await send(one, hoursOf(one), true)) ?? {}
    return link ? dulo.copy(link).then(() => '', ui.plain) : message
  }

  function made(one, { old, again, hours, from, quiet, link }) {
    links = [link, ...links.filter(({ id }) => id !== link.id && id !== old?.id)]
    if ((!old || again) && !news.has(link.id)) news.set(link.id, { state: 'running', done: 0 })
    if (renamed.has(old?.id)) renamed.set(link.id, one.name)
    if (one.id) {
      items.delete(one.id)
      items.set((one.id = link.id), one)
    }
    Object.assign(one, { hours: undefined, asking: '', why: '', over: false, sending: '' })
    if (hours !== ui.settings.hours) ui.change({ hours })
    if (quiet) return
    const copy = () => orSay(dulo.copy(link.link))
    // What the person copied meanwhile stays.
    const left = ui.view !== from || (from === 'video' && one !== item)
    if (left) return ui.note(`The link for “${titleOf(one.name)}” is ready.`, { label: 'Copy link', run: copy })
    copy()
    const changed = old && !again
    one.says = changed && inBucket() ? 'This is a new link, and it is copied. The old one no longer works.'
      : changed ? 'The time is changed and the link is copied. Send it again, so your friend sees the new time.'
      : 'The link is copied.'
    if (from === 'videos') ui.note(`${one.says} ${closes(link)}`, { brief: true })
  }

  const closes = ({ until }) => (until ? `It closes ${when(until)}.` : 'It stays open until you close it.')

  /** For one click on a picture: the link that is there, or a new one. */
  function linkOrCopy(one) {
    const link = linkOf(one)
    if (link && !lost(one)) {
      orSay(dulo.copy(link.link))
      ui.note(`The link is copied. ${running(link) ? 'Anyone can watch it when the upload is done.' : closes(link)}`, { brief: true })
    } else if (ui.info.drive === 'signed-in') send(one)
    else ui.show('video', one) // there is the button to sign in
  }

  async function end(one) {
    if (one.working || !linkOf(one)) return
    const film = one.url ? 'The video stays on this computer.' : 'This also deletes the video, because it is not on this computer.'
    if (!(await ask({ title: 'Close this link?', text: `It stops working for everybody. ${film}`, yes: 'Close link', no: 'Keep link' }))) return
    const link = linkOf(one)
    if (!link || one.working) return // it was over meanwhile
    one.working = 'end'
    changes++
    update()
    const problem = await dulo.unshare(link.id).then(() => '', ui.plain)
    changes++
    Object.assign(one, { working: '', asking: '', says: '' })
    if (problem) ui.refresh() // the sign-in may be lost
    else {
      links = links.filter(({ id }) => id !== link.id)
      if (one.id) items.delete(one.id)
    }
    update()
    ui.note(problem || `Link closed. ${one.url ? 'The video is still on this computer.' : 'Its video is deleted.'}`, { brief: !problem })
  }

  // The videos themselves

  /** Lets go of the file, or Windows does not let anybody change it. Answers what opens it again. */
  function release(one) {
    shelf.release(one)
    if (one !== item) return () => {}
    const at = film.time
    film.close()
    return () => one === item && film.open(one.url, at)
  }

  /** Answers what went wrong, if something did. */
  async function rename(one, to) {
    const back = release(one)
    try {
      const old = one.name
      const name = await dulo.rename({ name: old, to })
      const link = linkOf(one)
      changes++
      items.delete(old)
      one.name = name
      items.set(name, one)
      if (link) {
        link.name = name
        renamed.set(link.id, name)
      }
      await loadVideos() // it has another address now
      back()
    } catch (error) {
      back()
      return ui.plain(error)
    }
  }

  /** A field in the place of a name. Enter or a click beside it keeps the new name, Escape does not. */
  function edit(one, place, back) {
    if (place.hidden) return
    const title = titleOf(one.name)
    const input = make('input', {
      type: 'text', className: 'rename', value: title, maxLength: 120, ariaLabel: 'Name of the video', spellcheck: false, dir: 'auto'
    })
    let busy
    const close = async (save, byKey) => {
      if (busy) return
      busy = true
      const to = input.value.trim()
      const problem = save && to && to !== title && (await rename(one, to))
      if (problem) ui.note(problem)
      if (problem && byKey) {
        busy = false
        return input.focus()
      }
      place.hidden = false
      input.remove()
      if (byKey) back()
    }
    input.onkeydown = (event) => {
      event.stopPropagation()
      if (event.key === 'Enter') close(true, true)
      if (event.key === 'Escape') close(false, true)
    }
    input.onblur = () => close(true)
    place.hidden = true
    place.after(input)
    input.select()
    input.focus()
  }

  /** Moves videos to the bin. `always`: asks also when no link is lost. Answers whether they are gone. */
  async function erase(ones, always) {
    ones = ones.filter(({ erasing }) => !erasing)
    const open = ones.filter((one) => linkOf(one) && !lost(one))
    const bin = ui.info.platform === 'win32' ? 'Recycle Bin' : 'Trash'
    const [one] = ones
    if (!one) return
    const alone = ones.length === 1
    const ends = !open.length ? ''
      : alone ? ` Its link still works until ${linkOf(one).until ? when(linkOf(one).until) : 'you close it'}.`
      : ' Links that are open still work until they close.'
    if (always || open.length) {
      const title = alone ? 'Delete this video?' : `Delete ${ones.length} videos?`
      const text = `${alone ? `“${titleOf(one.name)}” goes` : 'They go'} to the ${bin}.${ends}`
      if (!(await ask({ title, text, yes: alone ? 'Delete video' : `Delete ${ones.length} videos` }))) return
    }
    for (const each of ones) {
      each.erasing = true
      const back = release(each)
      try {
        await dulo.erase(each.name)
      } catch (error) {
        each.erasing = false
        back()
        update()
        return ui.note(ui.plain(error))
      }
      changes++
      const link = linkOf(each)
      if (link && failed(link)) links = links.filter((other) => other !== link)
      items.delete(each.name)
      if (each === item) ui.show('videos')
    }
    update()
    ui.note(`Moved to the ${bin}.${ends}`, { brief: true })
    return true
  }

  async function cut(part) {
    const one = item
    try {
      const video = await dulo.cut({ name: one.name, ...part })
      changes++
      keep(video.name, video)
      if (one === item) ui.show('video', { ...video, shorter: true })
      else ui.note('The shorter video is saved.', { label: 'Show it', run: () => ui.show('video', video) })
    } catch (error) {
      ui.note(ui.plain(error))
    }
  }

  const reveal = (one) => orSay(dulo.reveal(one.name))
  function drag(event, one) {
    event.preventDefault()
    orSay(dulo.drag(one.name))
  }

  // The page of one video

  const film = openFilm(ui, {
    cut,
    drag: (event) => drag(event, item),
    startsOf: async () => dulo.keyTimes(item.name),
    known(facts) {
      Object.assign(item, facts)
      update()
    },
    broken: () => ui.note('Dulo cannot play this video. Try it in another player.', { label: inFolder, run: () => item && reveal(item) })
  })

  const title = make('span', { dir: 'auto' })
  const name = make('button', { className: 'plain name', title: 'Change the name', onclick: rewrite }, title, icon('pencil'))
  const said = make('span', { role: 'status', className: 'said' }, icon('done'), make('span'))
  const back = button({ sign: 'back', name: 'Videos', look: 'plain', onclick: () => ui.show('videos') })
  const again = button({ name: 'Record again', onclick: () => ui.show('record') })

  // Four parts about the link, of which one is to be seen.
  const google = signIn(ui)
  const choices = make('div', { className: 'segment', role: 'radiogroup', ariaLabel: 'When the link closes' })
  for (const [hours, words] of TIMES) {
    choices.append(make('label', {}, make('input', { type: 'radio', name: 'closes', value: hours, onchange: () => (item.hours = hours) }), words))
  }
  const closesAfter = make('p')
  const createWords = make('span')
  const create = make('button', { className: 'main' }, icon('link'), createWords)
  const keepTime = button({ name: 'Keep the time', look: 'plain', onclick: () => question('') })
  const where = make('p', { className: 'soft' })
  const address = make('input', { type: 'text', readOnly: true, ariaLabel: 'Link to your video', onfocus: () => address.select() })
  const copy = make('button', { className: 'main', textContent: 'Copy link', onclick: copyIt })
  const done = make('progress', { max: 1, ariaLabel: 'Upload' })
  const uploading = make('p')
  const until = make('p')
  const says = make('p', { className: 'soft', role: 'status' })
  const change = button({ name: 'Change time', onclick: () => question('choose') })
  const close = button({ name: 'Close link', look: 'plain', onclick: () => end(item) })
  const why = make('p', { className: 'error', role: 'alert', tabIndex: -1 })
  const retry = make('button', { className: 'main' })
  const parts = {
    'signed-out': make('div', {}, google),
    choose: make('div', {}, closesAfter, choices, make('div', { className: 'both' }, create, keepTime), where),
    made: make(
      'div', {},
      make('div', { className: 'field' }, address, copy), done, uploading, until, says, make('div', { className: 'both' }, change, close)
    ),
    failed: make('div', {}, why, retry)
  }
  // The second click of a double click lands on what is there after the first one: it must not publish a video.
  create.onclick = retry.onclick = (event) => event.detail > 1 || send(item)

  const facts = ['Length', 'Size', 'Recorded', 'Resolution', 'Folder'].map((words) => [make('dt', { textContent: words }), make('dd')])
  const [length, size, time, picture, folder] = facts.map(([, value]) => value)
  const hold = make('div', { className: 'hold', draggable: true }, icon('grip'), 'Drag it into another app')
  hold.title = 'Hold it with the mouse and take it into a chat, a mail or a folder'
  hold.ondragstart = (event) => drag(event, item)
  const side = make(
    'aside',
    { className: 'scroll', ariaLabel: 'About this video' },
    make('section', { ariaLabel: 'Link' }, make('h3', { textContent: 'Link' }), ...Object.values(parts)),
    make('section', { ariaLabel: 'This video' }, make('h3', { textContent: 'This video' }), make('dl', {}, facts.flat())),
    make(
      'section',
      { className: 'acts', ariaLabel: 'What you can do with it' },
      hold,
      button({ sign: 'folder', name: inFolder, look: 'plain', onclick: () => reveal(item) }),
      button({ sign: 'pencil', name: 'Rename', look: 'plain', onclick: rewrite }),
      button({ sign: 'trash', name: 'Delete video', look: 'plain', onclick: () => erase([item], true) })
    )
  )
  page.append(
    make('div', { className: 'top' }, back, make('h1', {}, name), said, again),
    film.player,
    film.cutter,
    side
  )

  function rewrite() {
    edit(item, name, () => name.focus())
  }

  function copyIt() {
    orSay(dulo.copy(address.value))
    say(copy, 'Copied')
    clearTimeout(copied)
    copied = setTimeout(say, 2000, copy, 'Copy link')
  }

  function question(asking) {
    item.asking = asking
    update()
    if (!asking) change.focus()
  }

  function drawVideo() {
    const link = linkOf(item)
    const state = stateOf(item)
    const { saved, shorter, over, sending, working } = item
    say(title, titleOf(item.name))
    said.hidden = !saved && !shorter
    say(said.lastChild, shorter ? 'Saved as a new video, the long one stays' : 'Saved')
    again.hidden = !saved
    for (const [one, part] of Object.entries(parts)) part.hidden = one !== state

    if (state === 'choose') {
      say(closesAfter, link ? 'Counted from now, it closes after' : over ? 'The link has closed. A new one closes after' : 'A link that closes after')
      for (const label of choices.children) {
        const { value } = label.firstChild
        label.hidden = value === '0' && !ui.info.canNever
        label.firstChild.checked = Number(value) === hoursOf(item)
        label.firstChild.disabled = Boolean(working)
      }
      say(createWords, link ? (working ? 'Changing…' : 'Change time') : working ? 'Creating link…' : 'Create link')
      create.firstChild.toggleAttribute('hidden', Boolean(link))
      keepTime.hidden = !link || Boolean(working)
      const early = sending === 'there' ? 'already in' : 'on its way to'
      say(
        where,
        link && inBucket() ? 'This makes a new link. The old one stops working.'
        : link ? 'Then send it again, so your friend sees the new time.'
        : sending ? `The video is ${early} your Google Drive. Only you can see it until you create a link.`
        : inBucket() ? `The video goes to your bucket ${ui.info.who}. Anyone with the link can watch it.`
        : 'The video goes to your Google Drive. Anyone with the link can watch it, and Google may show them your name.'
      )
    }
    if (state === 'made') {
      const going = running(link)
      if (address.value !== link.link) address.value = link.link
      done.hidden = uploading.hidden = !going
      done.value = upload(link).done ?? 1
      say(uploading, `Uploading ${percent(link)}. Anyone can watch it when the upload is done. Keep Dulo open until then.`)
      say(until, link.until ? `Closes ${when(link.until)}` : 'Stays open until you close it')
      say(says, item.says ?? '')
      says.hidden = !item.says
      change.hidden = inBucket() && going // the file cannot move before it is there
      change.disabled = close.disabled = working === 'end'
      say(close, working === 'end' ? 'Closing…' : 'Close link')
    }
    if (state === 'failed') {
      say(retry, working ? 'Trying again…' : 'Try again')
      if (!working) {
        say(why, item.why || `${upload(link).message} The link does not work yet.`)
        item.seen = true
      }
    }

    say(length, item.seconds ? clock(item.seconds * 1000) : '')
    say(size, item.size ? weight(item.size) : '')
    say(time, stamp(item))
    say(picture, item.width ? `${item.width} × ${item.height}` : '')
    say(folder, ui.settings.folder)
    folder.title = ui.settings.folder
  }

  function afterwards() {
    const state = stateOf(item)
    if (state === 'choose') return choices.querySelector(':checked')
    if (state === 'made') return copy
    if (state === 'failed') return why
    return google.querySelector('.google')
  }

  /** Draws again. When what had the focus is gone after that, the next sensible thing gets it, never what publishes a video. */
  function update() {
    if (ui.view === 'videos') shelf.draw()
    if (ui.view !== 'video' || !item) return
    const had = document.activeElement
    const mine = side.contains(had)
    drawVideo()
    if (mine && !ui.seen(had)) [afterwards(), name].find((one) => one && ui.seen(one))?.focus()
  }

  /** Draws again every minute: "tomorrow" becomes "today", and a link that is over goes away. */
  function tick() {
    clearTimeout(timer)
    const now = Date.now()
    const had = item && linkOf(item)
    links = links.filter((link) => !link.until || link.until > now)
    if (had && !linkOf(item)) Object.assign(item, { over: true, asking: '', says: '' })
    update()
    if (!['videos', 'video'].includes(ui.view)) return
    timer = setTimeout(tick, Math.min(MINUTE - (now % MINUTE), ...links.map((link) => (link.until ?? Infinity) - now)) + 20)
  }

  function open({ saved = false, shorter = false, ...about }) {
    item = keep(about.name, about)
    Object.assign(item, { saved, shorter })
    shelf.stand(item) // the Tab key finds it there later
    film.open(item.url)
  }

  function leave() {
    const one = item
    item = undefined
    film.close()
    // A video that is left without a link does not stay in the Drive.
    if (one.sending && !one.working && !linkOf(one)) orSay(dulo.drop())
    Object.assign(one, { sending: '', asking: '', says: '', over: false, saved: false, shorter: false, why: one.seen ? '' : one.why })
  }

  page.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented || !item?.asking || item.working) return
    event.preventDefault()
    question('')
  })
  addEventListener('focus', () => ui.view === 'videos' && loadVideos()) // one may have been deleted in the folder

  const shelf = openShelf(ui, {
    videos, orphans, linkOf, lost, stateWords, titleOf, aboutOf, times, send, end, erase, edit, release, reveal, drag, linkOrCopy, orSay,
    load: loadVideos,
    lengthOf: ({ seconds }) => clock(seconds * 1000),
    searchOf: (one) => `${titleOf(one.name)} ${one.url ? `${stamp(one)} ${whole.format(timeOf(one))}` : ''}`.toLowerCase(),
    get listed() {
      return listed
    },
    get unread() {
      return unread
    },
    get unlisted() {
      return owed ? OWED : unlisted
    }
  })
  openAccount(ui)

  return {
    linkFor,
    show(view, detail) {
      if (item) leave()
      if (view !== 'videos') shelf.leave()
      if (view === 'video') {
        if (!detail?.url) return ui.show('videos')
        open(detail)
      }
      follow()
      tick()
      if (view === 'videos') {
        loadVideos()
        loadLinks()
      }
      const { drive, who } = ui.info
      if (['videos', 'video', 'settings'].includes(view) && drive === 'signed-in' && !who) ui.refresh() // Google says it a little later
      if (item?.saved && ui.settings.autoLink && ui.info.drive === 'signed-in' && !linkOf(item)) send(item)
    },
    changed() {
      if (ui.form !== 'studio') film.pause() // or its sound ends up in the recording
      follow()
      update()
    }
  }
}
