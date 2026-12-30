import { test } from 'node:test'
import assert from 'node:assert/strict'
import { copyFile, mkdtemp, open, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  Conversion, EncodedPacket, EncodedPacketSink, EncodedVideoPacketSource, FilePathSource, FilePathTarget, Input, MP4, Mp4OutputFormat, Output
} from 'mediabunny'
import { cutVideo, finalize, isVideo, keyTimes, recover, renameVideo } from '../src/finalize.js'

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
  const dir = await folder(t, { 'Dulo 1.part.mp4': 'left by a crash'.repeat(100), 'Dulo 2.part.mp4': '', 'Dulo 3.part.mp4': 'only the head', 'holiday.mp4': 'mine' })
  assert.deepEqual(await recover(dir), [path.join(dir, 'Dulo 1.mp4')])
  assert.deepEqual((await readdir(dir)).sort(), ['Dulo 1.mp4', 'holiday.mp4'])
  assert.equal(await readFile(path.join(dir, 'holiday.mp4'), 'utf8'), 'mine')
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

  // Middle cut starting between key frames 2 and 4
  const mid = await cutVideo(src, 3, 9.5)
  assert.equal(mid, path.join(dir, 'Clip (cut).mp4'))
  const midInfo = await probe(mid)
  assert.ok(Math.abs(midInfo.duration - 6.5) <= 0.1, `expected ~6.5s, got ${midInfo.duration}`)
  assert.equal(midInfo.tracks.video.first, -1)
  assert.ok(Math.abs(midInfo.tracks.video.duration - 6.5) <= 0.1)
  assert.ok(Math.abs(midInfo.tracks.audio.duration - 6.5) <= 0.1)
  const elst = readElst(await readFile(mid))
  assert.equal(elst.length, 2)
  assert.ok(elst[0].mediaTime > 0 && elst[1].mediaTime > 0)

  const midBoxes = (await fileBoxes(mid)).map((box) => box.type)
  assert.ok(midBoxes.indexOf('moov') < midBoxes.indexOf('mdat'))
  assert.deepEqual(await keyTimes(mid), [1, 3, 5])

  // Start and end cuts + numbered names
  const atStart = await cutVideo(src, 0, 3.5)
  assert.equal(atStart, path.join(dir, 'Clip (cut 2).mp4'))
  const startInfo = await probe(atStart)
  assert.ok(Math.abs(startInfo.duration - 3.5) <= 0.1, `expected ~3.5s, got ${startInfo.duration}`)

  const atEnd = await cutVideo(src, 16.5, 20)
  assert.equal(atEnd, path.join(dir, 'Clip (cut 3).mp4'))
  const endInfo = await probe(atEnd)
  assert.ok(Math.abs(endInfo.duration - 3.5) <= 0.1, `expected ~3.5s, got ${endInfo.duration}`)

  // Original file is untouched
  const after = await stat(src)
  assert.equal(after.size, before.size)
  assert.equal(after.mtimeMs, before.mtimeMs)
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

  const cut = await cutVideo(mute, 3, 7.5)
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

  const cut = await cutVideo(big, 3, 8.5)
  assert.equal(cut, path.join(dir, 'Large (cut).mp4'))
  const boxes = await fileBoxes(cut)
  const types = boxes.map((box) => box.type)
  assert.ok(types.indexOf('moov') < types.indexOf('mdat'))
  assert.ok(types.includes('free'), `expected reserve fastStart free box, got ${types.join(', ')}`)
  const info = await probe(cut)
  assert.ok(Math.abs(info.duration - 5.5) <= 0.1, `expected ~5.5s, got ${info.duration}`)
})
