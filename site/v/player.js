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
const picture = $('picture')
const controls = $('controls')
const seek = $('seek')
const timeline = $('timeline')
const volumeInput = $('volume')
const replyDialog = $('reply')
const keysDialog = $('keys')

// #id.end.made, both times in seconds in base 36. An end of 0: the link never ends.
// #s3.address.end.made: the video is in a bucket, at this address in base64url.
// Both can have &t=12 after them, to start at that second.
const [, base, s3, id, ending, making, start] =
  location.hash.match(/^(#(s3\.(?=[\w-]{12}))?([\w-]{10,})\.(0|[\da-z]{6,7})\.([\da-z]{6,7}))(?:&t=(\d{1,6}))?$/i) ?? []
const safeId = id ? encodeURIComponent(id) : ''
const direct = s3 && decode(id)
if (direct) {
  $('download').textContent = `Download from ${new URL(direct).host}`
  $('download').rel = 'noopener noreferrer'
}
const linked = parseInt(ending, 36) * 1000 || Infinity
const made = parseInt(making, 36) * 1000
let until = linked

let turn = 0
let timer
let pause = 4000
let seen = Number(start ?? 0)
let asking = false
let idleTimer
let hoverControls = false
let draggingSeek = false
let previewSeek = false
let copiedTimer = 0
let lastVolume = 1
let dialogOpener

const state = () => document.body.dataset.state
const clamp = (value, max) => Math.min(max, Math.max(0, value))
const length = () => (Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0)
const two = (n) => String(n).padStart(2, '0')
const clockText = (time) => {
  const safe = Number.isFinite(time) && time > 0 ? time : 0
  const [h, m, s] = [3600, 60, 1].map((unit, i) => Math.floor(safe / unit) % (i ? 60 : Infinity))
  return `${h ? `${h}:${two(m)}` : m}:${two(s)}`
}
const spokenTime = (time) => {
  const safe = Math.floor(Number.isFinite(time) && time > 0 ? time : 0)
  const h = Math.floor(safe / 3600)
  const m = Math.floor((safe % 3600) / 60)
  const s = safe % 60
  return [h && `${h} ${h === 1 ? 'hour' : 'hours'}`, m && `${m} ${m === 1 ? 'minute' : 'minutes'}`, `${s} ${s === 1 ? 'second' : 'seconds'}`].filter(Boolean).join(' ')
}

function announce(text) {
  const el = $('announce')
  el.textContent = ''
  requestAnimationFrame(() => { el.textContent = text })
}

// Nothing when the address is not one to open. Plain http is only for loopback tests.
function decode(text) {
  try {
    const url = new URL(atob(text.replaceAll('-', '+').replaceAll('_', '/')))
    const local = url.protocol === 'http:' && url.hostname === '127.0.0.1' && location.hostname === '127.0.0.1'
    if (url.username || url.password || !(local || url.protocol === 'https:')) return
    url.hash = ''
    return url.href
  } catch {}
}

function show(name) {
  if (name === state()) return
  document.body.dataset.state = name
  for (const part of document.querySelectorAll('[data-in]')) part.hidden = !part.dataset.in.split(' ').includes(name)
  const [title, text] = words[name]
  $('title').textContent = title
  if ($('text').textContent !== text) $('text').textContent = text
  document.title = `${title || 'A video for you'} · Dulo`
  wakeControls()
}

function write(time, date, options) {
  const format = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', ...options })
  time.lang = format.resolvedOptions().locale
  time.textContent = format.format(date)
}

function deadline() {
  $('until').classList.toggle('never', until === Infinity)
  if (until === Infinity) return
  const time = document.querySelector('#until time')
  const left = until - Date.now()
  const soon = left > 0 && left <= 5 * MINUTE
  $('until').classList.toggle('soon', soon)
  $('until-label').textContent = soon ? 'Closes in ' : 'Works until '
  if (soon) {
    time.lang = 'en'
    time.textContent = left > MINUTE ? `${Math.round(left / MINUTE)} min` : `${Math.ceil(left / 1000)} s`
    return
  }
  const days = Math.round((new Date(until).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / DAY)
  if (days > 1) return write(time, until)
  const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
  time.lang = clock.resolvedOptions().locale
  const day = new Intl.RelativeTimeFormat(time.lang, { numeric: 'auto' }).format(days, 'day')
  time.textContent = `${day}, ${clock.format(until)}`
}

function believe({ properties }) {
  const told = properties?.until
  until = told === 'never' ? Infinity : /^\d{1,15}$/.test(told) ? Number(told) : linked
  deadline()
}

function fit(width, height) {
  if (width > 0 && height > 0) picture.style.setProperty('--ratio', width / height)
}

function describe({ name, createdTime, videoMediaMetadata }) {
  fit(videoMediaMetadata?.width, videoMediaMetadata?.height)
  const [, year, month, day] = /(\d{4})-(\d\d)-(\d\d) /.exec(name) ?? []
  const date = year ? new Date(year, month - 1, day) : new Date(createdTime)
  if (isNaN(date)) return
  const time = document.createElement('time')
  write(time, date, { weekday: 'long' })
  $('recorded').replaceChildren('Recorded on ', time)
}

async function ask() {
  try {
    const answer = await fetch(`${API}${safeId}?fields=name,mimeType,createdTime,videoMediaMetadata,properties&key=${encodeURIComponent(KEY)}`, { signal: AbortSignal.timeout(10_000) })
    if (answer.ok) return await answer.json()
    return answer.status === 404 ? 'missing' : 'refused'
  } catch {
    return 'offline'
  }
}

const load = () =>
  new Promise((done) => {
    const mine = turn
    video.onloadedmetadata = () => {
      if (mine !== turn) return
      fit(video.videoWidth, video.videoHeight)
      hurry()
      ready()
      updateProgress()
      video.onerror = failed
      done(true)
    }
    video.onerror = () => mine === turn && done(false)
    video.src = `${direct ?? `${API}${safeId}?alt=media&key=${encodeURIComponent(KEY)}`}#t=${Math.max(seen, 0.001)}`
  })

function clear() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
  video.onerror = video.onloadedmetadata = null
  video.removeAttribute('src')
  video.load()
  picture.querySelector('iframe')?.remove()
}

function ready() {
  $('download').href = direct ?? `https://drive.usercontent.google.com/download?id=${safeId}&export=download&confirm=t`
  if (state() === 'playing') return
  pause = 4000
  video.controls = false
  show('ready')
}

function google() {
  clear()
  const frame = document.createElement('iframe')
  frame.src = `https://drive.google.com/file/d/${safeId}/preview`
  frame.title = 'A video for you'
  frame.allow = 'fullscreen'
  picture.append(frame)
  show('google')
}

function over() {
  turn++
  clearTimeout(timer)
  if (replyDialog.open) replyDialog.close()
  if (keysDialog.open) keysDialog.close()
  clear()
  show('over')
}

function again(name) {
  clear()
  show(name)
  const young = name === 'waiting' && Date.now() - made < 10 * MINUTE
  timer = setTimeout(look, young ? Math.min(pause, 10_000) : pause)
  pause = Math.min(pause * 1.4, 60_000)
}

const fresh = () => Date.now() - made < 12 * HOUR

function missing() {
  if (fresh()) return again('waiting')
  clear()
  show('gone')
}

async function look(stuck) {
  const mine = ++turn
  clearTimeout(timer)
  const late = Date.now() >= until
  if (direct) {
    if (late) return over()
    if ((!stuck && (await load())) || mine !== turn) return
    if (Date.now() >= until) return over()
    return navigator.onLine ? missing() : again('offline')
  }
  if (!KEY) return late ? over() : navigator.onLine ? google() : again('offline')
  if (stuck || late) clear()
  let plays = !stuck && !late && state() !== 'waiting' && load()
  const file = await ask()
  if (mine !== turn) return
  if (file.name) believe(file)
  if (Date.now() >= until) return over()
  if (file === 'missing') return missing()
  if (file.name) {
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
  if (file === 'refused') plays = Promise.race([plays, new Promise((done) => setTimeout(done, 10_000))])
  if (await plays) return
  if (mine !== turn) return
  if (file === 'offline') again('offline')
  else google()
}

function failed() {
  const stuck = Math.abs(video.currentTime - seen) < 1
  seen = video.currentTime
  show('loading')
  look(stuck)
}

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

// Speed & volume preferences

let speed = 1
try {
  speed = SPEEDS.find((one) => one === Number(localStorage.getItem('dulo-speed'))) ?? 1
} catch {}

let savedVolume = 1
try {
  const raw = localStorage.getItem('dulo-volume')
  if (raw !== null && raw.trim() !== '') {
    const parsed = Number(raw)
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) savedVolume = parsed
  }
} catch {}
video.volume = savedVolume
if (savedVolume > 0) lastVolume = savedVolume

function hurry() {
  video.defaultPlaybackRate = video.playbackRate = speed
  $('speed').textContent = `${speed}×`
  $('speed').ariaLabel = `Playback speed ${speed}×`
}

function updateSound() {
  if (video.volume > 0) lastVolume = video.volume
  const level = video.muted ? 0 : Math.round(video.volume * 100)
  volumeInput.value = String(level)
  volumeInput.setAttribute('aria-valuetext', level ? `${level}%` : 'Muted')
  controls.toggleAttribute('data-muted', !level)
  $('mute').ariaLabel = level ? 'Mute' : 'Unmute'
  $('mute').title = level ? 'Mute (M)' : 'Unmute (M)'
}

function updatePlayback() {
  const active = !video.paused && !video.ended
  controls.toggleAttribute('data-playing', active)
  $('toggle').ariaLabel = active ? 'Pause' : 'Play'
  $('toggle').title = active ? 'Pause (K)' : 'Play (K)'
  wakeControls()
}

function setTip(fraction) {
  timeline.style.setProperty('--tip-x', `${fraction * 100}%`)
  $('tip').textContent = clockText(fraction * length())
}

function stamp() {
  if (copiedTimer) return
  $('stamp').textContent = `Copy at ${clockText(video.currentTime)}`
}

function updateProgress() {
  const end = length()
  const now = clamp(video.currentTime, end)
  const fraction = end ? now / end : 0
  let buffered = 0
  for (let i = 0; i < video.buffered.length; i++) {
    if (video.buffered.start(i) <= now + 0.1) buffered = video.buffered.end(i)
  }
  timeline.style.setProperty('--buffered', `${end ? clamp(buffered / end, 1) * 100 : 0}%`)
  timeline.style.setProperty('--played', `${fraction * 100}%`)
  seek.disabled = $('back').disabled = $('forward').disabled = !end
  seek.max = String(end)
  seek.value = String(now)
  seek.setAttribute('aria-valuemax', String(Math.floor(end)))
  seek.setAttribute('aria-valuenow', String(Math.floor(now)))
  seek.setAttribute('aria-valuetext', `${spokenTime(now)} of ${spokenTime(end)}`)
  $('elapsed').textContent = clockText(now)
  $('duration').textContent = ` / ${clockText(end)}`
  if (!previewSeek || draggingSeek) setTip(fraction)
  stamp()
}

function seekTo(seconds) {
  const end = length()
  if (!end) return
  video.currentTime = clamp(seconds, end)
  updateProgress()
}

function wakeControls() {
  clearTimeout(idleTimer)
  picture.removeAttribute('data-idle')
  if (state() !== 'playing' || video.paused || video.ended || hoverControls || draggingSeek || replyDialog.open || keysDialog.open || Boolean(controls.querySelector(':focus-visible'))) return
  idleTimer = setTimeout(() => picture.setAttribute('data-idle', ''), 2500)
}

function togglePlay() {
  if (state() === 'ready') return $('play').click()
  if (state() !== 'playing') return
  if (video.paused || video.ended) {
    video.play().catch(() => {})
    announce('Playing')
  } else {
    video.pause()
    announce('Paused')
  }
}

function toggleMute() {
  if (video.muted || video.volume === 0) {
    video.muted = false
    if (video.volume === 0) video.volume = lastVolume || 1
    announce('Unmuted')
  } else {
    video.muted = true
    announce('Muted')
  }
}

function updateModes() {
  const full = document.fullscreenElement === picture || video.webkitDisplayingFullscreen
  const pip = document.pictureInPictureElement === video
  controls.toggleAttribute('data-full', Boolean(full))
  $('full').ariaLabel = full ? 'Exit fullscreen' : 'Enter fullscreen'
  $('full').title = full ? 'Exit fullscreen (F)' : 'Enter fullscreen (F)'
  $('pip').setAttribute('aria-pressed', String(pip))
  $('theater').setAttribute('aria-pressed', String(document.body.dataset.theater === '1'))
  wakeControls()
}

function toggleFullscreen() {
  if (document.fullscreenElement === picture) document.exitFullscreen().catch(() => {})
  else if (document.fullscreenEnabled && picture.requestFullscreen) picture.requestFullscreen().catch(() => {})
  else if (video.webkitDisplayingFullscreen) video.webkitExitFullscreen?.()
  else video.webkitEnterFullscreen?.()
}

function togglePip() {
  if ($('pip').hidden) return
  if (document.pictureInPictureElement === video) document.exitPictureInPicture().catch(() => {})
  else video.requestPictureInPicture?.().catch(() => {})
}

function toggleTheater() {
  if (document.body.dataset.theater === '1') delete document.body.dataset.theater
  else document.body.dataset.theater = '1'
  updateModes()
}

function openDialog(dialog, opener) {
  dialogOpener = opener ?? document.activeElement
  if (typeof dialog.showModal === 'function') dialog.showModal()
  wakeControls()
}

function wireDialog(dialog) {
  let downOutside = false
  const outside = (event) => {
    const box = dialog.getBoundingClientRect()
    return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom
  }
  dialog.addEventListener('pointerdown', (event) => {
    downOutside = event.target === dialog && outside(event)
  })
  dialog.addEventListener('click', (event) => {
    if (downOutside && event.target === dialog && outside(event)) dialog.close()
    downOutside = false
  })
  dialog.addEventListener('close', () => {
    downOutside = false
    if (dialogOpener?.isConnected) dialogOpener.focus({ preventScroll: true })
    dialogOpener = undefined
    wakeControls()
  })
}

// OS-smart download prioritization (pure local hints, zero requests)
async function chooseDownloads() {
  const putFirst = (os, attr) => {
    document.body.dataset.os = os
    for (const group of document.querySelectorAll('[data-downloads]')) {
      const primary = group.querySelector(`[data-for="${attr}"]`)
      if (primary) group.prepend(primary)
    }
  }
  const hints = navigator.userAgentData
  const ua = navigator.userAgent
  const platform = hints?.platform || ua
  if (hints?.mobile || /android|iphone|ipad|ipod|windows phone/i.test(ua) || (/mac/i.test(platform) && navigator.maxTouchPoints > 1)) return
  if (/windows/i.test(platform)) return putFirst('windows', 'windows')
  if (!/mac/i.test(platform)) return
  try {
    const { architecture } = (await hints?.getHighEntropyValues?.(['architecture'])) ?? {}
    if (architecture === 'x86') putFirst('mac-intel', 'intel')
    else if (architecture === 'arm') putFirst('mac', 'mac')
  } catch {}
}

// Wire controls & events

$('pip').hidden = !document.pictureInPictureEnabled || !video.requestPictureInPicture || Boolean(video.disablePictureInPicture)
if ($('pip').hidden) $('pip-key').hidden = $('pip-key-label').hidden = true
$('full').hidden = !(document.fullscreenEnabled && picture.requestFullscreen) && !video.webkitEnterFullscreen
if ($('full').hidden) $('full-key').hidden = $('full-key-label').hidden = true

$('play').onclick = () => {
  show('playing')
  video.controls = false
  hurry()
  updateSound()
  updateProgress()
  stamp()
  $('toggle').focus({ preventScroll: true })
  video.play().catch(() => {})
}

$('toggle').onclick = togglePlay
$('back').onclick = () => seekTo(video.currentTime - 10)
$('forward').onclick = () => seekTo(video.currentTime + 10)
$('mute').onclick = toggleMute
$('pip').onclick = togglePip
$('full').onclick = toggleFullscreen
$('theater').onclick = toggleTheater
$('help').onclick = () => openDialog(keysDialog, $('help'))
$('answer').onclick = () => openDialog(replyDialog, $('answer'))
$('reload-frame').onclick = () => state() === 'google' && google()

wireDialog(replyDialog)
wireDialog(keysDialog)

$('speed').onclick = () => {
  speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]
  hurry()
  try { localStorage.setItem('dulo-speed', String(speed)) } catch {}
}

volumeInput.addEventListener('input', () => {
  const next = clamp(volumeInput.valueAsNumber / 100, 1)
  video.volume = next
  video.muted = next === 0
})
volumeInput.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    event.stopPropagation()
  }
})

