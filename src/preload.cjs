const { contextBridge, ipcRenderer } = require('electron')

const calls = [
  'init', 'save', 'ready', 'shown', 'shape', 'recovered', 'sources', 'still', 'access', 'askAccess', 'openPrivacy', 'setKeys', 'resetKeys', 'pickFolder', 'model',
  'begin', 'counted', 'write', 'state', 'draw', 'ink', 'finish', 'cancel', 'videos', 'reveal', 'erase', 'drag', 'openFolder',
  'connect', 'cancelConnect', 'disconnect', 'connectS3', 'share', 'extend', 'unshare', 'drop', 'links', 'copy',
  'restart', 'front', 'float', 'barSize', 'pickArea', 'selected', 'pictures', 'addPicture', 'removePicture', 'picture', 'rename', 'cut', 'keyTimes', 'placeNotes'
]
const events = [
  'start', 'counted', 'stop', 'pause', 'pointer', 'zoom', 'big', 'mute', 'hide', 'throw', 'spot', 'drawing', 'away', 'place', 'screens',
  'open', 'account', 'upload', 'draw', 'seen', 'form', 'settings'
]

contextBridge.exposeInMainWorld('dulo', {
  ...Object.fromEntries(calls.map((name) => [name, (...args) => ipcRenderer.invoke(name, ...args)])),
  on: (name, run) => events.includes(name) && ipcRenderer.on(name, (_event, value) => run(value))
})
