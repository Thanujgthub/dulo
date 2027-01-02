// Which settings there are, in which order, and their words. The column beside the preview and the settings page show the same
// ones, so a setting is written down only here. Each call makes new rows.
import { mac } from './devices.js'
import { button, colours, device, group, looks, make, menu, meter, pictures, places, segment, shapes, slider, text, toggle } from './kit.js'
import { NOTES_LENGTH } from './settings.js'

const BEHIND = '../assets/behind/' // small pictures that show what each way does
// Seven, and with the own one eight: a whole row in the column beside the preview.
const BRIGHT = ['#ffffff', '#ffd54a', '#ff5a5f', '#e93d9a', '#8e5cf0', '#3d63dd', '#2fa866']

const noScreen = ({ kind }) => kind === 'camera' && 'There is no screen in this video.'
const noPointer = (settings) => noScreen(settings) || (mac && settings.kind === 'window' && 'A Mac does not tell where the pointer is in one window.')
const noFace = ({ face }) => !face && 'Your camera is off. Switch it on to change these.'
const hasBack = { only: ({ back }) => back !== 'none', why: 'Choose a background first.' }
const withKeys = { only: ({ showKeys }) => showKeys, why: 'Switch on “Show shortcuts” first.' }

function screen() {
  return [
    looks(),
    group(
      { name: 'Background', idle: noScreen },
      pictures({
        key: 'back', name: 'Background', bare: true, words: 'wallpaper colour own picture image behind the screen',
        ways: [['none', 'None'], ['wall', 'Wallpaper'], ['colour', 'Colour'], ['own', 'Own picture']]
      }),
      slider({ key: 'padding', name: 'Space around', unit: '%', ...hasBack, words: 'padding margin inset' }),
      slider({ key: 'corners', name: 'Corners', unit: ' px', ...hasBack, words: 'round rounded radius' }),
      slider({ key: 'shade', name: 'Shadow', unit: '%', ...hasBack })
    ),
    group(
      { name: 'Video shape' },
      shapes({
        key: 'ratio', name: 'Video shape', bare: true, words: 'aspect ratio format phone vertical square youtube instagram tiktok',
        options: [['screen', 'Screen', 24, 15], ['16:9', '16:9', 24, 13.5], ['4:3', '4:3', 20, 15], ['1:1', '1:1', 16, 16], ['4:5', '4:5', 14, 17.5], ['9:16', '9:16', 11, 19.5]]
      })
    )
  ]
}

/** What is behind the person. The first start shows it as well. */
export const behindYou = () =>
  group(
    { name: 'Behind you', note: ({ face, kind }) => !face && kind !== 'camera' && 'Switch the camera on to see it.' },
    pictures({
      key: 'faceBack', name: 'Behind you', bare: true, words: 'background blur normal room wallpaper colour own picture virtual',
      ways: [
        ['none', 'Normal', `${BEHIND}none.webp`], ['blur', 'Blur', `${BEHIND}blur.webp`], ['room', 'Room', `${BEHIND}room.webp`],
        ['wall', 'Wallpaper', `${BEHIND}wall.webp`], ['colour', 'Colour', `${BEHIND}colour.webp`], ['own', 'Own picture', `${BEHIND}own.webp`]
      ]
    }),
    slider({ key: 'faceBlur', name: 'Blur', unit: '%', only: ({ faceBack }) => faceBack === 'blur', why: 'Choose “Blur” first.', words: 'strength background' })
  )