seek.addEventListener('input', () => seekTo(seek.valueAsNumber))
seek.addEventListener('keydown', (event) => {
  const end = length()
  if (!end) return
  const step = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5, PageUp: Math.max(15, end / 10), PageDown: -Math.max(15, end / 10) }[event.key]
  if (step !== undefined) {
    event.preventDefault()
    event.stopPropagation()
    previewSeek = false
    seekTo(video.currentTime + step)
  } else if (event.key === 'Home') {
    event.preventDefault()
    event.stopPropagation()
    seekTo(0)
  } else if (event.key === 'End') {
    event.preventDefault()
    event.stopPropagation()
    seekTo(end)
  }
})
seek.addEventListener('pointermove', (event) => {
  if (draggingSeek) return
  const { left, width } = timeline.getBoundingClientRect()
  if (!width) return
  previewSeek = true
  setTip(clamp((event.clientX - left) / width, 1))
})
seek.addEventListener('pointerleave', () => {
  previewSeek = false
  updateProgress()
})
seek.addEventListener('pointerdown', (event) => {
  if (event.button || seek.disabled) return
  draggingSeek = true
  seek.setPointerCapture(event.pointerId)
  timeline.setAttribute('data-dragging', '')
  wakeControls()
})
seek.addEventListener('lostpointercapture', () => {
  draggingSeek = previewSeek = false
  timeline.removeAttribute('data-dragging')
  wakeControls()
})

