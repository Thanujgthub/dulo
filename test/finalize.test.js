import { test } from 'node:test'
import assert from 'node:assert/strict'
import files, { copyFile, mkdtemp, open, readFile, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  Conversion, EncodedAudioPacketSource, EncodedPacket, EncodedPacketSink, EncodedVideoPacketSource, FilePathSource, FilePathTarget, Input, MP4, Mp4OutputFormat, Output
} from 'mediabunny'
import { cutVideo, finalize, isVideo, keyTimes, openPart, recover, renameVideo } from '../src/finalize.js'

const fixture = fileURLToPath(new URL('./video.mp4', import.meta.url))

function topLevelBoxes(buffer) {
  const boxes = []
  let offset = 0
  while (offset + 8 <= buffer.length) {
    let size = buffer.readUInt32BE(offset)
    const type = buffer.toString('ascii', offset + 4, offset + 8)
    if (size === 1) size = Number(buffer.readBigUInt64BE(offset + 8))
    else if (size === 0) size = buffer.length - offset
    assert.ok(size >= 8 && offset + size <= buffer.length, `invalid box ${type} of size ${size}`)
    boxes.push({ type, size })
    offset += size
  }
  return boxes
}

async function folder(t, files) {
  const dir = await mkdtemp(path.join(tmpdir(), 'dulo-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  for (const [name, text] of Object.entries(files)) await writeFile(path.join(dir, name), text)
  return dir
}

test('a recording that cannot be rewritten is kept as it is', async (t) => {
  const dir = await folder(t, { 'Dulo 1.part.mp4': 'not a video' })
  const final = await finalize(path.join(dir, 'Dulo 1.part.mp4'))
  assert.equal(final, path.join(dir, 'Dulo 1.mp4'))
  assert.equal(await readFile(final, 'utf8'), 'not a video')
  assert.deepEqual(await readdir(dir), ['Dulo 1.mp4'])
})

test('recover finishes leftovers, drops empty ones and touches nothing else', async (t) => {
  const [one, two, three] = ['10.11.12', '10.11.12 (2)', '10.11.13'].map((time) => `Dulo 2026-12-30 ${time}`)
  const others = { 'holiday.mp4': 'mine', 'holiday.part.mp4': 'small', 'Dulo demo.part.mp4': 'mine too', 'download.part.mp4': 'from a browser'.repeat(100) }
  const dir = await folder(t, { [`${one}.part.mp4`]: 'left by a crash'.repeat(100), [`${two}.part.mp4`]: '', [`${three}.part.mp4`]: 'only the head', ...others })
  assert.deepEqual(await recover(dir), [path.join(dir, `${one}.mp4`)])
  assert.deepEqual((await readdir(dir)).sort(), [`${one}.mp4`, ...Object.keys(others)].sort())
  for (const [name, text] of Object.entries(others)) assert.equal(await readFile(path.join(dir, name), 'utf8'), text)
})

test('recover finds the file that a recording was written to', async (t) => {
  const dir = await folder(t, {})
  const parts = [await openPart(dir), await openPart(dir)] // two in one second have a number
  for (const { file } of parts) {
    await file.write('left by a crash'.repeat(100))
    await file.close()
  }
  assert.equal((await recover(dir)).length, 2)
  assert.ok((await readdir(dir)).every(isVideo))
})

test('a video is finished, and there only once, when another program holds what it was made from', async (t) => {
  const dir = await folder(t, {})
  const part = path.join(dir, 'Dulo 2026-12-30 10.11.12.part.mp4')
  await copyFile(fixture, part)
  const held = t.mock.method(files, 'rm', async () => { throw Object.assign(new Error('busy'), { code: 'EBUSY' }) })
  syncBuiltinESMExports()
  const free = () => (held.mock.restore(), syncBuiltinESMExports())
  t.after(free)
  const final = await finalize(part)
  assert.ok(held.mock.callCount())
  assert.equal(final, path.join(dir, 'Dulo 2026-12-30 10.11.12.mp4'))
  assert.equal((await readdir(dir)).length, 2)
  free()
  assert.deepEqual(await recover(dir), [])
  assert.deepEqual(await readdir(dir), [path.basename(final)])

  // An hour later the clock went back an hour: another recording, with the same name and length.
  await copyFile(fixture, part)
  const hence = new Date(Date.now() + 3_600_000)
  await utimes(part, hence, hence)
  assert.deepEqual(await recover(dir), [path.join(dir, 'Dulo 2026-12-30 10.11.12 (2).mp4')])
  assert.equal((await readdir(dir)).length, 2)
})

test('recover copes with a folder that is not there', async () => {
  assert.deepEqual(await recover(path.join(tmpdir(), 'dulo-no-such-folder')), [])
})

test('finalize rewrites a fragmented MP4 into a fast-start MP4 with moov before mdat and no free-box bloat', async (t) => {
  const dir = await folder(t, {})
  const part = path.join(dir, 'Dulo test.part.mp4')
  const input = new Input({ source: new FilePathSource(fixture), formats: [MP4] })
  try {
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'fragmented' }), target: new FilePathTarget(part) })
    const conversion = await Conversion.init({ input, output })
    assert.equal(conversion.isValid, true)
    await conversion.execute()
  } finally {
    input.dispose()
  }

  const fragmentedTypes = topLevelBoxes(await readFile(part)).map((box) => box.type)
  assert.ok(fragmentedTypes.includes('moof'), `expected fragmented input to contain moof, got ${fragmentedTypes.join(', ')}`)

  const final = await finalize(part)
  assert.equal(final, path.join(dir, 'Dulo test.mp4'))
  assert.deepEqual(await readdir(dir), ['Dulo test.mp4'])

  const boxes = topLevelBoxes(await readFile(final))
  const types = boxes.map((box) => box.type)
  assert.ok(!types.includes('moof'), `expected no moof box after finalize, got ${types.join(', ')}`)
  assert.ok(types.includes('moov'), `expected moov box, got ${types.join(', ')}`)
  assert.ok(types.includes('mdat'), `expected mdat box, got ${types.join(', ')}`)
  assert.ok(types.indexOf('moov') < types.indexOf('mdat'), `expected moov before mdat, got ${types.join(', ')}`)

  const freeSize = boxes.filter((box) => box.type === 'free').reduce((sum, box) => sum + box.size, 0)
  assert.ok(freeSize <= 64, `expected free-box size <= 64, got ${freeSize}`)
})

