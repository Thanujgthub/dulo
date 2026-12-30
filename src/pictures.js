// The person's own backgrounds: copies in Dulo's data folder, so that they stay when the original goes.
import { nativeImage } from 'electron'
import { randomBytes } from 'node:crypto'
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

const OWN = /^own:([a-f\d]{16}\.jpg)$/
const BUILT_IN = /^[a-z][a-z\d-]{0,40}$/
const missing = () => new Error('Choose a picture from the list.')

// Runs in the page: Electron itself reads no WebP, and shows photos of a phone lying on their side.
async function redraw(text) {
  const picture = await createImageBitmap(new Blob([Uint8Array.fromBase64(text)]))
  const scale = Math.min(1, 2560 / picture.width)
  const canvas = new OffscreenCanvas(Math.round(picture.width * scale), Math.round(picture.height * scale))
  const pen = canvas.getContext('2d')
  pen.imageSmoothingQuality = 'high'
  pen.drawImage(picture, 0, 0, canvas.width, canvas.height)
  const jpeg = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 })
  return new Uint8Array(await jpeg.arrayBuffer()).toBase64()
}

/** `run` runs code in the page and answers its result, `gone` hears which picture was removed. */
export function openPictures({ folder, ask, run, gone }) {
  const small = new Map() // id -> its small picture, because making one keeps all windows waiting
  const personal = (id) => {
    const name = typeof id === 'string' && OWN.exec(id)?.[1]
    if (!name) throw missing()
    return path.join(folder, name)
  }

  async function picture(id) {
    const builtIn = typeof id === 'string' && BUILT_IN.test(id) && !/^(con|prn|aux|nul|com\d|lpt\d)$/.test(id)
    const file = builtIn ? path.join(import.meta.dirname, '../assets/backgrounds', id + '.webp') : personal(id)
    const { buffer, byteOffset, byteLength } = await readFile(file)
    return buffer.slice(byteOffset, byteOffset + byteLength)
  }

  async function addPicture() {
    const { filePaths } = await ask('showOpenDialog', {
      title: 'Choose a background', properties: ['openFile'], filters: [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'webp'] }]
    })
    if (!filePaths[0]) return
    const bytes = await readFile(filePaths[0])
    const jpeg = await run(`(${redraw})('${bytes.toString('base64')}')`).catch((error) => {
      console.warn(error)
      throw new Error('Dulo could not open this picture. Try a JPEG or PNG.')
    })
    const id = 'own:' + randomBytes(8).toString('hex') + '.jpg'
    await mkdir(folder, { recursive: true })
    await writeFile(personal(id), Buffer.from(jpeg, 'base64'), { flag: 'wx' })
    return id
  }

  async function pictures() {
    const list = []
    const names = await readdir(folder).catch((error) => {
      if (error.code === 'ENOENT') return []
      throw error
    })
    for (const name of names) {
      const id = 'own:' + name
      if (!OWN.test(id)) continue
      if (!small.has(id)) {
        const image = nativeImage.createFromPath(personal(id))
        if (image.isEmpty()) continue
        const { width, height } = image.getSize()
        const jpeg = image.resize(width > height ? { width: 240 } : { height: 240 }).toJPEG(80)
        small.set(id, 'data:image/jpeg;base64,' + jpeg.toString('base64'))
      }
      list.push({ id, url: small.get(id) })
    }
    return list
  }

  async function removePicture(id) {
    await rm(personal(id), { force: true })
    gone(id)
  }

  return { picture, pictures, addPicture, removePicture }
}
