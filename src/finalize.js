// The files of videos: one that grows while Dulo records, the normal MP4 it becomes, and all in the folder.
import { randomUUID } from 'node:crypto'
import { lstat, mkdir, open, readdir, rename, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import {
  Conversion, EncodedAudioPacketSource, EncodedPacketSink, EncodedVideoPacketSource, FilePathSource, FilePathTarget, Input, MP4, Mp4OutputFormat, Output
} from 'mediabunny'

const PART = '.part.mp4'
const OURS = /^Dulo \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d( \(\d+\))?\.part\.mp4$/ // what openPart() makes
const IN_MEMORY_LIMIT = 64 * 1024 * 1024
const BAD_CHARS = /[\\/:*?"<>|\x00-\x1f\x7f]/g
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i

const stamp = () => {
  const now = new Date()
  return new Date(now - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 19).replace('T', ' ').replaceAll(':', '.')
}

/** Makes the file for a recording in progress. Answers { part, file }: its path, and the file, open for writing. */
export async function openPart(folder) {
  const stem = path.join(folder, `Dulo ${stamp()}`)
  await mkdir(folder, { recursive: true })
  for (let n = 1; ; n++) {
    const part = `${stem}${n > 1 ? ` (${n})` : ''}${PART}`
    try {
      return { part, file: await open(part, 'wx') }
    } catch (error) {
      if (error.code !== 'EEXIST') throw error // two in one second
    }
  }
}

// A Mac adds files like ._name.mp4 to some disks.
export const isVideo = (name) => name.endsWith('.mp4') && !name.endsWith(PART) && !name.startsWith('.')

export async function aboutVideo(file) {
  const info = await lstat(file)
  if (!info.isFile()) throw new Error('This is not one of your videos.')
  return { name: path.basename(file), url: pathToFileURL(file).href, size: info.size, time: info.mtimeMs }
}

/** The finished videos in a folder, newest first. */
export async function listVideos(folder) {
  const names = (await readdir(folder)).filter(isVideo)
  const found = await Promise.all(names.map((name) => aboutVideo(path.join(folder, name)).catch(() => {}))) // some may just be gone
  return found.filter(Boolean).sort((one, other) => other.time - one.time)
}

const read = (file) => new Input({ source: new FilePathSource(file), formats: [MP4] })

async function seconds(file) {
  const input = read(file)
  try {
    return await input.computeDuration()
  } finally {
    input.dispose()
  }
}

const exists = (file) => stat(file).then(() => true, () => false)

const inMemory = async (file) => (await stat(file)).size <= IN_MEMORY_LIMIT

const newFile = (file, small) =>
  new Output({ format: new Mp4OutputFormat({ fastStart: small ? 'in-memory' : 'reserve' }), target: new FilePathTarget(file) })

/** Makes sure that a copy is complete and really on the disk, because the original may be deleted next. */
async function check(copy, expected) {
  if (Math.abs((await seconds(copy)) - expected) > 1) throw new Error('the copy has a different length')
  const file = await open(copy, 'r+')
  await file.sync().finally(() => file.close())
}

// A recording in progress is a fragmented MP4: it survives a crash, but some apps refuse it.
// This copies it, without re-encoding, into a normal MP4 with the index at the front.
async function rewrite(from, to) {
  const small = await inMemory(from)
  const input = read(from)
  const output = newFile(to, small)
  try {
    // Room for the index is reserved up front for large files. The library's own guess is far too low for a fragmented file.
    const counted = async (track) => ({ maximumPacketCount: (await track.computePacketStats()).packetCount })
    const conversion = await Conversion.init({ input, output, ...(small ? {} : { video: counted, audio: counted }) })
    if (!conversion.isValid || conversion.discardedTracks.length) throw new Error('a track would be lost')
    await conversion.execute()
  } finally {
    if (output.state !== 'finalized') await output.cancel()
    input.dispose()
  }
  await check(to, await seconds(from))
}

/** What of a track can be shown and heard from `start`, a key frame, to `end` without anything from outside. */
async function* packetsIn(track, start, end, options) {
  const sink = new EncodedPacketSink(track)
  const first = (await sink.getPacket(start, options)) ?? (await sink.getFirstPacket(options))
  if (!first) return
  // A packet of sound also holds some of what the next one plays.
  const reach = track.isAudioTrack() ? 2 : 0
  for await (const packet of sink.packets(first, undefined, options)) {
    // A picture that others are made from comes before them. So with the first one that is too late, all that need it stay out too.
    if (packet.timestamp >= end || packet.timestamp + reach * packet.duration > end) return
    if (packet.timestamp >= start) yield packet
  }
}

// Copies a part without re-encoding. Players would skip what an edit list hides, but whoever gets the file could still see it.
// So nothing from outside the part goes in at all.
async function copyPart(from, to, start, end) {
  const small = await inMemory(from)
  const input = read(from)
  const output = newFile(to, small)
  try {
    const lanes = []
    for (const track of await input.getTracks()) {
      const codec = await track.getCodec()
      const video = track.isVideoTrack()
      if (!codec || !(video || track.isAudioTrack())) throw new Error('a track would be lost')
      let room = {}
      if (!small) {
        let maximumPacketCount = 0
        for await (const _packet of packetsIn(track, start, end, { metadataOnly: true })) maximumPacketCount++
        room = { maximumPacketCount }
      }
      const source = video ? new EncodedVideoPacketSource(codec) : new EncodedAudioPacketSource(codec)
      if (video) output.addVideoTrack(source, { ...room, rotation: await track.getRotation() })
      else output.addAudioTrack(source, room)
      const packets = packetsIn(track, start, end)
      lanes.push({ source, packets, meta: { decoderConfig: await track.getDecoderConfig() }, next: (await packets.next()).value })
    }
    await output.start()
    // The earliest one first, or the library would keep all of one track in memory.
    for (let lane; (lane = lanes.filter(({ next }) => next).sort((a, b) => a.next.timestamp - b.next.timestamp)[0]); ) {
      const { source, packets, meta, next } = lane
      await source.add(next.clone({ timestamp: next.timestamp - start, duration: Math.min(next.duration, end - next.timestamp) }), meta)
      lane.next = (await packets.next()).value
    }
    await output.finalize()
  } finally {
    if (output.state !== 'finalized') await output.cancel()
    input.dispose()
  }
  await check(to, end - start)
}

// Windows refuses while a virus scanner or a sync tool looks into the new file, which takes them a moment.
async function move(from, to) {
  for (let tries = 1; ; tries++) {
    try {
      return await rename(from, to)
    } catch (error) {
      if (tries === 20) throw error
      await sleep(250)
    }
  }
}

const drop = (file) => rm(file, { force: true, maxRetries: 10, retryDelay: 100 })

async function freeTarget(part) {
  const stem = part.slice(0, -PART.length)
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? `${stem}.mp4` : `${stem} (${n}).mp4`
    if (!(await exists(candidate))) return candidate
  }
}

async function freeCutTarget(file) {
  const stem = file.replace(/\.mp4$/i, '')
  for (let n = 1; ; n++) {
    const candidate = `${stem} (cut${n > 1 ? ` ${n}` : ''}).mp4`
    if (!(await exists(candidate)) && !(await exists(candidate + '.tmp'))) return candidate
  }
}

function cleanName(raw) {
  let stem = String(raw ?? '').replace(BAD_CHARS, '')
  const trim = () => {
    let prev
    do {
      prev = stem
      stem = stem.replace(/[. ]+$/g, '').replace(/\.part$/i, '').replace(/^[. ]+/g, '')
    } while (stem !== prev)
  }
  trim()
  stem = Array.from(stem).slice(0, 120).join('')
  trim()
  if (!stem || RESERVED.test(stem)) return ''
  const name = `${stem}.mp4`
  return isVideo(name) ? name : ''
}

/** Gives a finished video another name in the same folder and answers the new path. */
export async function renameVideo(file, to) {
  const next = cleanName(to)
  if (!next) throw new Error('Give the video a name first.')
  await stat(file)
  const dir = path.dirname(file)
  const current = path.basename(file)
  if (next === current) return file
  const entries = await readdir(dir)
  const exact = entries.includes(current)
  const taken = entries.some((name) => {
    if (name.toLowerCase() !== next.toLowerCase()) return false
    return exact ? name !== current : name.toLowerCase() !== current.toLowerCase()
  })
  if (taken) throw new Error('Another video has this name already.')
  const target = path.join(dir, next)
  await move(file, target)
  return target
}

/** Seconds of all key frames in the video: only there a cut can start. */
export async function keyTimes(file) {
  const input = read(file)
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track) return []
    const sink = new EncodedPacketSink(track)
    const times = []
    const really = { verifyKeyPackets: true }
    let packet = await sink.getFirstKeyPacket(really)
    while (packet) {
      if (packet.timestamp >= 0) times.push(packet.timestamp)
      packet = await sink.getNextKeyPacket(packet, really)
    }
    return times.sort((a, b) => a - b)
  } finally {
    input.dispose()
  }
}