function camera() {
  return [
    group(
      { name: 'Camera', on: 'face', resets: false },
      device({ key: 'faceId', name: 'Which camera', words: 'webcam choose device' }),
      toggle({ key: 'faceHd', name: 'Sharper picture', hint: '1080 lines instead of 720, if your camera can do it', words: 'hd quality 1080' })
    ),
    behindYou(),
    group(
      { name: 'Shape and place', idle: (settings) => (settings.kind === 'camera' ? 'In this video you fill the whole picture.' : noFace(settings)) },
      shapes({
        key: 'faceShape', name: 'Shape', bare: true, words: 'circle round square wide tall upright rectangle',
        options: [['circle', 'Circle', 18, 18, 9], ['square', 'Square', 17, 17, 3], ['wide', 'Wide', 24, 13.5, 3], ['tall', 'Tall', 13.5, 18, 3]]
      }),
      slider({ key: 'faceRound', name: 'Corners', unit: '%', only: ({ faceShape }) => faceShape !== 'circle', why: 'Choose another shape than the circle first.', words: 'round rounded radius' }),
      slider({ key: 'faceSize', name: 'Size', unit: ' px', words: 'bigger smaller large' }),
      places({ name: 'Place', hint: 'Or drag yourself in the preview on the page Record', words: 'position corner left right top bottom move' }),
      slider({ key: 'faceShade', name: 'Shadow', unit: '%' }),
      slider({ key: 'faceRing', name: 'Ring', unit: '%', words: 'border frame outline' }),
      colours({ key: 'faceRingColour', name: 'Colour of the ring', list: ['#ffffff', '#000000', ...BRIGHT.slice(1, -1)], only: ({ faceRing }) => faceRing > 0, why: 'Give the ring a width first.', words: 'border' })
    ),
    group(
      { name: 'Camera picture', idle: (settings) => settings.kind !== 'camera' && noFace(settings) },
      slider({ key: 'faceCloser', name: 'Closer', unit: '×', per: 100, digits: 2, words: 'zoom crop' }),
      toggle({ key: 'follow', name: 'Keep me in the middle', hint: 'The picture follows you when you move', words: 'centre center stage track face' }),
      toggle({ key: 'faceShrink', name: 'Smaller while zoomed in', hint: 'So you never cover what you show', words: 'shrink zoom cover hide' }),
      toggle({ key: 'mirror', name: 'Mirror', hint: 'You see yourself as in a mirror', words: 'flip' }),
      slider({ key: 'faceLight', name: 'Light', words: 'brightness exposure dark bright' }),
      slider({ key: 'faceContrast', name: 'Contrast' }),
      slider({ key: 'faceWarmth', name: 'Warmth', words: 'temperature white balance cold' }),
      slider({ key: 'faceVivid', name: 'Colour', words: 'saturation vivid black and white grey' })
    )
  ]
}

function sound() {
  return [
    group(
      { name: 'Microphone', on: 'mic' },
      device({ key: 'micId', name: 'Which microphone', words: 'choose device input' }),
      make('div', { className: 'row slider', data: { words: 'level input meter how loud' } }, make('span', { className: 'name', textContent: 'Level' }), meter()),
      slider({ key: 'micLevel', name: 'Loudness', unit: '%', words: 'volume gain level' }),
      toggle({ key: 'micAuto', name: 'Even out my voice', hint: 'Makes a quiet voice louder by itself', words: 'automatic gain level louder' }),
      toggle({ key: 'noise', name: 'Less noise', hint: 'Takes out fans, keys and the street', words: 'suppression reduction background' }),
      toggle({ key: 'voice', name: 'Clearer voice', hint: 'Less rumble, and more of what makes words easy to understand', words: 'enhance studio equaliser' })
    ),
    group({ name: 'Computer sound', on: 'sound' }, slider({ key: 'soundLevel', name: 'Loudness', unit: '%', words: 'volume system audio level' }))
  ]
}

function zoom({ demo, info } = {}) {
  const speeds = [['slow', 'Slow'], ['normal', 'Normal'], ['fast', 'Fast']]
  return [
    group(
      { name: 'Zoom', on: 'zoom', idle: noPointer, extra: demo && button({ sign: 'play', name: 'Show me', look: 'plain small', onclick: demo }) },
      menu({ key: 'zoomAt', name: 'Zooms in', options: [['smart', 'On double clicks and typing'], ['click', 'On every click'], ['keys', 'Only with the keys']], words: 'trigger automatic smart manual shortcut' }),
      slider({ key: 'zoomBy', name: 'How close', unit: '×', per: 100, digits: 1, words: 'zoom level scale' }),
      slider({ key: 'zoomStay', name: 'Stays for', unit: ' s', digits: 1, hint: 'After your last click', words: 'duration time' }),
      segment({ key: 'zoomSpeed', name: 'Speed', options: speeds, words: 'fast slow animation' })
    ),
    group(
      { name: 'Pointer', idle: noPointer },
      toggle({ key: 'halo', name: 'Light around it', hint: 'A soft circle that goes with the pointer', words: 'highlight spotlight mouse cursor' }),
      colours({ key: 'haloColour', name: 'Colour of the light', list: BRIGHT, only: ({ halo }) => halo, why: 'Switch on “Light around it” first.', words: 'highlight' }),
      toggle({ key: 'clicks', name: 'Rings on clicks', hint: 'A short ring where you click', words: 'mouse click effect highlight' }),
      colours({ key: 'clickColour', name: 'Colour of the rings', list: BRIGHT, only: ({ clicks }) => clicks, why: 'Switch on “Rings on clicks” first.', words: 'click' })
    ),
    group(
      { name: 'Drawing', idle: noScreen },
      toggle({ key: 'inkFades', name: 'Drawings fade away', hint: 'By themselves, a few seconds after you draw them', words: 'pen annotation disappear ink arrow' })
    ),
    info?.seesKeys && group(
      { name: 'Pressed keys', idle: noScreen },
      toggle({ key: 'showKeys', name: 'Show shortcuts', hint: 'Such as Ctrl + C, for a moment. Never what you type.', words: 'keyboard keystrokes hotkey display' }),
      segment({ key: 'showKeysSize', name: 'Size', options: [['small', 'Small'], ['normal', 'Normal'], ['large', 'Large']], ...withKeys, words: 'shortcuts bigger smaller' }),
      segment({ key: 'showKeysPlace', name: 'Place', options: [['bottom', 'Bottom'], ['top', 'Top']], ...withKeys, words: 'shortcuts position' })
    )
  ]
}