async function fileBoxes(file) {
  const handle = await open(file, 'r')
  const boxes = []
  try {
    const { size: total } = await handle.stat()
    const head = Buffer.alloc(16)
    let offset = 0
    while (offset + 8 <= total) {
      await handle.read(head, 0, Math.min(16, total - offset), offset)
      let size = head.readUInt32BE(0)
      const type = head.toString('ascii', 4, 8)
      if (size === 1) size = Number(head.readBigUInt64BE(8))
      else if (size === 0) size = total - offset
      assert.ok(size >= 8 && offset + size <= total, `invalid box ${type} of size ${size}`)
      boxes.push({ type, size, offset })
      offset += size
    }
  } finally {
    await handle.close()
  }
  return boxes
}

function readElst(buffer) {
  const entries = []
  const scan = (start, end) => {
    let off = start
    while (off + 8 <= end) {
      let size = buffer.readUInt32BE(off)
      const type = buffer.toString('ascii', off + 4, off + 8)
      const hdr = size === 1 ? 16 : 8
      if (size === 1) size = Number(buffer.readBigUInt64BE(off + 8))
      else if (size === 0) size = end - off
      if (['moov', 'trak', 'edts'].includes(type)) scan(off + hdr, off + size)
      if (type === 'elst') {
        const ver = buffer[off + hdr]
        const count = buffer.readUInt32BE(off + hdr + 4)
        let p = off + hdr + 8
        for (let i = 0; i < count; i++) {
          const duration = ver === 1 ? Number(buffer.readBigUInt64BE(p)) : buffer.readUInt32BE(p)
          p += ver === 1 ? 8 : 4
          const mediaTime = ver === 1 ? Number(buffer.readBigInt64BE(p)) : buffer.readInt32BE(p)
          p += ver === 1 ? 8 : 4
          p += 4
          entries.push({ duration, mediaTime })
        }
      }
      off += size
    }
  }
  scan(0, buffer.length)
  return entries
}

