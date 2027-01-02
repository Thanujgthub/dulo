// Signing in with Google, and the storage of somebody's own. These elements stand in several places at once: the title bar, the settings,
// the first start and the page of a video. All of them show the same, so what they know is here, outside of them.
import { ask, button, icon, keep, make, popover, redraw, say } from './kit.js'
import { weight } from './words.js'

const { dulo } = window
const NOT_HERE = 'Google sign-in is not available in this copy of Dulo yet.'
const SIGNED_OUT = 'Google has signed you out. Sign in again.'
export const OWED = 'Sign in again so that Dulo can close your links on time.'
const NOT_TOLD = 'You are signed out here, but Dulo could not tell Google. You can remove Dulo at myaccount.google.com/connections.'

const uploads = new Set() // ids of what is on its way
let attempt // the sign-in that the person waits for
let refused = '' // why there is no sign-in
let leaving = false // the person signs out just now
let before = {} // the account that was there last

dulo.on('upload', ({ id, state }) => (state === 'running' ? uploads.add(id) : uploads.delete(id)))

const inBucket = (ui) => ui.info.provider === 's3' && ui.info.drive === 'signed-in'
const problem = (ui) => (error) => ui.note(ui.plain(error))

/** Google can end a sign-in by itself. Then the person has to read why the button is there again. */
function follow({ info: { drive, provider } }) {
  if (before.drive === 'signed-in' && before.provider !== 's3' && drive === 'signed-out' && !leaving) refused = SIGNED_OUT
  if (drive === 'signed-in') refused = ''
  before = { drive, provider }
}

/** `again`: the page in the browser is gone. Dulo has to stop waiting for that one, or main.js would go on waiting without opening another. */
async function connect(ui, again) {
  const mine = (attempt = {})
  refused = ''
  redraw()
  if (again) await dulo.cancelConnect().catch(() => {})
  if (attempt !== mine) return
  const { ok, reason, message } = await dulo.connect().catch((error) => ({ message: ui.plain(error) }))
  if (ok) await ui.refresh()
  if (attempt !== mine) return // nobody waits for this answer any more
  attempt = undefined
  if (!ok && reason !== 'cancelled') refused = message
  redraw()
}

function stopWaiting(ui) {
  attempt = undefined
  dulo.cancelConnect().catch(problem(ui))
  redraw()
}

async function disconnect(ui) {
  if (leaving) return
  const bucket = inBucket(ui)
  const text = [
    uploads.size && 'A video is still uploading. If you stop now, its link will never work.',
    bucket
      ? 'Links you sent keep working until they close.'
      : 'Dulo can then no longer close links you sent. Close them first, or delete their videos in your Google Drive. Dulo is signed out on your other computers too.'
  ]
  leaving = true
  try {
    const [title, yes] = bucket ? ['Disconnect your storage?', 'Disconnect'] : ['Sign out of Google?', 'Sign out']
    const sure = await ask({ title, text: text.filter(Boolean).join(' '), yes })
    if (sure) {
      const told = await dulo.disconnect()
      await ui.refresh()
      if (!told) ui.note(NOT_TOLD)
    }
  } catch (error) {
    ui.note(ui.plain(error))
  }
  leaving = false
}

