// Not a secret: Google accepts this key only from our own page.
const KEY = ''
const API = 'https://www.googleapis.com/drive/v3/files/'
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const SPEEDS = [1, 1.25, 1.5, 2]

const words = {
  loading: ['', 'Loading…'],
  ready: ['', 'The video is ready.'],
  playing: ['', 'The video is ready.'],
  google: ['', 'The video is ready.'],
  waiting: ['The video is not here yet', 'It is probably still being uploaded, or it was deleted. Keep this page open and it will appear by itself. If it takes too long, ask the person who sent the link.'],
  gone: ['This video is gone', 'It was probably deleted. Ask the person who sent it for a new link.'],
  over: ['This link has ended', 'The person who sent this link gave it a limited time, and that time is up. Ask them for a new link.'],
  offline: ['No connection', 'The video needs the internet. This page tries again by itself as soon as you are back online.'],
  broken: ['There is no video at this address', 'Dulo is a free app that records your screen and your face, so you can explain something to a friend.']
}

const $ = (id) => document.getElementById(id)
const video = $('video')
// #id.end.made, both times in seconds in base 36. An end of 0: the link never ends.
// #s3.address.end.made: the video is in a bucket, at this address in base64url.
// Both can have &t=12 after them, to start at that second.
const [, base, s3, id, ending, making, start] =
  location.hash.match(/^(#(s3\.(?=[\w-]{12}))?([\w-]{10,})\.(0|[\da-z]{6,7})\.([\da-z]{6,7}))(?:&t=(\d{1,6}))?$/i) ?? []
const direct = s3 && decode(id)
if (direct) $('download').textContent = `Download from ${new URL(direct).host}` // anybody can write such a link, with any address in it
const linked = parseInt(ending, 36) * 1000 || Infinity
const made = parseInt(making, 36) * 1000
let until = linked

let turn = 0 // answers that arrive for an earlier turn no longer count
let timer
let pause = 4000
let seen = Number(start ?? 0) // where to start, or where the video stopped working, in seconds

const state = () => document.body.dataset.state

// Nothing when the address is not one to open. Plain http is only for tests on one computer.
function decode(text) {
  try {
    const url = new URL(atob(text.replaceAll('-', '+').replaceAll('_', '/')))
    const local = url.protocol === 'http:' && [url, location].every(({ hostname }) => ['127.0.0.1', 'localhost'].includes(hostname))
    if (url.username || url.password || !(local || url.protocol === 'https:')) return
    url.hash = ''
    return url.href
  } catch {}
}

function show(name) {
  if (name === state()) return // screen readers would say it again
  document.body.dataset.state = name
  for (const part of document.querySelectorAll('[data-in]')) part.hidden = !part.dataset.in.split(' ').includes(name)
  const [title, text] = words[name]
  $('title').textContent = title
  if ($('text').textContent !== text) $('text').textContent = text
  document.title = `${title || 'A video for you'} · Dulo`
}

// Dates are in the visitor's language, the words around them are not, so screen readers need to know.
function write(time, date, options) {
  const format = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', ...options })
  time.lang = format.resolvedOptions().locale
  time.textContent = format.format(date)
}

// The time of day only when the end is near, and what is left when it is very near.
function deadline() {
  $('until').classList.toggle('never', until === Infinity)
  if (until === Infinity) return
  const time = document.querySelector('#until time')
  const left = until - Date.now()
  const soon = left > 0 && left <= 5 * MINUTE
  $('until').firstChild.data = soon ? 'Closes in ' : 'Works until '
  if (soon) {
    time.lang = 'en'
    time.textContent = left > MINUTE ? `${Math.round(left / MINUTE)} min` : `${Math.ceil(left / 1000)} s`
    return
  }
  const days = Math.round((new Date(until).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / DAY)
  if (days > 1) return write(time, until)
  const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
  time.lang = clock.resolvedOptions().locale
  const day = new Intl.RelativeTimeFormat(time.lang, { numeric: 'auto' }).format(days, 'day') // "today", "tomorrow"
  time.textContent = `${day}, ${clock.format(until)}`
}

// Google knows best: the time may have been changed since, or somebody edited the link.
function believe({ properties }) {
  const told = properties?.until
  until = told === 'never' ? Infinity : /^\d{1,15}$/.test(told) ? Number(told) : linked
  deadline()
}

function fit(width, height) {
  if (width > 0 && height > 0) $('picture').style.setProperty('--ratio', width / height)
}

function describe({ name, createdTime, videoMediaMetadata }) {
  fit(videoMediaMetadata?.width, videoMediaMetadata?.height)
  // The name has the day where it was recorded; createdTime is when the upload was done.
  const [, year, month, day] = /(\d{4})-(\d\d)-(\d\d) /.exec(name) ?? []
  const date = year ? new Date(year, month - 1, day) : new Date(createdTime)
  if (isNaN(date)) return
  const time = document.createElement('time')
  write(time, date, { weekday: 'long' })
  $('recorded').replaceChildren('Recorded on ', time)
}

// What Google knows about the video, or why it does not say: 'missing', 'refused' or 'offline'.
async function ask() {
  try {
    const answer = await fetch(`${API}${id}?fields=name,mimeType,createdTime,videoMediaMetadata,properties&key=${KEY}`, { signal: AbortSignal.timeout(10_000) })
    if (answer.ok) return await answer.json()
    return answer.status === 404 ? 'missing' : 'refused'
  } catch {
    return 'offline'
  }
}

// Whether the browser can play the file. Some phones only find out after a tap on play.
const load = () =>
  new Promise((done) => {
    const mine = turn
    video.onloadedmetadata = () => {
      if (mine !== turn) return
      fit(video.videoWidth, video.videoHeight)
      hurry()
      ready()
      video.onerror = failed
      done(true)
    }
    video.onerror = () => mine === turn && done(false)
    // Without a start time, iPhones show no first picture.
    video.src = `${direct ?? `${API}${id}?alt=media&key=${KEY}`}#t=${Math.max(seen, 0.001)}`
  })

function clear() {
  if (document.fullscreenElement) document.exitFullscreen()
  video.onerror = video.onloadedmetadata = null
  video.removeAttribute('src')
  video.load()
  document.querySelector('iframe')?.remove()
}

// From here on it is certain that the file is a video, so it can be downloaded too.
function ready() {
  $('download').href = direct ?? `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`
  if (state() === 'playing') return
  pause = 4000
  video.controls = false
  show('ready')
}

function google() {
  clear()
  const frame = document.createElement('iframe')
  frame.src = `https://drive.google.com/file/d/${id}/preview`
  frame.title = 'A video for you'
  frame.allow = 'fullscreen'
  $('picture').append(frame)
  show('google')
}

function over() {
  turn++
  clearTimeout(timer)
  clear()
  show('over')
}

function again(name) {
  clear()
  show(name)
  // A new link is often only a little ahead of its video.
  const young = name === 'waiting' && Date.now() - made < 10 * MINUTE
  timer = setTimeout(look, young ? Math.min(pause, 10_000) : pause)
  pause = Math.min(pause * 1.4, 60_000)
}

// The link can be sent before the video is all there.
const fresh = () => Date.now() - made < 12 * HOUR

function missing() {
  if (fresh()) return again('waiting')
  clear()
  show('gone')
}

async function look(stuck) {
  const mine = ++turn
  clearTimeout(timer)
  // Past its end, Google is asked first: the time may have been extended.
  const late = Date.now() >= until
  if (direct) {
    if (late) return over()
    if ((!stuck && (await load())) || mine !== turn) return
    if (Date.now() >= until) return over()
    return navigator.onLine ? missing() : again('offline')
  }
  if (!KEY) return late ? over() : navigator.onLine ? google() : again('offline')
  if (stuck || late) clear()
  // A video that was not there a moment ago is not asked for before Google knows it.
  let plays = !stuck && !late && state() !== 'waiting' && load()
  const file = await ask()
  if (mine !== turn) return
  if (file.name) believe(file)
  if (Date.now() >= until) return over()
  if (file === 'missing') return missing()
  if (file.name) {
    // Anybody can put the ID of a file into a link, but not everything in Google Drive is meant to look like ours.
    if (!file.mimeType?.startsWith('video/')) {
      clear()
      return show('broken')
    }
    describe(file)
    if (!stuck) {
      plays ||= load()
      ready()
    }
  }
  // Some phones load nothing before a tap, and say nothing either.
  if (file === 'refused') plays = Promise.race([plays, new Promise((done) => setTimeout(done, 10_000))])
  if (await plays) return
  if (mine !== turn) return
  if (file === 'offline') again('offline')
  else google()
}

// The video worked before. Carry on from there, unless it stops at the same place again.
function failed() {
  const stuck = Math.abs(video.currentTime - seen) < 1
  seen = video.currentTime
  show('loading')
  look(stuck)
}

let asking = false

// The time is up while the page is open. Unless Google says that it was extended meanwhile.
async function tick() {
  if (asking || state() === 'loading' || state() === 'over') return
  if (Date.now() < until) {
    if (until - Date.now() <= 5 * MINUTE) deadline()
    return
  }
  asking = true
  try {
    const file = KEY && !direct ? await ask() : ''
    if (file.name) believe(file)
    if (Date.now() >= until) over()
  } finally {
    asking = false
  }
}

let speed = 1
try {
  speed = SPEEDS.find((one) => one === Number(localStorage.getItem('dulo-speed'))) ?? 1
} catch {} // storage can be switched off

function hurry() {
  video.defaultPlaybackRate = video.playbackRate = speed
  $('speed').textContent = `${speed}×`
  $('speed').ariaLabel = `Playback speed ${speed}×`
}

let copied

function stamp() {
  if (copied) return
  const [hours, minutes, seconds] = [3600, 60, 1].map((unit, i) => Math.floor(video.currentTime / unit) % (i ? 60 : Infinity))
  const two = (number) => String(number).padStart(2, 0)
  $('stamp').textContent = `Copy at ${hours ? `${hours}:${two(minutes)}` : minutes}:${two(seconds)}`
}

$('play').onclick = () => {
  show('playing')
  video.controls = true
  hurry()
  stamp()
  video.focus()
  video.play().catch(() => {}) // onerror deals with it
}
$('speed').onclick = () => {
  speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]
  hurry()
  try {
    localStorage.setItem('dulo-speed', speed)
  } catch {}
}
video.ontimeupdate = stamp
$('stamp').onclick = async () => {
  try {
    await navigator.clipboard.writeText(`${location.origin}${location.pathname}${base}&t=${Math.floor(video.currentTime)}`)
  } catch {
    return
  }
  clearTimeout(copied)
  $('stamp').textContent = 'Copied'
  copied = setTimeout(() => {
    copied = 0
    stamp()
  }, 1500)
}
window.onkeydown = (event) => {
  const playing = state() === 'playing'
  const focus = document.activeElement
  if (!playing && state() !== 'ready') return
  if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return
  // A focused button or video has its own use for the space bar, and the video for the arrows.
  const key = event.key === ' ' && focus === document.body ? 'k' : event.key.toLowerCase()
  const jump = { j: -10, l: 10, arrowleft: -5, arrowright: 5 }[key]
  if (jump) {
    if (!playing || (key.startsWith('arrow') && focus === video)) return
    video.currentTime = Math.min(video.duration || Infinity, Math.max(0, video.currentTime + jump))
  } else if (!['k', 'm', 'f'].includes(key)) return
  else if (event.repeat) {
    // held down: once is enough
  } else if (key === 'm') video.muted = !video.muted
  else if (key === 'f') (document.fullscreenElement ? document.exitFullscreen() : video.requestFullscreen?.())?.catch(() => {})
  else if (!playing) $('play').click()
  else if (video.paused) video.play().catch(() => {})
  else video.pause()
  event.preventDefault()
}
$('retry').onclick = () => {
  show('loading')
  timer = setTimeout(look, 500) // so that it is visible that something happens
}
window.ononline = () => state() === 'offline' && look()
window.onhashchange = () => location.reload()

if (!id || (s3 && !direct)) show('broken')
else {
  if (direct) {
    document.body.dataset.s3 = '1'
    describe({ name: new URL(direct).pathname.replaceAll('%20', ' ') })
  } else $('abuse').href = `https://drive.google.com/abuse?id=${encodeURIComponent(id)}`
  hurry()
  deadline()
  setInterval(tick, 1000)
  look()
}
