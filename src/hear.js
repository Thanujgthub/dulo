// The microphone for the level bars. It is not the one of the recording, which recorder.js opens itself.
import { blocks, openMicrophone, outliveSpeakers } from './devices.js'

const TROUBLE = {
  missing: 'No microphone found. Plug one in, then Dulo tries again.',
  busy: 'Dulo can’t open the microphone. Close other apps that use it.',
  blocked: blocks('microphone'),
  unplugged: 'The microphone was unplugged. Plug it in again.'
}
const CODES = { NotFoundError: 'missing', OverconstrainedError: 'missing', NotAllowedError: 'blocked', SecurityError: 'blocked' }

export function openEar({ id, noise, auto }) {
  const samples = new Float32Array(512)
  let stream
  let audio
  let meter
  let opening = false
  let again = false // something changed while it was opening
  let closed = false

  const ear = {
    id,
    noise,
    auto,
    trouble: undefined,
    ontrouble: undefined,
    level() {
      if (!meter) return 0
      meter.getFloatTimeDomainData(samples)
      return Math.min(1, Math.hypot(...samples) / Math.sqrt(samples.length) / 0.2)
    },
    close() {
      closed = true
      navigator.mediaDevices.removeEventListener('devicechange', retry)
      removeEventListener('focus', retry)
      drop()
    }
  }

  function tell(code) {
    if (ear.trouble?.code === code) return
    ear.trouble = code && { code, text: TROUBLE[code] }
    ear.ontrouble?.()
  }

  function drop() {
    stream?.getTracks().forEach((track) => track.stop())
    audio?.close()
    stream = audio = meter = undefined
  }

  async function open() {
    if (opening) return void (again = true)
    opening = true
    try {
      const got = await openMicrophone(id, noise, auto)
      if (closed) return got.getTracks().forEach((track) => track.stop())
      drop()
      stream = got
      audio = new AudioContext()
      outliveSpeakers(audio)
      meter = new AnalyserNode(audio, { fftSize: samples.length })
      audio.createMediaStreamSource(stream).connect(meter)
      audio.resume()
      stream.getAudioTracks()[0].onended = () => {
        drop()
        tell('unplugged')
        open() // another microphone may be there
      }
      tell()
    } catch (error) {
      drop()
      const code = CODES[error.name] ?? 'busy'
      if (!closed) tell(code === 'missing' && ear.trouble?.code === 'unplugged' ? 'unplugged' : code)
    } finally {
      opening = false
      if (again && !closed) {
        again = false
        retry()
      }
    }
  }

  // Also when the chosen one is back while another one had to stand in for it.
  async function retry() {
    if (stream) {
      if (!id || stream.getAudioTracks()[0].getSettings().deviceId === id) return
      const devices = await navigator.mediaDevices.enumerateDevices()
      if (closed || !devices.some((device) => device.kind === 'audioinput' && device.deviceId === id)) return
    }
    open()
  }

  navigator.mediaDevices.addEventListener('devicechange', retry)
  addEventListener('focus', retry) // after another app let go of it, or after the system settings
  open()
  return ear
}