let clickTimer
video.addEventListener('click', (event) => {
  if (state() !== 'playing' || event.detail > 1) return
  clearTimeout(clickTimer)
  clickTimer = setTimeout(togglePlay, 200)
})
video.addEventListener('dblclick', () => {
  if (state() !== 'playing') return
  clearTimeout(clickTimer)
  toggleFullscreen()
})

picture.addEventListener('pointermove', wakeControls)
picture.addEventListener('pointerdown', wakeControls)
controls.addEventListener('pointerenter', (e) => { hoverControls = e.pointerType === 'mouse'; wakeControls() })
controls.addEventListener('pointerleave', () => { hoverControls = false; wakeControls() })
controls.addEventListener('focusin', wakeControls)
controls.addEventListener('focusout', () => queueMicrotask(wakeControls))

for (const event of ['play', 'pause', 'ended', 'emptied']) video.addEventListener(event, updatePlayback)
for (const event of ['timeupdate', 'durationchange', 'progress', 'seeking', 'seeked', 'emptied']) video.addEventListener(event, updateProgress)
video.addEventListener('volumechange', () => {
  updateSound()
  try {
    if (Number.isFinite(video.volume) && video.volume >= 0 && video.volume <= 1) localStorage.setItem('dulo-volume', String(video.volume))
  } catch {}
})
document.addEventListener('fullscreenchange', updateModes)
for (const event of ['enterpictureinpicture', 'leavepictureinpicture', 'webkitbeginfullscreen', 'webkitendfullscreen']) {
  video.addEventListener(event, updateModes)
}

