// Starts Dulo and closes it again. This needs neither a real screen nor any permission, so it also runs on GitHub's
// machines: at every push, and with the finished app before a release. DULO is then the path of that app.
import { spawn } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import electron from 'electron'
import { chromium } from 'playwright-core'

const app = process.env.DULO ? [path.resolve(process.env.DULO)] : [electron, path.join(import.meta.dirname, '..')]

test('Dulo starts, leads through the first start and closes', { timeout: 60_000 }, async (t) => {
  const data = await mkdtemp(path.join(tmpdir(), 'dulo-test-'))
  const folder = path.join(data, 'videos')
  await writeFile(path.join(data, 'settings.json'), JSON.stringify({ folder }))
  // Not with Playwright's own way to start Electron: the finished app does not take the switches it needs.
  const [command, ...args] = [...app, `--user-data-dir=${data}`, '--remote-debugging-port=0']
  const dulo = spawn(command, args, { stdio: ['ignore', 'ignore', 'pipe'] })
  let said = ''
  let browser
  t.after(async () => {
    await browser?.close().catch(() => {})
    dulo.kill()
    await rm(data, { recursive: true, force: true, maxRetries: 5 }).catch(() => {})
  })
  const address = await new Promise((resolve, reject) => {
    dulo.stderr.on('data', (part) => {
      said += part
      const [, address] = /DevTools listening on (ws:\S+)/.exec(said) ?? []
      if (address) resolve(address)
    })
    dulo.once('error', reject)
    dulo.once('exit', (code, signal) => reject(new Error(`Dulo ended with ${signal ?? code}:\n${said}`)))
  })
  browser = await chromium.connectOverCDP(address)
  const [context] = browser.contexts()
  const panel = context.pages()[0] ?? (await context.waitForEvent('page'))
  // The first start: signing in, camera/mic setup, optional Mac screen permission, then the in-place Home button guide.
  await panel.getByRole('heading', { name: 'Dulo records your screen, your face and your voice.' }).waitFor()
  await panel.getByRole('button', { name: /^(Not now|Continue)$/ }).click()
  await panel.getByRole('switch', { name: 'Camera' }).waitFor()
  await panel.getByRole('button', { name: /^(Start|Continue)$/ }).click()
  // A Mac asks for one thing more when Dulo may not see the screen yet. That can wait too.
  const later = panel.getByRole('button', { name: 'Not now' })
  const record = panel.getByRole('button', { name: 'Record', exact: true })
  await later.or(record.last()).waitFor()
  if (await later.isVisible()) await later.click()
  await record.last().waitFor()
  const tour = panel.locator('#tour')
  for (const title of [
    'What to record',
    'Camera, mic & computer sound',
    'Looks, zoom & speaker notes',
    'Countdown & Record',
    'Floating bar',
    'Videos & temporary links'
  ]) {
    await tour.getByRole('heading', { name: title, exact: true }).waitFor()
    await panel.locator('#tour-next').click()
  }
  await tour.waitFor({ state: 'hidden' })
  await record.last().waitFor()

  // Not until the process has ended: while other programs keep the slow cores of a processor busy, Electron takes long for that.
  const closed = panel.waitForEvent('close')
  // The system draws the buttons of the window, and no test can press them.
  await panel.evaluate(() => window.close()).catch(() => {}) // Dulo may be gone before it can answer
  await closed
})
