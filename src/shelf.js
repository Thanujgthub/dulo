// The page Videos: pictures of all videos, and below them the links whose video is not on this computer any more.
import { cover, letGo, peek, pictureAt } from './film.js'
import { button, icon, make, menuAt, say } from './kit.js'
import { weight } from './words.js'

const KEPT = 150 // pictures that stay in memory
const WORKERS = 3 // videos that are opened at the same time to take a picture
const HOVER = 500 // before a video plays, in milliseconds
const [WIDTH, HEIGHT] = [512, 288] // of a small picture
const still = matchMedia('(prefers-reduced-motion: reduce)')
const count = (number, word) => `${number} ${word}${number === 1 ? '' : 's'}`

/** it: what share.js knows and can do. */
export function openShelf(ui, it) {
  const { dulo } = window
  const page = document.querySelector('[data-in="videos"]')
  const mac = ui.info.platform === 'darwin'
  const withKey = ({ ctrlKey, metaKey }) => (mac ? metaKey : ctrlKey)

  let shown = [] // the videos in the grid, in this order
  let current // the one that the Tab key goes to
  let last // the one that was chosen last, for Shift
  const chosen = new Set()

  // The top

  const sum = make('small')
  const folder = button({ sign: 'folder', name: mac ? 'Show in Finder' : 'Open folder', look: 'plain', onclick: () => it.orSay(dulo.openFolder()) })
  const search = make('input', { type: 'search', placeholder: 'Search videos', ariaLabel: 'Search videos by name or day', spellcheck: false })
  search.oninput = () => draw()
  const empty = button({ sign: 'x', tip: 'Clear the search', look: 'small', onclick: showAll })
  const find = make('label', { className: 'search' }, icon('search'), search, empty)
  const usual = make('div', { className: 'usual' }, sum, folder, find)
  const many = make('b', { role: 'status' })
  const choice = make(
    'div',
    { className: 'choice' },
    many,
    button({ name: 'Delete', sign: 'trash', look: 'bad', onclick: () => remove([...chosen]) }),
    button({ name: 'Cancel', look: 'plain', onclick: () => choose() })
  )
  search.onkeydown = ({ key }) => {
    if (key === 'Escape' && search.value) search.value = ''
    else if (key !== 'ArrowDown') return
    draw()
    if (key === 'ArrowDown') focus(shown[0])
  }

  // When there is nothing to show

  const words = make('p')
  const act = make('button')
  const other = button({ name: 'Choose another folder', look: 'plain', onclick: otherFolder })
  const nothing = make('div', { className: 'nothing' }, words, make('div', { className: 'both' }, act, other))
  const wait = make('div', { className: 'grid wait', ariaHidden: 'true' }, Array.from({ length: 8 }, () => make('i')))
  const unlisted = make('p', { className: 'error', role: 'alert' })

  async function otherFolder() {
    try {
      ui.settings.folder = await dulo.pickFolder()
      await ui.refresh()
    } catch (error) {
      ui.note(ui.plain(error))
    }
    it.load()
  }

  function showAll() {
    search.value = ''
    draw()
    search.focus()
  }

  function obstacle() {
    if (it.unread) return { text: it.unread, name: 'Try again', run: it.load, folder: true }
    const asked = search.value.trim()
    if (asked && it.videos().length) return { text: `No video with “${asked}” in its name or day.`, name: 'Show all videos', run: showAll }
    return { text: 'No videos yet. Your recordings appear here.', name: 'Record', run: () => ui.show('record'), main: true }
  }

  const list = make('ul', { className: 'grid', ariaLabel: 'Videos' })
  const rest = make('ul', { className: 'rest' })
  const without = make(
    'section',
    { className: 'without' },
    make('h2', { textContent: 'Links without their video' }),
    make('p', { textContent: 'These videos are not on this computer any more. Whoever has the link can still watch.' }),
    rest
  )
  const space = make('div', { className: 'space scroll' }, unlisted, wait, nothing, list, without)
  page.append(make('div', { className: 'top' }, make('h1', { textContent: 'Videos' }), usual, choice), space)

  // One video

  function cardOf(one) {
    if (one.card) return one.card
    const canvas = make('canvas')
    const length = make('span', { className: 'length' })
    const frame = make('button', { className: 'frame', draggable: true }, canvas, length, make('span', { className: 'mark' }, icon('check')))
    const copy = make('button', { className: 'icon small' }, icon('link'), icon('copy'))
    const more = button({ sign: 'more', tip: 'More', look: 'small' })
    const picture = make('div', { className: 'picture' }, frame, make('div', { className: 'quick' }, copy, more))
    const name = make('b', { dir: 'auto' })
    const about = make('small')
    const link = make('small', { className: 'link' })
    const element = make('li', {}, picture, name, about, link)

    frame.onclick = (event) => {
      if (event.shiftKey) chooseTo(one)
      else if (withKey(event) || chosen.size) toggle(one)
      else ui.show('video', one)
    }
    frame.ondragstart = (event) => it.drag(event, one)
    frame.onfocus = () => stand(one)
    frame.onpointerdown = ({ shiftKey }) => shiftKey && (last ??= current) // before this one gets the focus
    // The second click of a double click lands on what is there after the first one: it must not publish a video.
    copy.onclick = (event) => event.detail > 1 || it.linkOrCopy(one)
    // Hundreds of menus would be there for nothing, so a card gets its own when somebody comes near.
    const ready = () => {
      if (!more.popoverTargetElement) menuAt(more, () => menuOf(one))
    }
    element.addEventListener('pointerenter', ready)
    element.addEventListener('focusin', ready)
    picture.onpointerenter = () => watch(one)
    picture.onpointerleave = unwatch
    element.oncontextmenu = (event) => {
      if (event.target.closest('.menu, input')) return
      event.preventDefault()
      const box = frame.getBoundingClientRect()
      menuFor(one, event.button === 2 ? event : { clientX: box.left + 16, clientY: box.top + 16 })
    }
    near.observe(frame)
    owners.set(frame, one)
    return (one.card = { element, frame, canvas, length, copy, more, picture, name, about, link })
  }

  function drawCard(one) {
    const { frame, length, copy, more, name, about, link } = cardOf(one)
    const title = it.titleOf(one.name)
    const has = hasLink(one)
    const state = it.stateWords(one)
    say(name, title)
    name.title = title
    say(about, it.aboutOf(one))
    say(length, one.seconds ? it.lengthOf(one) : '')
    say(link, state)
    link.classList.toggle('error', it.lost(one))
    copy.classList.toggle('has', has)
    copy.title = copy.ariaLabel = has ? 'Copy link' : 'Create link'
    copy.disabled = Boolean(one.working)
    frame.ariaLabel = [title, length.textContent, about.textContent, state].filter(Boolean).join(', ')
    frame.ariaPressed = chosen.size ? chosen.has(one) : null
    for (const part of [frame, copy, more]) part.tabIndex = one === current ? 0 : -1
    if (one === current) frame.dataset.first = ''
    else delete frame.dataset.first
  }

  const hasLink = (one) => Boolean(it.linkOf(one)) && !it.lost(one)
  const menuOf = (one) => [
    { name: 'Open', sign: 'play', keys: 'Enter', run: () => ui.show('video', one) },
    { name: 'Rename', sign: 'pencil', keys: 'F2', run: () => rename(one) },
    { name: mac ? 'Show in Finder' : 'Show in folder', sign: 'folder', run: () => it.reveal(one) },
    false,
    { name: hasLink(one) ? 'Copy link' : 'Create link', sign: hasLink(one) ? 'copy' : 'link', run: () => it.linkOrCopy(one) },
    ...(it.linkOf(one) ? [{ name: 'Close link', sign: 'lock', bad: true, run: () => it.end(one) }] : []),
    false,
    { name: 'Delete video', sign: 'trash', keys: mac ? '⌫' : 'Del', bad: true, run: () => remove([one]) }
  ]

  // The menu of the right mouse button opens where the pointer is: a button without a size goes there first.
  let asked
  const spot = make('button', { className: 'spot', tabIndex: -1, ariaHidden: 'true' })
  page.append(spot)
  const free = menuAt(spot, () => menuOf(asked), 'left')
  function menuFor(one, { clientX, clientY }) {
    asked = one
    spot.style.left = `${clientX}px`
    spot.style.top = `${clientY}px`
    stand(one)
    one.card.frame.focus({ preventScroll: true }) // the focus comes back to it
    free.showPopover()
  }

  function rename(one) {
    it.release(one)
    it.edit(one, one.card.name, () => one.card.frame.focus())
  }

  async function remove(ones) {
    const at = shown.indexOf(ones[0])
    if (!(await it.erase(ones, true))) return
    choose()
    focus(shown[Math.min(at, shown.length - 1)])
  }

  // Choosing several

  function choose(ones = []) {
    const had = choice.contains(document.activeElement)
    chosen.clear()
    for (const one of ones) chosen.add(one)
    if (!chosen.size) last = undefined
    draw()
    if (had && !chosen.size) focus(current)
  }

  function toggle(one) {
    last = one
    choose(chosen.has(one) ? [...chosen].filter((other) => other !== one) : [...chosen, one])
  }

  function chooseTo(one) {
    const [from, to] = [shown.indexOf(last ?? one), shown.indexOf(one)].sort((a, b) => a - b)
    choose(shown.slice(Math.max(0, from), to + 1))
  }

  // Keys

  function stand(one) {
    if (current === one) return
    const old = current
    current = one
    for (const each of [old, one]) if (each && shown.includes(each)) drawCard(each)
  }

  function focus(one) {
    if (!one) return search.focus()
    stand(one)
    one.card.frame.focus()
  }

  list.onkeydown = (event) => {
    if (event.defaultPrevented || event.target.closest('.menu, input')) return
    const { key } = event
    const at = shown.indexOf(current)
    const across = getComputedStyle(list).gridTemplateColumns.split(' ').length
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, ArrowDown: at + across, ArrowUp: at - across, Home: 0, End: shown.length - 1 }[key]
    if (to !== undefined) {
      if (event.shiftKey) last ??= current
      if (shown[to]) focus(shown[to])
      if (event.shiftKey && shown[to]) chooseTo(shown[to])
    } else if (key === 'F2') rename(current)
    else if (key === 'Delete' || (mac && key === 'Backspace')) remove(chosen.size ? [...chosen] : [current])
    else if (key === 'Escape' && chosen.size) choose()
    else if (key === ' ' && withKey(event)) toggle(current)
    else if (key === 'a' && withKey(event)) choose(shown)
    else return
    event.preventDefault()
  }

  // The pictures. The canvas itself is what is kept: the page may not show pictures from anywhere else (Content-Security-Policy).

  const owners = new WeakMap() // the frame of a card -> its video
  const queue = new Set()
  const drawn = new Set() // from the oldest to the newest
  const open = new Map() // the videos that a picture is taken of now
  const near = new IntersectionObserver(
    (seen) => {
      for (const { target, isIntersecting } of seen) {
        const one = owners.get(target)
        one.near = isIntersecting
        if (isIntersecting && !drawn.has(one)) queue.add(one)
        if (!isIntersecting) queue.delete(one)
      }
      work()
    },
    { root: space, rootMargin: '300px' }
  )

  async function work() {
    const [one] = queue
    if (!one || open.size >= WORKERS) return
    queue.delete(one)
    const video = make('video')
    open.set(one, video)
    work()
    try {
      await peek(video, one.url)
      one.seconds = Number.isFinite(video.duration) ? video.duration : 0
      await pictureAt(video, Math.min(1, one.seconds / 4)) // the first one is often empty
      one.whole = paint(one.card.canvas, video)
      keep(one)
    } catch (error) {
      console.warn('No picture of a video:', error.message)
    }
    letGo(video)
    if (open.get(one) === video) open.delete(one)
    if (shown.includes(one)) drawCard(one)
    work()
  }

  function paint(canvas, video) {
    Object.assign(canvas, { width: WIDTH, height: HEIGHT })
    const pen = canvas.getContext('2d', { willReadFrequently: true }) // without the graphics card, which has not enough room for hundreds
    const shape = video.videoWidth / video.videoHeight
    // Nearly the same shape fills the picture, an upright video stands in the middle.
    const narrow = shape < 1.5 || shape > 2.1
    const width = narrow ? Math.min(WIDTH, HEIGHT * shape) : WIDTH
    const height = narrow ? Math.min(HEIGHT, WIDTH / shape) : HEIGHT
    cover(pen, video, (WIDTH - width) / 2, (HEIGHT - height) / 2, width, height)
    canvas.classList.add('there')
    return !narrow
  }

  function keep(one) {
    drawn.add(one)
    for (const old of drawn) {
      if (drawn.size <= KEPT) break
      if (old.near) continue
      old.card.canvas.width = 0
      old.card.canvas.classList.remove('there')
      drawn.delete(old)
    }
  }

  // The one below the pointer plays, without sound.
  const player = make('video', { muted: true, loop: true, tabIndex: -1, ariaHidden: 'true' })
  let watched
  let coming
  player.onplaying = () => player.classList.add('there')
  function watch(one) {
    if (still.matches) return
    clearTimeout(coming)
    coming = setTimeout(() => {
      watched = one
      player.classList.remove('there')
      player.classList.toggle('whole', Boolean(one.whole))
      one.card.frame.firstChild.after(player)
      player.src = one.url
      player.play().catch(() => {})
    }, HOVER)
  }
  function unwatch() {
    clearTimeout(coming)
    watched = undefined
    letGo(player)
    player.remove()
  }

  // A link without its video

  function rowOf(one) {
    if (one.row) return one.row
    const name = make('b', { dir: 'auto' })
    const state = make('small')
    const copy = button({ name: 'Copy link', onclick: () => it.linkOrCopy(one) })
    const more = button({ sign: 'more', tip: 'More' })
    one.row = make('li', {}, make('div', {}, name, state), copy, more)
    menuAt(more, () => [
      ...it.times().map(([hours, , words]) => ({ name: words, run: () => it.send(one, hours) })),
      false,
      { name: 'Close link', sign: 'lock', bad: true, run: () => it.end(one) }
    ])
    return one.row
  }

  function drawRow(one) {
    const [about, copy, more] = rowOf(one).children
    say(about.firstChild, it.titleOf(one.name))
    say(about.lastChild, it.stateWords(one))
    about.lastChild.classList.toggle('error', it.lost(one))
    copy.disabled = more.disabled = Boolean(one.working)
  }

  // All of it

  /** Puts elements into a list, only if they are others than before, because the focus and a playing video would be lost. */
  function put(place, elements) {
    if (elements.length === place.children.length && elements.every((element, i) => element === place.children[i])) return
    const had = document.activeElement
    const mine = place.contains(had)
    place.replaceChildren(...elements)
    if (mine && had.isConnected) had.focus()
  }

  function draw() {
    const all = it.videos()
    const asks = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean)
    const fits = (one) => asks.every((ask) => it.searchOf(one).includes(ask))
    shown = asks.length ? all.filter(fits) : all
    for (const one of chosen) if (!shown.includes(one)) chosen.delete(one)
    if (!shown.includes(current)) current = shown[0]
    put(list, shown.map((one) => cardOf(one).element))
    shown.forEach(drawCard)
    const lonely = it.orphans().filter(fits)
    put(rest, lonely.map(rowOf))
    lonely.forEach(drawRow)

    wait.hidden = it.listed
    list.hidden = !shown.length
    without.hidden = !lonely.length
    nothing.hidden = !it.listed || Boolean(shown.length) || (Boolean(lonely.length) && !it.unread)
    if (!nothing.hidden) {
      const { text, name, run, folder: files, main } = obstacle()
      say(words, text)
      say(act, name)
      act.onclick = run
      act.classList.toggle('main', Boolean(main))
      main ? (act.dataset.first = '') : delete act.dataset.first
      other.hidden = !files
    }
    say(unlisted, it.unlisted)
    unlisted.hidden = !it.unlisted
    usual.hidden = Boolean(chosen.size)
    choice.hidden = !chosen.size
    say(many, `${chosen.size} chosen`)
    const total = count(all.length, 'video')
    const room = weight(all.reduce((bytes, { size }) => bytes + size, 0))
    say(sum, !it.listed || !all.length ? '' : asks.length ? `${shown.length} of ${total}` : `${total}, ${room}`)
    find.hidden = !all.length && !lonely.length && !asks.length
    empty.hidden = !search.value
  }

  return {
    draw,
    /** Nobody looks at the page any more. */
    leave() {
      unwatch()
      queue.clear()
      chosen.clear()
    },
    /** Lets go of the file of a video, so that it can be deleted or get another name. */
    release(one) {
      if (watched === one) unwatch()
      clearTimeout(coming)
      queue.delete(one)
      if (open.has(one)) letGo(open.get(one))
    },
    stand
  }
}
