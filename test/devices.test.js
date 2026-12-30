// Closing a camera or a screen: a picture that is on its way must not get lost, or the next one stands still.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { listen, stop } from '../src/devices.js'

globalThis.MediaStreamTrackProcessor = class {
  constructor({ track }) {
    this.readable = track.pictures
  }
}

function trackOf(kind) {
  let sender
  const track = {
    kind,
    stopped: false,
    pictures: new ReadableStream({ start: (controller) => void (sender = controller) }),
    stop() {
      if (!track.stopped) sender.close()
      track.stopped = true
    }
  }
  const send = () => {
    const picture = { closed: false, close: () => (picture.closed = true) }
    sender.enqueue(picture)
    return picture
  }
  return { track, send }
}

test('a camera is stopped right after a picture, and that one is closed', async () => {
  const { track, send } = trackOf('video')
  const got = []
  const over = listen(track, (picture) => got.push(picture))
  const first = send()
  await wait(20)
  stop(track)
  await wait(100)
  assert.equal(track.stopped, false, 'a picture may be on its way')
  const last = send()
  await over
  assert.equal(track.stopped, true)
  assert.deepEqual([got.length, got[0] === first, first.closed, last.closed], [1, true, false, true])
})

test('one that sends nothing any more is stopped as well', { timeout: 5000 }, async () => {
  const { track } = trackOf('video')
  const over = listen(track, assert.fail)
  stop(track)
  await over
})

test('a microphone is stopped at once', () => {
  const { track } = trackOf('audio')
  stop(track)
  assert.equal(track.stopped, true)
})
