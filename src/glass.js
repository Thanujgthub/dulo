// Makes pictures of the camera and the screen cheap to draw.

/** Of a picture of a camera or a screen, or of one that stands still. */
export const sizeOf = (picture) => ({ width: picture.displayWidth ?? picture.width, height: picture.displayHeight ?? picture.height })

/**
 * Whenever a canvas draws such a picture, Chromium makes a new texture for it, and it keeps hundreds of them: more than a
 * gigabyte of memory. WebGL puts each picture where the last one was. The function this gives takes a picture and how many
 * times smaller it will be drawn. It answers with something to draw at once, which is `scale` times as large.
 */
export function createGlass() {
  const canvas = new OffscreenCanvas(1, 1)
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false })
  let texture
  let closed = false
  function start() {
    if (closed) return
    texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, gl.createFramebuffer())
  }
  if (gl) start()
  // When the driver of the graphics chip starts again, everything in there is gone.
  canvas.addEventListener('webglcontextlost', (event) => !closed && event.preventDefault()) // so that it comes back
  canvas.addEventListener('webglcontextrestored', start)

  const glass = (picture, smaller = 1) => {
    if (closed || !gl || gl.isContextLost()) return { picture, scale: 1 }
    // Halved until it is less than twice as large as needed. A canvas that has to skip points makes edges flicker.
    const level = Math.max(0, Math.floor(Math.log2(smaller)))
    const [width, height] = [Math.max(1, picture.displayWidth >> level), Math.max(1, picture.displayHeight >> level)]
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height })
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture)
    if (level) gl.generateMipmap(gl.TEXTURE_2D)
    gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, level)
    gl.blitFramebuffer(0, 0, width, height, 0, height, width, 0, gl.COLOR_BUFFER_BIT, gl.NEAREST)
    return { picture: canvas, scale: width / picture.displayWidth }
  }
  glass.close = () => {
    if (closed) return
    closed = true
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
  }
  return glass
}