/**
 * Saves a shorter copy of a finished video from `from` to `to` seconds beside it, without re-encoding and without anything from
 * outside. It starts on the first of the keyTimes() from `from` on.
 */
export async function cutVideo(file, from, to) {
  if (!Number.isFinite(Number(from)) || !Number.isFinite(Number(to))) throw new Error('Choose a longer part.')
  const start = (await keyTimes(file)).find((time) => time >= Number(from))
  const end = Math.min(await seconds(file), Number(to))
  if (!(end - start >= 0.5 - 1e-6)) throw new Error('Choose a longer part.')
  const target = await freeCutTarget(file)
  const copy = `${target}.${randomUUID()}.tmp`
  try {
    await copyPart(file, copy, start, end)
    await move(copy, target)
    return target
  } catch (error) {
    await drop(copy)
    throw error
  }
}

export async function finalize(part) {
  const final = await freeTarget(part)
  const copy = `${final}.${randomUUID()}.tmp`
  const stuck = (error) => console.error('An unfinished file is still there:', error) // held by another program: the video is fine
  try {
    await rewrite(part, copy)
    await move(copy, final)
  } catch (error) {
    console.error('Kept the recording as it was written:', error)
    await drop(copy).catch(stuck)
    await move(part, final)
  }
  await drop(part).catch(stuck)
  return final
}

/** Whether finalize() made the video of this recording already, and only could not delete what it was made from. */
async function isFinished(part) {
  const final = `${part.slice(0, -PART.length)}.mp4`
  try {
    // After the clock went back an hour, another recording can have the same name. Its video is older than this file.
    const [written, made] = await Promise.all([stat(part), stat(final)])
    return made.mtimeMs >= written.mtimeMs && Math.abs((await seconds(part)) - (await seconds(final))) <= 1
  } catch {
    return false
  }
}

export async function recover(folder) {
  const names = await readdir(folder).catch(() => [])
  const saved = []
  for (const name of names.filter((name) => OURS.test(name))) {
    const part = path.join(folder, name)
    try {
      // The first piece comes after two seconds. Before that there are only 28 bytes, and nothing that could be played.
      const info = await lstat(part)
      if (!info.isFile()) continue
      if (info.size > 1000 && !(await isFinished(part))) saved.push(await finalize(part))
      else await drop(part)
    } catch (error) {
      console.error(`Could not rescue ${name}:`, error) // the others still can
    }
  }
  return saved
}
