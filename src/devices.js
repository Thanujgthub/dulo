// Chromium does not keep to an "ideal" camera or microphone. An "exact" one fails when it was unplugged: then the one that
// is there has to do.
async function ask(kind, id, wishes) {
  const from = (deviceId) => navigator.mediaDevices.getUserMedia({ [kind]: { ...wishes, deviceId } })
  if (!id) return from()
  return from({ exact: id }).catch((error) => {
    if (error.name !== 'OverconstrainedError') throw error
    return from()
  })
}

/** `hd` asks for 1080 lines instead of 720. */
export const openCamera = (id, hd = false) =>
  // Without "none", Chromium cuts off the top and the bottom of pictures that are higher than 16:9.
  ask('video', id, { width: { ideal: hd ? 1920 : 1280 }, height: { ideal: hd ? 1080 : 720 }, frameRate: { ideal: 30 }, resizeMode: 'none' })

let echoes = 'all' // also takes out what the speakers play, or computer sound would be in the video twice
/** `noise` takes out the noise around, `auto` makes a quiet voice louder. */
export async function openMicrophone(id, noise, auto = true) {
  const stream = await ask('audio', id, { echoCancellation: echoes, noiseSuppression: noise, autoGainControl: auto })
  // For that, a Mac needs the permission for the sound of the computer. Without it, Chromium ends the microphone right away.
  if (mac) stream.getAudioTracks()[0].addEventListener('ended', () => (echoes = true))
  return stream
}

/** The name of a device without the numbers of its maker, and of the microphone the system has chosen. */
export const plainName = (label) => label.replace(/^Default - /, '').replace(/ \([\da-f]{4}:[\da-f]{4}\)$/i, '')

/**
 * Lets the sound of an AudioContext go on when the computer has no speakers, or loses them: Chromium stops it then, and every
 * microphone in it falls silent. Not from the start, because without a device only a timer drives it, and on a busy
 * computer pieces of the voice get lost.
 */
export const outliveSpeakers = (audio) => (audio.onerror = () => audio.setSinkId({ type: 'none' }).then(() => audio.resume()).catch(console.error))

/**
 * Makes a voice clearer: without the rumble of desks and fans, a little less boom, more of what tells s from f, and loud and quiet
 * words closer together. Gently, and with slow ways back, or the room would be heard to breathe. Gives the first and the last part.
 */
export function clearVoice(audio) {
  const parts = [
    new BiquadFilterNode(audio, { type: 'highpass', frequency: 85, Q: 0.7 }),
    new BiquadFilterNode(audio, { type: 'peaking', frequency: 280, Q: 0.9, gain: -2 }),
    new BiquadFilterNode(audio, { type: 'peaking', frequency: 3400, Q: 0.8, gain: 3.5 }),
    new DynamicsCompressorNode(audio, { threshold: -26, knee: 18, ratio: 2.5, attack: 0.012, release: 0.3 }),
    new GainNode(audio, { gain: 0.7 }) // Chromium makes everything louder after a compressor, more than a quiet room can take
  ]
  parts.reduce((from, to) => from.connect(to))
  return { first: parts[0], last: parts.at(-1), late: 0.006 } // the compressor looks ahead, in seconds
}

const leaving = new WeakMap() // track -> { finish, promise } until track.stop() has run

/**
 * Stops a track, but one with pictures only right after listen() got one. A picture that is on its way just then would get
 * lost without being closed. Chromium lets a page have very few of the same camera or screen at a time, on Windows two, and
 * it counts that one: they stand still, even when they are opened again, until the memory is cleaned up.
 * Returns a Promise that resolves once track.stop() has run.
 */
export function stop(track) {
  if (track.kind === 'audio' || track.readyState === 'ended') {
    track.stop()
    return Promise.resolve()
  }
  if (leaving.has(track)) return leaving.get(track).promise
  let done
  let timer
  const promise = new Promise((resolve) => (done = resolve))
  const finish = () => {
    clearTimeout(timer)
    track.stop()
    done()
  }
  leaving.set(track, { finish, promise })
  // If none comes. The second one, because on a busy computer the first can be faster than a picture that waits already.
  timer = setTimeout(() => (timer = setTimeout(finish)), 500)
  return promise
}

// Passes on every picture or piece of sound a track delivers. The receiver has to close it.
export async function listen(track, receive, maxBufferSize) {
  for await (const item of new MediaStreamTrackProcessor({ track, maxBufferSize }).readable) {
    const wait = leaving.get(track)
    if (wait) {
      wait.finish()
      item.close()
    } else receive(item)
  }
}

export const mac = /^Mac/.test(navigator.platform)
/** What to say when the system keeps something from Dulo. A Mac tells only a program that starts again that it may. */
export const blocks = (what) => (mac ? `macOS blocks the ${what}. Allow Dulo to use it, then start Dulo again.` : `Windows blocks the ${what}. Allow Dulo to use it.`)
export const OPEN_PRIVACY = mac ? 'Open System Settings' : 'Open Windows settings'