async function probe(file) {
  const input = new Input({ source: new FilePathSource(file), formats: [MP4] })
  try {
    const duration = await input.computeDuration()
    const tracks = await input.getTracks()
    const byType = {}
    for (const track of tracks) {
      byType[track.type] = { first: await track.getFirstTimestamp(), duration: await track.computeDuration() }
    }
    return { duration, tracks: byType }
  } finally {
    input.dispose()
  }
}

test('renameVideo cleans names, keeps capital-only renames, and rejects empty or taken names', async (t) => {
  const dir = await folder(t, { 'Demo.mp4': 'one', 'Other.mp4': 'two' })
  const demo = path.join(dir, 'Demo.mp4')

  for (const bad of ['', '   ', '...', '\\\\/:*?"<>|', '\x00\x1f\x7f', '.part', 'CON', 'nul', 'COM1', 'lpt9', 'con.clip']) {
    await assert.rejects(() => renameVideo(demo, bad), { message: 'Give the video a name first.' })
  }

  await assert.rejects(() => renameVideo(demo, 'other'), { message: 'Another video has this name already.' })
  await assert.rejects(() => renameVideo(demo, 'Other'), { message: 'Another video has this name already.' })

  // Capital-only change of its own name works
  const upper = await renameVideo(demo, 'DEMO')
  assert.equal(upper, path.join(dir, 'DEMO.mp4'))
  assert.equal(await readFile(upper, 'utf8'), 'one')

  // Strips disallowed characters, leading/trailing dots, trailing spaces, .part, and limits to 120 chars
  const cleaned = await renameVideo(upper, ' ..a/b\\c:d*e?f"g<h>i|j\x01k.part.  ')
  assert.equal(path.basename(cleaned), 'abcdefghijk.mp4')
  assert.equal(isVideo(path.basename(cleaned)), true)

  const long = await renameVideo(cleaned, 'x'.repeat(140))
  assert.equal(path.basename(long), `${'x'.repeat(120)}.mp4`)
  assert.equal(isVideo(path.basename(long)), true)
})

test('keyTimes lists key frames and cutVideo cuts middle, start, and end with sync and fast-start', async (t) => {
  const dir = await folder(t, {})
  const src = path.join(dir, 'Clip.mp4')
  await copyFile(fixture, src)
  const before = await stat(src)

  assert.deepEqual(await keyTimes(src), [0, 2, 4, 6, 8, 10, 12, 14, 16, 18])

  await assert.rejects(() => cutVideo(src, 1, 1.49), { message: 'Choose a longer part.' })
  await assert.rejects(() => cutVideo(src, 5, 3), { message: 'Choose a longer part.' })
  await assert.rejects(() => cutVideo(src, 19.6, 22), { message: 'Choose a longer part.' })

  // From between the key frames 2 and 4: starts at 4
  const mid = await cutVideo(src, 3, 9.5)
  assert.equal(mid, path.join(dir, 'Clip (cut).mp4'))
  const midInfo = await probe(mid)
  assert.ok(Math.abs(midInfo.duration - 5.5) <= 0.1, `expected ~5.5s, got ${midInfo.duration}`)
  assert.equal(midInfo.tracks.video.first, 0)
  assert.ok(Math.abs(midInfo.tracks.video.duration - 5.5) <= 0.1)
  assert.ok(Math.abs(midInfo.tracks.audio.duration - 5.5) <= 0.1)

  const midBoxes = (await fileBoxes(mid)).map((box) => box.type)
  assert.ok(midBoxes.indexOf('moov') < midBoxes.indexOf('mdat'))
  assert.deepEqual(await keyTimes(mid), [0, 2, 4])

  // Start and end cuts + numbered names
  const atStart = await cutVideo(src, 0, 3.5)
  assert.equal(atStart, path.join(dir, 'Clip (cut 2).mp4'))
  const startInfo = await probe(atStart)
  assert.ok(Math.abs(startInfo.duration - 3.5) <= 0.1, `expected ~3.5s, got ${startInfo.duration}`)

  const atEnd = await cutVideo(src, 15.5, 20)
  assert.equal(atEnd, path.join(dir, 'Clip (cut 3).mp4'))
  const endInfo = await probe(atEnd)
  assert.ok(Math.abs(endInfo.duration - 4) <= 0.1, `expected ~4s, got ${endInfo.duration}`)

  // Original file is untouched
  const after = await stat(src)
  assert.equal(after.size, before.size)
  assert.equal(after.mtimeMs, before.mtimeMs)
})

