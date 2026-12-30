// The files of videos: one that grows while Dulo records, the normal MP4 it becomes, and all in the folder.
import { randomUUID } from 'node:crypto'
import { lstat, mkdir, open, readdir, rename, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { Conversion, EncodedPacketSink, FilePathSource, FilePathTarget, Input, MP4, Mp4OutputFormat, Output } from 'mediabunny'

const PART = '.part.mp4'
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

async function countRange(track, start, end) {
  const sink = new EncodedPacketSink(track)
  const preRoll = track.isAudioTrack() ? (await track.getPreRollDuration()) ?? 0 : 0
  const first = (await sink.getKeyPacket(Math.max(0, start - preRoll), { verifyKeyPackets: true }))
    ?? (await sink.getFirstKeyPacket({ verifyKeyPackets: true }))
  if (!first) return 0
  let count = 0
  let tail = 0
  for await (const packet of sink.packets(first, undefined, { metadataOnly: true })) {
    count++
    if (packet.timestamp >= end && ++tail > 8) break
  }
  return count + 8
}

// A recording in progress is a fragmented MP4: it survives a crash, but some apps refuse it.
// This copies it, without re-encoding, into a normal MP4 with the index at the front.
async function rewrite(from, to, trim) {
  const { size } = await stat(from)
  const inMemory = size <= IN_MEMORY_LIMIT
  const input = read(from)
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: inMemory ? 'in-memory' : 'reserve' }),
    target: new FilePathTarget(to)
  })
  try {
    // Room for the index is reserved up front for large files. The library's own guess is far too low for a fragmented file.
    const counted = async (track) => ({
      maximumPacketCount: trim ? await countRange(track, trim.start, trim.end) : (await track.computePacketStats()).packetCount
    })
    const conversion = await Conversion.init({
      input,
      output,
      ...(trim && { trim, copy: { mode: 'forced' } }),
      ...(inMemory ? {} : { video: counted, audio: counted })
    })
    if (!conversion.isValid || conversion.discardedTracks.length) throw new Error('a track would be lost')
    await conversion.execute()
  } finally {
    if (output.state !== 'finalized') await output.cancel()
    input.dispose()
  }
  // The original is deleted next, so make sure the copy is complete and really on the disk.
  const expected = trim ? trim.end - trim.start : await seconds(from)
  if (Math.abs((await seconds(to)) - expected) > 1) throw new Error('the copy has a different length')
  const file = await open(to, 'r+')
  await file.sync().finally(() => file.close())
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

/** Seconds of all key frames in the video. */
export async function keyTimes(file) {
  const input = read(file)
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track) return []
    const sink = new EncodedPacketSink(track)
    const times = []
    let packet = await sink.getFirstKeyPacket({ metadataOnly: true })
    while (packet) {
      if (packet.timestamp >= 0) times.push(packet.timestamp)
      packet = await sink.getNextKeyPacket(packet, { metadataOnly: true })
    }
    return times.sort((a, b) => a - b)
  } finally {
    input.dispose()
  }
}

/** Saves a shorter copy of a finished video from `from` to `to` seconds beside it, without re-encoding. */
export async function cutVideo(file, from, to) {
  const start = Number(from)
  const end = Number(to)
  if (!Number.isFinite(start) || !Number.isFinite(end)) throw new Error('Choose a longer part.')
  const total = await seconds(file)
  const clampedStart = Math.max(0, start)
  const clampedEnd = Math.min(total, end)
  if (clampedEnd - clampedStart < 0.5 - 1e-6) throw new Error('Choose a longer part.')
  const target = await freeCutTarget(file)
  const copy = `${target}.${randomUUID()}.tmp`
  try {
    await rewrite(file, copy, { start: clampedStart, end: clampedEnd })
    await move(copy, target)
    return target
  } catch (error) {
    await rm(copy, { force: true, maxRetries: 10, retryDelay: 100 })
    throw error
  }
}

export async function finalize(part) {
  const final = await freeTarget(part)
  const copy = `${final}.${randomUUID()}.tmp`
  try {
    await rewrite(part, copy)
    await move(copy, final)
  } catch (error) {
    console.error('Kept the recording as it was written:', error)
    await rm(copy, { force: true, maxRetries: 10, retryDelay: 100 })
    await move(part, final)
  }
  await rm(part, { force: true, maxRetries: 10, retryDelay: 100 })
  return final
}

export async function recover(folder) {
  const names = await readdir(folder).catch(() => [])
  const saved = []
  for (const name of names.filter((name) => name.endsWith(PART))) {
    const part = path.join(folder, name)
    try {
      // The first piece comes after two seconds. Before that there are only 28 bytes, and nothing that could be played.
      const info = await lstat(part)
      if (!info.isFile()) continue
      if (info.size > 1000) saved.push(await finalize(part))
      else await rm(part)
    } catch (error) {
      console.error(`Could not rescue ${name}:`, error) // the others still can
    }
  }
  return saved
}
