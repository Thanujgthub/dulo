import {
  AppendOnlyStreamTarget, AudioSample, AudioSampleSource, canEncodeVideo, Mp4OutputFormat, NullTarget, Output, Quality, VideoSample, VideoSampleSource
} from '../node_modules/mediabunny/dist/bundles/mediabunny.min.mjs'
import { createBudget, detailOf } from './budget.js'
import { clearVoice, listen, mac, openMicrophone, outliveSpeakers, stop } from './devices.js'
import { within } from './follow.js'
import { createClicks, createHalo, createPainter, createSigns, cutOf, inCrop, isPicture, onStage, placeOf, videoSize } from './painter.js'
import { partOf, sidesOf } from './shapes.js'
import { createZoom } from './zoom.js'

// The long and the short side: the most that the graphics chips encode, lying or upright. The one of a Mac takes a bit more, and
// the screen of a large MacBook Pro needs that.
const MOST = [3840, mac ? 2304 : 2160]
const ALL = { x: 0, y: 0, size: 1 } // no zoom
const SOUND = { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
const SOUND_BITRATE = 160_000
const GROW = 400 // how long the face takes to fill the picture, in milliseconds
const EARLY = 0.1 // the voice gets here too late, so all sound is put this much earlier, and what comes in time waits (in seconds)

const moment = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const silence = (timestamp) =>
  new AudioSample({ data: new Float32Array(2 * 4096), format: 'f32', numberOfChannels: 2, sampleRate: 48_000, timestamp })

// Whether there is no more in a picture of the camera than the shape of the face shows.
function showsAll(face, { faceShape, faceCloser }) {
  const sides = sidesOf(faceShape, 1)
  const { width, height } = partOf(face, sides.width / sides.height, faceCloser)
  return width > face.frame.displayWidth - 2 && height > face.frame.displayHeight - 2
}

// Computers promise more than they can do. Whether one can really encode like this shows only when it is tried.
async function works(source, sample) {
  const output = new Output({ format: new Mp4OutputFormat(), target: new NullTarget() })
  if (source instanceof AudioSampleSource) output.addAudioTrack(source)
  else output.addVideoTrack(source)
  try {
    await output.start()
    await source.add(sample)
    await output.finalize()
    return true
  } catch (error) {
    console.warn('This computer cannot encode like that:', error)
    return false
  } finally {
    sample.close()
  }
}

/**
 * Starts recording. `kind` is 'screen', 'window', 'area', a part of a screen, or 'camera', only the person. `camera` comes from
 * camera.js, undefined when the face is off. `scene` is { spot, filmed, upright, area }: where the face goes on a whole screen, see
 * painter.js, which may change; whether its round window is in the picture of the screen already; whether that screen stands
 * upright; and which part of it an area is, from 0 to 1. `settings` are all of them, see settings.js, and `picture` gets the one
 * for the background as an ImageBitmap. `encoder` is 'd3d12' when Dulo runs with that one, 'software' to leave the graphics chip
 * alone, or undefined. With `muted` or `hidden`, the person is not heard or not seen at first.
 * `ready` resolves when the countdown is over. When `signal` aborts before the recording runs, this rejects with its reason.
 * `write` receives the video as it is made. `onEnd` is called once, with 'closed', 'disk' or 'error', when the recording
 * cannot go on; the caller then calls `stop()` as usual.
 */
export async function record({ kind, scene, camera, settings, picture, encoder, muted = false, hidden = false, ready, signal, write, onEnd }) {
  const { filmed } = scene
  const { sound, fps } = settings
  const alone = kind === 'camera'
  const crop = kind === 'area' ? scene.area : undefined
  const missing = new Set()
  const streams = []
  let shot // the newest picture of the screen or window
  let paint
  let audio
  let repeat
  let listening
  let ended = false
  let released = false

  const close = (stream) => stream.getTracks().forEach((track) => stop(track))
  const keep = (stream) => {
    if (released) close(stream) // given up while it was opening
    streams.push(stream)
    return stream
  }
  function release() {
    ended = released = true
    streams.forEach(close)
    clearInterval(repeat)
    clearInterval(listening)
    if (camera) {
      camera.onpicture = undefined
      camera.wide = false
    }
    paint?.close()
    shot?.close()
    audio?.close()
  }
  const end = (reason, error) => {
    if (error) console.error(error)
    if (!ended) onEnd(reason)
    ended = true
  }

  // The capture service of Windows can crash, and a driver can hang. Then they never answer.
  const inTime = (asked, patience = 10_000) => {
    const late = new Promise((_resolve, reject) => setTimeout(reject, patience, new Error('no answer')))
    return Promise.race([asked, late]).catch((error) => {
      asked.then(close, () => {}) // should it still come
      throw error
    })
  }
  const opening = async (name, promise) => {
    try {
      return keep(await promise)
    } catch (error) {
      console.warn(`Recording without ${name}:`, error)
      missing.add(name)
    }
  }
  // A screen comes in the size of the video. A window or an area is only made smaller once, by the painter, and stays sharp.
  const most = kind === 'screen' && Number(settings.quality) ? [MOST[0], Number(settings.quality)] : MOST
  const [wide, high] = scene.upright ? most.toReversed() : most
  const wish = { frameRate: { ideal: fps, max: fps }, cursor: 'always', width: { max: wide }, height: { max: high } }
  const capture = (withSound, patience) => inTime(navigator.mediaDevices.getDisplayMedia({ video: wish, audio: withSound }), patience)
  const FIRST = mac ? 60_000 : undefined // a Mac may ask the person before it answers

  // One clock for picture and sound, in milliseconds. It stands still during a pause.
  let recorded = 0
  let since = 0 // 0 while paused
  const elapsed = (now = performance.now()) => recorded + (since && now - since)

  async function prepare() {
    // The N editions of Windows, sold in Europe, cannot make AAC.
    const aac = works(new AudioSampleSource({ codec: 'aac', bitrate: SOUND_BITRATE }), silence(0))
    const [withSound, mic] = await Promise.all([
      sound && opening('sound', capture(SOUND, FIRST)),
      settings.mic && opening('mic', inTime(openMicrophone(settings.micId, settings.noise, settings.micAuto)))
    ])
    if (alone && withSound) withSound.getVideoTracks().forEach((track) => track.stop()) // sound only comes with a picture, which nobody needs

    // Picture

    let fresh = false // the newest shot is not drawn yet
    let came = 0 // when it came
    const film = (stream, patience) =>
      new Promise((resolve, reject) => {
        setTimeout(reject, patience, new Error('no picture')) // a minimized window sends none
        listen(keep(stream).getVideoTracks()[0], (frame) => {
          if (released) return frame.close()
          // Also during the countdown and a pause: a still screen sends nothing new afterwards. Only one is kept, or Windows sends no more.
          shot?.close()
          shot = frame
          fresh = true
          came = performance.now()
          resolve()
          if (since && !faceLeads()) draw()
        }).then(() => {
          reject(new Error('no picture')) // changes nothing when there was one
          if (shot) end(kind === 'window' ? 'closed' : 'error') // the last picture stays
        }, reject)
      })
    // Some cameras take long to wake up, and the face has to be there from the first picture on. If its shutter is still closed
    // then, it opens in the video too.
    const wake = async () => {
      for (let i = 0; i < 50 && camera && !camera.picture && !camera.trouble; i++) await moment(100)
    }
    const display = alone ? undefined : withSound || (await capture(false, FIRST))
    if (released) return display && close(display) // cancelled
    const [back] = await Promise.all([
      isPicture(settings.back) && picture(settings.back).catch((error) => console.warn('Recording without the background:', error)),
      wake(),
      // A still window sends only one picture. On a busy computer it can get lost, and a new capture sends it again.
      display && film(display, 2000).catch(async () => {
        display.getVideoTracks()[0].stop() // at once, or the new one would share what this one has, and wait as well
        await film(await capture(false), 5000)
      })
    ])
    if (released) return
    if (alone && !camera?.picture) throw new Error('no camera')
    const { width, height } = videoSize(alone ? camera.picture.frame : cutOf(shot, crop), settings)
    paint = createPainter(width, height)
    const clicks = createClicks()
    const halo = createHalo()
    const signs = createSigns()
    const zoom = createZoom(settings)
    const small = alone ? 1 : 0
    // A round window that is filmed keeps its size, so the face has to grow out of all of it.
    const look = filmed ? { ...settings, faceShrink: false } : settings
    let big = { from: small, to: small, at: -GROW } // the face, from its shape (0) to the whole picture (1)
    const grown = (now) => {
      const part = within(0, (now - big.at) / GROW, 1)
      return big.from + (big.to - big.from) * part * part * (3 - 2 * part)
    }

    // The video gets a picture for each new shot. Only while the screen stands still or the face fills the picture, it
    // gets one for each picture of the camera. With both at once, some shots would be there twice and others not at all.
    const faceLeads = () => Boolean(camera?.picture && !hidden && (alone || big.to || performance.now() - came > 50))

    let newest = 0 // time of the newest picture in the video, on our clock
    async function add(time) {
      if (released) return
      const now = performance.now()
      newest = time
      fresh = false
      let sample
      try {
        // What is behind the person needs a moment for the whole picture. Growing before that would make the face jump.
        const face = camera?.picture
        if (big.to && now < big.by && face && showsAll(face, settings)) big.at = now
        const area = alone ? ALL : zoom.step(now)
        const spot = kind === 'screen' && scene.spot
        const parts = { shot, crop, area, clicks: clicks.at(now), halo: halo.at(now), spot, big: grown(now), look, back, keys: signs.at(now) }
        if (camera) camera.wide = Boolean(parts.big || big.to)
        if (face && !hidden && (!filmed || parts.big)) parts.face = { ...face, shown: camera.shown }
        sample = new VideoSample(paint(parts), { timestamp: time / 1000, duration: 1 / fps })
        await video.add(sample, how.quality && { avc: { quantizer: budget.at(time) } }).catch((error) => {
          hardwareFailed = how.hardwareAcceleration === 'prefer-hardware'
          throw error
        })
      } catch (error) {
        end('error', error)
      } finally {
        sample?.close()
      }
    }

    let drawn = 0
    let busy = false
    let stuck = 0 // looks of the timer below since the encoder got a picture that it has not taken yet
    async function draw() {
      const now = performance.now()
      if (!since || busy || now - drawn < 750 / fps) return
      drawn = now
      busy = true
      try {
        await add(elapsed(now))
      } finally {
        busy = false
        stuck = 0
      }
    }

    // Sound

    audio = new AudioContext({ sampleRate: 48_000 })
    outliveSpeakers(audio)
    const mix = audio.createMediaStreamDestination()
    keep(mix.stream) // while its track lives, so does everything here
    const meter = new AnalyserNode(audio, { fftSize: 512 })
    // Loud music and a voice add up to more than a file can hold; without a limit that crackles.
    // Chromium adds automatic makeup gain after a compressor, which would push loud peaks back into clipping.
    const limit = new DynamicsCompressorNode(audio, { threshold: -3, knee: 0, ratio: 20, attack: 0.003, release: 0.25 })
    limit.connect(new GainNode(audio, { gain: 0.82 })).connect(mix)
    const doors = [] // shut during a pause, or its last moments would be heard after it
    const setDoors = () => {
      for (const { name, door, held } of doors) {
        const open = since && !(name === 'mic' && muted)
        door.gain.cancelScheduledValues(0)
        door.gain.setValueAtTime(open ? 1 : 0, audio.currentTime + (open ? held : 0)) // what comes until then was said before
      }
    }
    const hearFrom = (name, stream, late, level, clear) => {
      const [track] = stream.getAudioTracks()
      if (track?.readyState !== 'live') return missing.add(name) // a Mac that does not allow computer sound gives no error
      track.onended = () => missing.add(name) // unplugged
      const door = new GainNode(audio, { gain: name === 'mic' && muted ? 0 : 1 })
      // With "all", Chromium keeps the voice for 0.17 s (its added_delay_ms), until it knows what the speakers play. See EARLY.
      const held = track.getSettings().echoCancellation === 'all' ? 0.17 : 0
      const delayTime = Math.max(0, late + EARLY - held - (clear?.late ?? 0))
      doors.push({ name, door, held })
      const loud = new GainNode(audio, { gain: level / 100 })
      audio.createMediaStreamSource(stream).connect(door).connect(clear?.first ?? loud)
      clear?.last.connect(loud)
      loud.connect(new DelayNode(audio, { delayTime })).connect(limit)
    }
    // Sound gets here sooner than the picture, so it has to wait (in seconds, measured). A whole screen takes longer to
    // capture than a window, and a face on the screen is filmed, shown and then captured once more.
    // Sound that is too early disturbs people sooner than sound that is too late, so these are a little longer than average.
    const screenLate = ['screen', 'area'].includes(kind) ? 0.07 : 0.03
    const faceLate = (filmed ? 0.21 : 0.09) + (settings.faceBack === 'none' ? 0 : 0.02)
    if (withSound) hearFrom('sound', withSound, screenLate, settings.soundLevel)
    if (mic) {
      hearFrom('mic', mic, camera ? faceLate : screenLate, settings.micLevel, settings.voice ? clearVoice(audio) : undefined)
      audio.createMediaStreamSource(mic).connect(meter)
    }

    let behind = Infinity // what to add to the time stamps of the sound to get our clock
    let next = 0 // where the next piece of sound goes, in seconds
    let inStep = false
    function hear(data) {
      const until = (data.timestamp + data.duration) / 1000
      behind = Math.min(behind, performance.now() - until)
      const at = (elapsed(until + behind) - data.duration / 1000) / 1000 - EARLY
      if (!since) inStep = false
      else if (!inStep || Math.abs(at - next) > 0.1) {
        // At the start, after a pause, or when the clock of the sound card has drifted away from ours.
        inStep = at >= next
        if (inStep) next = at
      }
      const piece = new AudioSample(data)
      if (!inStep) return piece.close()
      piece.setTimestamp(next)
      next += piece.duration
      voice.add(piece).catch((error) => end('error', error)).finally(() => piece.close())
    }

    // When the sound system of the computer goes away, no sound comes any more. The file would wait for it and keep all
    // pictures in memory, so it gets a moment of silence: after 5 seconds, and from then on every second.
    // The library fills the gaps between them.
    let quiet = 5
    function hush() {
      if (!since || elapsed() / 1000 - next < quiet) return
      quiet = 0.5
      if (mic) missing.add('mic')
      if (withSound) missing.add('sound')
      inStep = false
      next = elapsed() / 1000
      const piece = silence(next)
      next += piece.duration
      voice.add(piece).catch((error) => end('error', error)).finally(() => piece.close())
    }

    // File: a fragmented MP4, which stays playable up to its last fragment whatever happens.

    let writing = false // while the disk takes its time, the encoder has to wait as well
    let writeError
    const target = new WritableStream({
      write: (bytes) => {
        writing = true
        return write(bytes)
          .catch((error) => {
            writeError ??= error
            end('disk', error)
            throw error
          })
          .finally(() => (writing = false))
      }
    })
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'fragmented' }), target: new AppendOnlyStreamTarget(target) })
    const { fine, bitrate } = detailOf({ width, height }, settings)
    let hardwareFailed = false
    // The graphics chip does it with a fraction of the work, but not every driver is up to it.
    async function pickEncoder() {
      const processor = { bitrate, hardwareAcceleration: 'prefer-software' }
      const chip = { bitrate, hardwareAcceleration: 'prefer-hardware' }
      // With a bitrate, this one needs a second after each big change until the picture is clean again.
      const exact = { quality: new Quality({ quantizer: fine }), hardwareAcceleration: 'prefer-hardware' }
      if (encoder === 'software') return processor
      for (const way of encoder === 'd3d12' ? [exact, chip] : [chip]) {
        if (!(await canEncodeVideo('avc', { width, height, ...way }))) continue
        const sample = new VideoSample(paint({ shot, crop, look, back }), { timestamp: 0, duration: 1 / fps })
        const trial = works(new VideoSampleSource({ codec: 'avc', ...way }), sample)
        const outcome = await Promise.race([trial, moment(3000)])
        hardwareFailed = outcome === false
        return outcome ? way : processor
      }
      return { bitrate }
    }
    const budget = createBudget(bitrate, fine)
    const voice = new AudioSampleSource({ codec: (await aac) ? 'aac' : 'opus', bitrate: SOUND_BITRATE })
    if (released) return
    if (doors.length) listen(mix.stream.getAudioTracks()[0], hear, 100)
    // At first, sound arrives unevenly. A moment of listening tells how late it really is, see `behind`.
    const [how] = await Promise.all([pickEncoder(), doors.length && moment(250)])
    let begun
    const encoding = new Promise((resolve) => (begun = resolve))
    const onEncodedPacket = ({ byteLength }) => {
      begun()
      budget.spend(byteLength)
    }
    const video = new VideoSampleSource({ codec: 'avc', ...how, keyFrameInterval: 2, onEncodedPacket })
    output.addVideoTrack(video)
    if (doors.length) output.addAudioTrack(voice)

    await ready
    if (released) return
    await output.start()
    await add(0)
    // On a busy computer it can take seconds until the encoder works. What the screen shows meanwhile would be lost,
    // so the clock waits for the first picture. Not for long: some encoders give it out only after more pictures.
    await Promise.race([encoding, moment(1000)])
    if (released) return output.cancel()
    since = drawn = performance.now()
    if (camera) camera.onpicture = () => faceLeads() && draw()
    // A still screen sends no new pictures, so the last one is repeated. One that came too soon gets its turn here.
    repeat = setInterval(() => {
      const now = performance.now()
      // Some drivers stop without a word. Counted in looks, or a computer that slept would seem to be one of them.
      if (busy && !writing && ++stuck === 10 * fps) {
        hardwareFailed = how.hardwareAcceleration === 'prefer-hardware'
        end('error', new Error('the encoder does not answer'))
      }
      const moving = zoom.moving || halo.moving || now - big.at < GROW || clicks.at(now).length || signs.at(now)
      if ((fresh && !big.to) || now - drawn > (moving ? 900 / fps : 100)) draw()
    }, 450 / fps)
    if (doors.length) listening = setInterval(hush, 1000)

    const samples = new Float32Array(meter.fftSize)
    return {
      missing,
      elapsed: () => elapsed(),
      get paused() {
        return !since
      },
      pause() {
        recorded = elapsed()
        since = 0
        setDoors()
      },
      resume() {
        since = performance.now()
        drawn = since + 70 // what was captured during the pause is still on its way
        setDoors()
      },
      get muted() {
        return muted
      },
      mute() {
        muted = !muted
        setDoors()
      },
      get hidden() {
        return hidden
      },
      /** Takes the face out of the video, or puts it back. */
      hide() {
        hidden = !hidden
        big = { from: small, to: small, at: -GROW }
      },
      level() {
        meter.getFloatTimeDomainData(samples)
        return Math.min(1, Math.hypot(...samples) / Math.sqrt(samples.length) / 0.2)
      },
      /** What pointer.js tells. The picture of the screen gets here later than the click, so this waits for it. */
      point({ at: where, clicked, typed, keys }) {
        if (alone || !since) return
        const at = inCrop(where, crop)
        setTimeout(() => {
          if (released) return
          const now = performance.now()
          zoom.point(onStage(at, placeOf(cutOf(shot, crop), { width, height }, settings), { width, height }))
          if (settings.halo) halo.point(at)
          if (!since) return
          if (clicked && at) {
            if (settings.clicks) clicks.add(at.x, at.y, now)
            if (settings.zoom) zoom.click(now)
          }
          if (typed && settings.zoom) zoom.typed(now)
          if (keys) signs.show(keys, now)
        }, screenLate * 1000 - 15)
      },
      get closer() {
        return zoom.closer
      },
      toggleZoom: () => alone || zoom.toggle(performance.now()),
      get big() {
        return big.to === 1 && !alone
      },
      toggleBig() {
        if (hidden || alone) return
        const now = performance.now()
        big = { from: grown(now), to: 1 - big.to, at: now, by: now + 300 }
      },
      /** The graphics chip could not do it: better not to ask it again. */
      get hardwareFailed() {
        return hardwareFailed
      },
      async stop() {
        ended = true
        recorded = elapsed()
        // The last picture, so that the video is as long as the recording. Not after a pause: nobody wants to show that.
        const last = since && recorded - newest > 5 && add(recorded)
        since = 0
        if (camera && !camera.picture) missing.add('face') // from here on the camera may be closed
        await Promise.race([last, moment(2000)]) // an encoder that hangs never takes it
        release() // the lights of the camera and the microphone go off now, not when the file is done
        await output.finalize().catch((error) => {
          writeError ??= error
          console.error(error)
        }) // what was written so far stays usable
        if (writeError) throw writeError
      }
    }
  }

  try {
    signal.throwIfAborted()
    return await Promise.race([prepare(), new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)))])
  } catch (error) {
    release()
    throw error
  }
}