const packetsOf = async (file) => {
  const input = new Input({ source: new FilePathSource(file), formats: [MP4] })
  const found = {}
  for (const track of await input.getTracks()) {
    found[track.type] = []
    for await (const packet of new EncodedPacketSink(track).packets()) found[track.type].push(packet)
  }
  input.dispose()
  return found
}

// The same pictures without any that come later than one they are shown before.
async function inOrder(from, to) {
  const { video, audio } = await packetsOf(from)
  const input = new Input({ source: new FilePathSource(from), formats: [MP4] })
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new FilePathTarget(to) })
  const tracks = [[new EncodedVideoPacketSource('avc'), video, await input.getPrimaryVideoTrack()], [new EncodedAudioPacketSource('aac'), audio, await input.getPrimaryAudioTrack()]]
  output.addVideoTrack(tracks[0][0])
  output.addAudioTrack(tracks[1][0])
  await output.start()
  for (const [source, packets, track] of tracks) {
    const times = packets.map(({ timestamp }) => timestamp).sort((a, b) => a - b)
    const meta = { decoderConfig: await track.getDecoderConfig() }
    for (const [i, packet] of packets.entries()) await source.add(packet.clone({ timestamp: times[i] }), meta)
    source.close()
  }
  await output.finalize()
  input.dispose()
}

test('a cut video has no picture and no sound from outside the part, not even a hidden one', async (t) => {
  const dir = await folder(t, {})
  const reordered = path.join(dir, 'Reordered.mp4')
  const straight = path.join(dir, 'Straight.mp4')
  await copyFile(fixture, reordered)
  await inOrder(fixture, straight)
  const mixed = ({ video }) => video.some(({ timestamp }, i) => i && timestamp < video[i - 1].timestamp)
  assert.deepEqual([mixed(await packetsOf(reordered)), mixed(await packetsOf(straight))], [true, false])

  for (const source of [reordered, straight]) {
    const all = await packetsOf(source)
    // In the middle of a second, on a key frame, between two pictures, and at both ends.
    for (const [from, to] of [[3, 9.5], [4, 10], [4, 9.517], [3.999, 9.05], [0, 3.5], [16, 20]]) {
      const cut = await cutVideo(source, from, to)
      const what = `${path.basename(source)} from ${from} to ${to}`
      const bytes = await readFile(cut)
      const kept = await packetsOf(cut)
      const start = (await keyTimes(source)).find((time) => time >= from)
      for (const type of ['video', 'audio']) {
        const has = ({ data }) => bytes.includes(data)
        // A packet of sound also holds the beginning of what the next one plays.
        const reach = ({ timestamp, duration }) => timestamp + (type === 'audio' ? 2 * duration : 0)
        const outside = all[type].filter((packet) => packet.timestamp < start || packet.timestamp >= to || reach(packet) > to + 1e-6)
        assert.ok(outside.length && !outside.some(has), `${what}: ${type} from outside is in the file`)
        const inside = all[type].filter((packet) => !outside.includes(packet)).length
        assert.ok(kept[type].length <= inside && kept[type].length >= inside - 4, `${what}: ${kept[type].length} of ${inside} packets of ${type}`)
        assert.ok(kept[type].every(({ timestamp, duration }) => timestamp >= 0 && timestamp + duration <= to - start + 1e-3), what)
      }
      assert.equal(kept.video[0].type, 'key')
      assert.ok(readElst(bytes).every(({ mediaTime }) => mediaTime <= 0), `${what}: an edit list hides something`)
    }
  }
})

