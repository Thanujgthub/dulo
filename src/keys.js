// The keys that work from anywhere: from the keyboard to an accelerator of Electron, and from there to words.
const MODIFIERS = {
  // In the order a Mac writes them: [in an accelerator, sign on a Mac, name on a Mac, name elsewhere]
  control: ['Control', '⌃', 'Control', 'Ctrl'],
  alt: ['Alt', '⌥', 'Option', 'Alt'],
  shift: ['Shift', '⇧', 'Shift', 'Shift'],
  meta: ['Super', '⌘', 'Command', 'Windows']
}
const NAMED = {
  Space: 'Space', Enter: 'Enter', Tab: 'Tab', Backspace: 'Backspace', Delete: 'Delete', Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
  ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', PrintScreen: 'PrintScreen', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
  Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backquote: '`'
}

// The key itself is asked first, so that the letters are right on every layout. Option on a Mac and other alphabets
// write something else, then the place of the key counts.
function nameOf({ key, code }) {
  if (/^[a-z]$/i.test(key)) return key.toUpperCase()
  const [, name] = /^(?:Key|Digit)?(\w|F\d\d?)$/.exec(code) ?? []
  if (name) return name
  return /^Numpad\d$/.test(code) ? `num${code.at(-1)}` : NAMED[code]
}

/** The accelerator for what is pressed. Without Ctrl, Alt or the like there is none, or typing would start Dulo. */
export function readKeys(event, mac) {
  const key = nameOf(event)
  const held = Object.keys(MODIFIERS).filter((name) => event[name === 'control' ? 'ctrlKey' : `${name}Key`])
  if (!key || !held.some((name) => name !== 'shift')) return
  return [...held.map((name) => (name === 'meta' && mac ? 'Command' : MODIFIERS[name][0])), key].join('+')
}

function modifier(part, mac) {
  if (/^(commandorcontrol|cmdorctrl)$/i.test(part)) return MODIFIERS[mac ? 'meta' : 'control']
  if (/^(command|cmd|super|meta)$/i.test(part)) return MODIFIERS.meta
  if (/^(control|ctrl)$/i.test(part)) return MODIFIERS.control
  return /^shift$/i.test(part) ? MODIFIERS.shift : MODIFIERS.alt
}

/** What is written on the keys, in one element each. A Mac writes signs, and a screen reader gets their names. */
export function writeKeys(accelerator, mac, tag) {
  const parts = accelerator.split('+')
  const key = parts.pop()
  const words = parts.map((part) => modifier(part, mac)).map(([, sign, onMac, name]) => (mac ? [sign, onMac] : [name]))
  return [...words, [key]].map(([word, spoken]) => {
    const element = document.createElement(tag)
    if (!spoken) element.textContent = word
    else element.innerHTML = `<span aria-hidden="true">${word}</span><span class="unseen">${spoken}</span>`
    return element
  })
}

// Compare the keys themselves, even if two shortcuts spell or order their modifiers differently.
export function shortcut(keys, mac) {
  if (typeof keys !== 'string' || keys.length > 80) return
  const parts = keys.split('+')
  const last = parts.pop()
  if (!/^(?:[a-z\d]|F(?:[1-9]|1\d|2[0-4])|num\d)$/i.test(last) && !Object.values(NAMED).includes(last)) return
  if (parts.some((part) => !/^(control|ctrl|alt|option|shift|super|meta|command|cmd|commandorcontrol|cmdorctrl)$/i.test(part))) return
  const names = parts.map((part) => modifier(part, mac)[0])
  if (names.length !== new Set(names).size || !names.some((part) => part !== 'Shift')) return
  return [...names.sort(), last.toUpperCase()].join('+')
}