// Where Dulo's windows are in a picture of the screen, the notes would be in the video.
const notesSay = (info) => ({ kind, notes, showNotes }) =>
  !info?.canHide && ['screen', 'area'].includes(kind)
    ? 'On this computer they would be in a video of the screen. So Dulo shows them only with “One window” and “Only me”.'
    : showNotes && !notes.trim() && 'Write something first. Without words there is no window.'

function recording({ info } = {}) {
  return [
    group(
      { name: 'Video file' },
      menu({ key: 'quality', name: 'Resolution', options: [['full', 'As the screen'], ['1440', '1440p'], ['1080', '1080p'], ['720', '720p']], words: 'quality sharpness 4k size' }),
      segment({ key: 'fps', name: 'Frame rate', options: [[30, '30 fps'], [60, '60 fps']], hint: '60 pictures per second are smoother and need a fast computer', words: 'fps smooth' }),
      segment({ key: 'detail', name: 'Quality', options: [['small', 'Low'], ['normal', 'Normal'], ['best', 'High']], hint: 'High keeps more detail, and the file gets larger', words: 'file size small large bitrate megabytes' })
    ),
    group(
      { name: 'Start and end' },
      segment({ key: 'countdown', name: 'Countdown', options: [[0, 'Off'], [3, '3 s'], [5, '5 s'], [10, '10 s']], words: 'timer seconds delay' }),
      menu({
        key: 'stopAfter', name: 'Stop by itself', words: 'automatic limit length minutes',
        options: [[0, 'Never'], [5, 'After 5 minutes'], [15, 'After 15 minutes'], [30, 'After 30 minutes'], [60, 'After 1 hour']]
      }),
      toggle({ key: 'chime', name: 'Sound at start and end', words: 'beep tone' }),
      menu({ key: 'after', name: 'When it is done', options: [['open', 'Show the video'], ['stay', 'Stay ready for the next one']], words: 'after recording open player' })
    ),
    group(
      { name: 'Speaker notes', note: notesSay(info) },
      text({ key: 'notes', name: 'Speaker notes', asks: 'What you want to say', most: NOTES_LENGTH, words: 'script teleprompter prompter text read' }),
      toggle({ key: 'showNotes', name: 'Show them while you record', hint: 'In a small window on top of the others. It is not in the video.', words: 'script teleprompter prompter window' }),
      slider({ key: 'notesSize', name: 'Text size', unit: ' px', words: 'script letters bigger font' }),
      slider({ key: 'notesSpeed', name: 'Speed', hint: 'Words a minute. At 0 you scroll with the wheel.', words: 'script scroll automatic teleprompter' })
    )
  ]
}

/** What the column beside the preview shows, in tabs. The settings page has these and more. groups({ demo, info }): demo shows the zoom in the preview, info is ui.info. */
export const SECTIONS = [
  { id: 'screen', name: 'Screen', sign: 'screen', groups: screen },
  { id: 'camera', name: 'Camera', sign: 'camera', groups: camera },
  { id: 'sound', name: 'Sound', sign: 'mic', groups: sound },
  { id: 'zoom', name: 'Zoom', sign: 'pointer', groups: zoom },
  { id: 'recording', name: 'Recording', sign: 'record', groups: recording }
]