test('cutVideo handles video without sound and cleans up failed temporary files', async (t) => {
  const dir = await folder(t, {})
  const mute = path.join(dir, 'Silent.mp4')
  const input = new Input({ source: new FilePathSource(fixture), formats: [MP4] })
  try {
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new FilePathTarget(mute) })
    const conversion = await Conversion.init({ input, output, audio: { discard: true }, copy: { mode: 'forced' } })
    assert.equal(conversion.isValid, true)
    await conversion.execute()
  } finally {
    input.dispose()
  }

  const cut = await cutVideo(mute, 2, 6.5)
  assert.equal(cut, path.join(dir, 'Silent (cut).mp4'))
  const info = await probe(cut)
  assert.ok(Math.abs(info.duration - 4.5) <= 0.1)
  assert.equal(info.tracks.audio, undefined)
  assert.ok(info.tracks.video)

  // Truncate mdat so execute() fails mid-write and verify no .tmp file remains
  const broken = path.join(dir, 'Broken.mp4')
  const bytes = await readFile(mute)
  const mdat = (await fileBoxes(mute)).find((box) => box.type === 'mdat')
  await writeFile(broken, bytes.subarray(0, mdat.offset + 32))
  await assert.rejects(() => cutVideo(broken, 1, 5))
  assert.ok(!(await readdir(dir)).some((name) => name.endsWith('.tmp')))
})

test('cutVideo uses fastStart reserve above 64 MiB and keeps moov before mdat', async (t) => {
  const dir = await folder(t, {})
  const big = path.join(dir, 'Large.mp4')
  const input = new Input({ source: new FilePathSource(fixture), formats: [MP4] })
  const track = await input.getPrimaryVideoTrack()
  const decoderConfig = await track.getDecoderConfig()
  const packets = []
  for await (const packet of new EncodedPacketSink(track).packets()) packets.push(packet)
  input.dispose()

  // Pad key frames with H.264 filler NALUs (type 12) to exceed 64 MiB quickly without re-encoding
  const fillerSize = 2_300_000
  const filler = new Uint8Array(4 + fillerSize)
  new DataView(filler.buffer).setUint32(0, fillerSize)
  filler[4] = 12
  filler.fill(0xff, 5, filler.length - 1)
  filler[filler.length - 1] = 0x80

  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'reserve' }), target: new FilePathTarget(big) })
  const source = new EncodedVideoPacketSource('avc')
  output.addVideoTrack(source, { maximumPacketCount: packets.length * 3 })
  await output.start()
  let first = true
  for (let rep = 0; rep < 3; rep++) {
    for (const packet of packets) {
      let data = packet.data
      if (packet.type === 'key') {
        data = new Uint8Array(packet.data.byteLength + filler.byteLength)
        data.set(packet.data, 0)
        data.set(filler, packet.data.byteLength)
      }
      await source.add(new EncodedPacket(data, packet.type, rep * 20 + packet.timestamp, packet.duration), first ? { decoderConfig } : undefined)
      first = false
    }
  }
  source.close()
  await output.finalize()
  assert.ok((await stat(big)).size > 64 * 1024 * 1024)

  const cut = await cutVideo(big, 2, 7.5)
  assert.equal(cut, path.join(dir, 'Large (cut).mp4'))
  const boxes = await fileBoxes(cut)
  const types = boxes.map((box) => box.type)
  assert.ok(types.indexOf('moov') < types.indexOf('mdat'))
  assert.ok(types.includes('free'), `expected reserve fastStart free box, got ${types.join(', ')}`)
  const info = await probe(cut)
  assert.ok(Math.abs(info.duration - 5.5) <= 0.1, `expected ~5.5s, got ${info.duration}`)
})