/** One button, one sentence. When somebody is signed in: who, the folder, and signing out. brief: without the sentence. */
export function signIn(ui, { brief } = {}) {
  const pictures = ['light', 'dark'].map((look) =>
    make('img', { className: look, src: `../assets/google-${look}.svg`, width: 180, height: 40, alt: '', draggable: false })
  )
  const google = make('button', { className: 'google', ariaLabel: 'Sign in with Google', onclick: () => connect(ui) }, pictures)
  const why = make('p', { className: 'error', role: 'alert' })
  const about = make('p')
  const again = button({ name: 'Open it again', onclick: () => connect(ui, true) })
  const stop = button({ name: 'Cancel', look: 'plain', onclick: () => stopWaiting(ui) })
  const wait = make('p', { textContent: 'Go on in your browser and choose your Google account.', tabIndex: -1 })
  const photo = make('img', { width: 40, height: 40, alt: '', draggable: false })
  const who = make('b', { dir: 'auto', tabIndex: -1 })
  const mail = make('span', { dir: 'auto' })
  const where = make('p')
  const leave = button({ look: 'plain', onclick: () => disconnect(ui) })
  const parts = {
    off: make('div', {}, make('p', { textContent: NOT_HERE })),
    'signed-out': make('div', {}, !brief && about, google),
    waiting: make('div', {}, wait, make('div', { className: 'both' }, again, stop)),
    'signed-in': make('div', {}, make('div', { className: 'who' }, photo, make('div', {}, who, mail)), where, leave)
  }
  const element = make('div', { className: 'signin' }, ...Object.values(parts), why)
  const next = { waiting: wait, 'signed-out': google, 'signed-in': who }

  keep(() => {
    follow(ui)
    const { drive, who: address, name, picture, room, owed } = ui.info
    const had = document.activeElement
    const mine = element.contains(had)
    const state = drive === 'signed-out' && attempt ? 'waiting' : drive
    for (const [one, part] of Object.entries(parts)) part.hidden = one !== state
    const bucket = inBucket(ui)
    say(
      about,
      ui.settings.preupload
        ? 'Sign in to send your videos as links. New videos go to your own Google Drive, and only you can see them before you make a link.'
        : 'Sign in to send your videos as links. Only those go to your own Google Drive.'
    )
    photo.hidden = !picture
    if (picture && photo.src !== picture) photo.src = picture
    say(who, name || address || 'Google Drive is connected')
    say(mail, name ? address : '')
    const left = room === undefined ? '' : ` ${weight(room)} are free there.`
    say(where, bucket ? 'Your videos with a link go to this bucket.' : `Your videos with a link are in the folder Dulo in your Google Drive.${left}`)
    say(leave, bucket ? 'Disconnect' : 'Sign out')
    const words = owed && ['', SIGNED_OUT].includes(refused) ? OWED : refused
    say(why, words)
    why.hidden = !words || state !== 'signed-out'
    if (mine && !ui.seen(had)) next[state]?.focus()
  })
  return element
}

/** The button at the right end of the title bar. */
export function openAccount(ui) {
  const opener = ui.$('account')
  popover(opener, make('div', { className: 'account' }, signIn(ui)))
  let shown
  keep(() => {
    const { drive, who, picture } = ui.info
    const now = drive === 'signed-in' ? `in ${who} ${picture}` : 'out'
    if (now === shown) return
    shown = now
    const on = now !== 'out'
    opener.classList.toggle('icon', on)
    const face = picture && make('img', { src: picture, width: 24, height: 24, alt: '', draggable: false })
    const letter = face || (inBucket(ui) ? icon('storage') : who ? [...who][0].toUpperCase() : icon('user'))
    opener.replaceChildren(...(on ? [make('span', { className: 'letter' }, letter)] : [icon('user'), 'Sign in']))
    opener.title = on ? 'Your account' : ''
    opener.ariaLabel = on ? `Your account, ${who || 'Google Drive'}` : null
  })
}

/** The form for own storage. */
export function storage(ui) {
  const field = (name, words, more) => {
    const input = make('input', { type: 'text', name, spellcheck: false, autocomplete: 'off', required: true, ...more })
    return make('label', {}, words, input)
  }
  const says = make('p', { className: 'error', role: 'alert' })
  const send = make('button', { textContent: 'Connect' })
  const form = make(
    'form',
    { autocomplete: 'off' },
    field('endpoint', 'Endpoint or R2 account ID', { placeholder: 'Account ID or https://…' }),
    field('bucket', 'Bucket'),
    field('region', 'Region', { placeholder: 'auto', required: false }),
    field('accessKeyId', 'Access key ID'),
    field('secretAccessKey', 'Secret access key', { type: 'password' }),
    says,
    send
  )
  const name = make('b', { dir: 'auto' })
  const there = make('div', { className: 'there' }, name, button({ name: 'Disconnect', onclick: () => disconnect(ui) }))
  let storing = false
  form.onsubmit = async (event) => {
    event.preventDefault()
    if (storing) return
    storing = true
    say(says, '')
    say(send, 'Connecting…')
    try {
      const { canceled } = await dulo.connectS3(Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, value.trim()])))
      if (!canceled) {
        form.reset() // the page does not keep the keys
        await ui.refresh()
      }
    } catch (error) {
      say(says, ui.plain(error))
    }
    storing = false
    say(send, 'Connect')
  }
  keep(() => {
    there.hidden = !(form.hidden = inBucket(ui))
    say(name, `Connected to the bucket ${ui.info.who}`)
    if (!storing && !ui.seen(form)) form.elements.secretAccessKey.value = '' // the person has left it
  })
  const about = [
    'Most people only need Google Drive. This is for those who have a private bucket of their own at Cloudflare R2 or Amazon S3: your links then come from there.',
    'They close after 7 days at most, even while your computer is off.'
  ]
  return make('div', { className: 'storage' }, make('p', { textContent: about.join(' ') }), there, form)
}
