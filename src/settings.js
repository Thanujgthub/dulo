// Every setting of Dulo: what it is at first, and what it may be. main.js keeps them, the pages show them.

const of = (first, ...values) => ({ first, values, fits: (value) => values.includes(value) })
const from = (least, most, first, step = 1) => ({ first, least, most, step, fits: (value) => Number.isFinite(value) && value >= least && value <= most })
const like = (first, pattern) => ({ first, fits: (value) => typeof value === 'string' && pattern.test(value) })
const on = of(true, true, false)
const off = of(false, true, false)
const id = like('', /^.{0,200}$/) // of a camera or a microphone, '' for the one the system prefers
const colour = (first) => like(first, /^#[\da-f]{6}$/)
// 'none', a colour, a picture that comes with Dulo (see backgrounds.js), or one of the person's own (see pictures.js).
const PICTURE = /^(none|#[\da-f]{6}|[a-z][a-z\d-]{0,40}|own:[\da-f]{16}\.jpg)$/

export const NOTES_LENGTH = 20_000 // letters

export const SETTINGS = {
  // What is recorded
  kind: of('screen', 'screen', 'window', 'area', 'camera'),

  // What the video looks like
  back: like('none', PICTURE),
  padding: from(0, 25, 8), // around the screen, in hundredths of the short side of the video. Without a background there is none
  corners: from(0, 48, 14), // how round, in pixels of a video with 1080 lines
  shade: from(0, 100, 50),
  ratio: of('screen', 'screen', '16:9', '4:3', '1:1', '4:5', '9:16'),

  // Camera
  face: off,
  faceId: id,
  faceHd: off, // 1080 lines instead of 720
  faceBack: like('none', PICTURE), // or 'blur'
  faceBlur: from(10, 100, 50),
  faceShape: of('circle', 'circle', 'square', 'wide', 'tall'),
  faceRound: from(0, 50, 22), // the corners of all but the circle, in hundredths of the short side
  faceSize: from(120, 480, 232, 4), // pixels on the screen, see sidesOf() in shapes.js
  faceX: from(0, 1, 1, 0.001), // 0 is as far left as it goes, 1 as far right
  faceY: from(0, 1, 1, 0.001),
  faceRing: from(0, 12, 4), // in hundredths of half the short side
  faceRingColour: colour('#ffffff'),
  faceShade: from(0, 100, 50),
  faceShrink: on, // smaller while the picture is zoomed in, so that it does not cover what matters
  mirror: on,
  follow: on,
  faceCloser: from(100, 250, 100, 5),
  faceLight: from(-100, 100, 0),
  faceContrast: from(-100, 100, 0),
  faceWarmth: from(-100, 100, 0),
  faceVivid: from(-100, 100, 0), // -100 is black and white

  // Sound
  mic: off,
  micId: id,
  micLevel: from(0, 200, 100, 5),
  micAuto: on, // makes a quiet voice louder by itself
  noise: on,
  voice: off, // a clearer voice
  sound: on,
  soundLevel: from(0, 200, 100, 5),

  // Zoom and pointer
  zoom: on,
  zoomBy: from(120, 300, 180, 10),
  zoomSpeed: of('normal', 'slow', 'normal', 'fast'),
  zoomStay: from(1, 8, 2.5, 0.5), // seconds
  zoomAt: of('smart', 'smart', 'click', 'keys'), // what starts it: a double click or typing, each click, or only the keys
  halo: off,
  haloColour: colour('#ffd54a'),
  clicks: on,
  clickColour: colour('#3d63dd'),
  inkFades: off, // a drawing goes away by itself after a few seconds
  showKeys: off, // shortcuts somebody presses are to be seen in the video
  showKeysSize: of('normal', 'small', 'normal', 'large'),
  showKeysPlace: of('bottom', 'bottom', 'top'),

  // Recording
  countdown: of(3, 0, 3, 5, 10),
  stopAfter: of(0, 0, 5, 15, 30, 60), // minutes
  quality: of('full', 'full', '1440', '1080', '720'),
  fps: of(30, 30, 60),
  detail: of('normal', 'small', 'normal', 'best'), // how large the file gets
  chime: off,
  after: of('open', 'open', 'stay'), // whether the video is shown when it is done
  encoder: of(undefined, undefined, 'd3d12', 'software'),
  chipFailed: off,

  // Speaker notes, see notes.js
  notes: { first: '', fits: (value) => typeof value === 'string' && value.length <= NOTES_LENGTH },
  showNotes: off,
  notesSize: from(16, 48, 26, 2), // of the letters, in pixels
  notesSpeed: from(0, 240, 120, 10), // words a minute. With 0 they stand still

  // Looks the person keeps: [{ name, set }]. `set` has some of the settings in LOOK
  looks: {
    first: [],
    fits: (all) =>
      Array.isArray(all) &&
      all.length <= 12 &&
      all.every((one) => typeof one?.name === 'string' && one.name.length <= 30 && one.set && typeof one.set === 'object' && !Array.isArray(one.set) && Object.entries(one.set).every(([key, value]) => LOOK.includes(key) && SETTINGS[key].fits(value)))
  },

  // Links
  hours: of(24, 0, 1, 24, 168),
  preupload: off, // puts every video there before somebody asks for a link. Otherwise only videos with a link leave the computer
  autoLink: off, // makes the link right after Stop, and copies it

  // App
  look: of('dark', 'system', 'light', 'dark'),
  glass: of('black', 'black', 'aurora', 'spatial', 'daylight'),
  login: off, // opens Dulo when the computer starts
  closeTo: of('quit', 'quit', 'tray'),
  welcome: of(undefined, undefined, 'hello', 'inputs', 'screen', 'tour', 'done')
}

// These are only changed by what main.js does itself: the picker of the system, and trying whether keys are free.
export const KEYS = {
  keys: 'Alt+Shift+V', keyPause: 'Alt+Shift+P', keyZoom: 'Alt+Shift+Z', keyBig: 'Alt+Shift+F', keyMute: 'Alt+Shift+M', keyHide: 'Alt+Shift+H', keyDraw: 'Alt+Shift+D'
}

/** What belongs to a look that somebody keeps under a name. */
export const LOOK = [
  'back', 'padding', 'corners', 'shade', 'ratio', 'faceBack', 'faceBlur', 'faceShape', 'faceRound', 'faceSize', 'faceX', 'faceY', 'faceRing', 'faceRingColour',
  'faceShade', 'faceShrink', 'zoom', 'zoomBy', 'zoomSpeed', 'zoomStay', 'zoomAt', 'halo', 'haloColour', 'clicks', 'clickColour',
  'showKeys', 'showKeysSize', 'showKeysPlace'
]

export const first = (key) => SETTINGS[key].first
export const firsts = () => Object.fromEntries(Object.keys(SETTINGS).map((key) => [key, first(key)]))

/** Those of some changes that are allowed. */
export const fitting = (changes) => Object.fromEntries(Object.entries(changes ?? {}).filter(([key, value]) => Object.hasOwn(SETTINGS, key) && SETTINGS[key].fits(value)))

/** What an older Dulo has stored, in the words of this one. */
export function modern(stored) {
  const now = { ...stored }
  if ('blur' in stored && !('faceBack' in stored)) {
    now.faceBack = stored.blur ? 'blur' : 'none'
    delete now.preupload // was on for everybody, without a question
  }
  if (typeof stored.faceSize === 'string') now.faceSize = { s: 176, m: 232, l: 320 }[stored.faceSize]
  if ('zoom' in stored && !('clicks' in stored)) now.clicks = stored.zoom // one switch did both
  if (stored.welcome === 'links') now.welcome = 'hello'
  return now
}