$('stamp').onclick = async () => {
  try {
    await navigator.clipboard.writeText(`${location.origin}${location.pathname}${base}&t=${Math.floor(video.currentTime)}`)
  } catch {
    announce('Could not copy the link.')
    return
  }
  clearTimeout(copiedTimer)
  $('stamp').textContent = 'Copied'
  announce(`Link copied at ${clockText(video.currentTime)}`)
  copiedTimer = setTimeout(() => {
    copiedTimer = 0
    stamp()
  }, 1500)
}

window.onkeydown = (event) => {
  if (replyDialog.open || keysDialog.open) return
  if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || /^(TEXTAREA|SELECT)$/.test(event.target.tagName) || (event.target.tagName === 'INPUT' && event.target.type !== 'range')) return
  const playing = state() === 'playing'
  const readyState = state() === 'ready'
  if (state() === 'google' && event.key.toLowerCase() === 't' && !event.repeat) {
    event.preventDefault()
    return toggleTheater()
  }
  if (event.key === '?') {
    if (!playing && !readyState) return
    event.preventDefault()
    return openDialog(keysDialog, document.activeElement)
  }
  if (!playing && !readyState) return
  const focus = document.activeElement
  const onBody = focus === document.body || focus?.type === 'range'
  const key = event.key === ' ' && onBody ? 'k' : event.key.toLowerCase()
  const jump = { j: -10, l: 10, arrowleft: -5, arrowright: 5 }[key]
  if (jump) {
    if (!playing || (key.startsWith('arrow') && focus === seek)) return
    seekTo(video.currentTime + jump)
    announce(`Jumped to ${spokenTime(video.currentTime)}`)
  } else if (!['k', 'm', 'f', 'p', 't'].includes(key)) return
  else if (event.repeat) {
    // held down: once is enough
  } else if (key === 'm') toggleMute()
  else if (key === 'f') toggleFullscreen()
  else if (key === 'p') togglePip()
  else if (key === 't') toggleTheater()
  else if (!playing) $('play').click()
  else togglePlay()
  event.preventDefault()
}

$('retry').onclick = () => {
  show('loading')
  timer = setTimeout(look, 500)
}
window.ononline = () => state() === 'offline' && look()
window.onhashchange = () => location.reload()

chooseDownloads()
updateSound()
updatePlayback()
updateModes()

if (!id || (s3 && !direct)) show('broken')
else {
  if (!direct && KEY) {
    const linkEl = document.createElement('link')
    linkEl.rel = 'preconnect'
    linkEl.href = 'https://www.googleapis.com'
    document.head.append(linkEl)
  }
  if (direct) {
    document.body.dataset.s3 = '1'
    describe({ name: new URL(direct).pathname.replaceAll('%20', ' ') })
  } else $('abuse').href = `https://drive.google.com/abuse?id=${safeId}`
  hurry()
  deadline()
  setInterval(tick, 1000)
  look()
}
