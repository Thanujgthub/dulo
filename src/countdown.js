// 3, 2, 1 before a recording. Esc is the main process's job, when no other app has it.
const asked = new URLSearchParams(location.search)
const whole = Number(asked.get('seconds')) * 1000
const timer = document.querySelector('[role=timer]')
const ring = document.getElementById('ring')
let began
let digit
let over = false

function counted() {
  if (over) return
  over = true
  window.dulo.counted()
}

// By the clock, not by counting calls: a busy computer must not stretch the seconds.
function tick() {
  if (over) return
  const left = whole - (performance.now() - began)
  if (left <= 0) return counted()
  const now = Math.ceil(left / 1000)
  if (now !== digit) {
    digit = now
    // A new element and a new start of the ring: both animations run again.
    timer.replaceChildren(Object.assign(document.createElement('span'), { textContent: now }))
    ring.classList.remove('run')
    ring.getBoundingClientRect()
    ring.classList.add('run')
  }
  setTimeout(tick, left % 1000 || 1000)
}

if (asked.get('escape') === 'no') document.getElementById('now').textContent = 'Click to start now'
for (const id of ['disc', 'now']) document.getElementById(id).onclick = counted
// Only now can anybody see it. A busy computer takes a second to show a window, and nobody would see the first number.
window.dulo.on('seen', () => {
  began = performance.now()
  tick()
})
