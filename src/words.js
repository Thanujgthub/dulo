// How Dulo writes lengths, times and sizes. One 24-hour clock everywhere.
const DAY = 86_400_000

const two = (number) => String(number).padStart(2, '0')
const hour = (date) => `${two(date.getHours())}:${two(date.getMinutes())}`
const midnight = (time) => new Date(time).setHours(0, 0, 0, 0)
// Rounded, because a day has 23 or 25 hours when the clocks change.
const daysFromToday = (time) => Math.round((midnight(time) - midnight(Date.now())) / DAY)
// Made once, because making one takes much longer than using it, and a list has hundreds of times.
const english = (options) => new Intl.DateTimeFormat('en-GB', { month: 'long', day: 'numeric', ...options })
const thisYear = english()
const otherYear = english({ year: 'numeric' })
const withWeekday = english({ weekday: 'long' })

/** "0:42", "12:05" or "1:02:09" */
export function clock(ms) {
  const seconds = Number.isFinite(ms) ? Math.max(0, Math.floor(ms / 1000)) : 0 // the length of a video is not known at first
  const minutes = Math.floor(seconds / 60)
  const end = two(seconds % 60)
  return minutes < 60 ? `${minutes}:${end}` : `${Math.floor(minutes / 60)}:${two(minutes % 60)}:${end}`
}

/** "today, 18:40", "tomorrow, 09:15" or "Monday 4 January, 18:40", for the end of a link: never more than a few days away. */
export function when(ms) {
  const date = new Date(ms)
  return `${['yesterday', 'today', 'tomorrow'][daysFromToday(ms) + 1] ?? withWeekday.format(date)}, ${hour(date)}`
}

/** "Today", "Yesterday", "24 December" or "24 December 2025" */
export function day(ms) {
  const date = new Date(ms)
  const format = date.getFullYear() === new Date().getFullYear() ? thisYear : otherYear
  return ['Yesterday', 'Today'][daysFromToday(ms) + 1] ?? format.format(date)
}

/** When a video was recorded, in milliseconds. Undefined when somebody gave it another name than Dulo did. */
export function timeIn(name) {
  const parts = /^Dulo (\d{4})-(\d\d)-(\d\d) (\d\d)\.(\d\d)\.(\d\d)\.mp4$/.exec(name)
  if (!parts) return
  const [year, month, ...rest] = parts.slice(1).map(Number)
  return +new Date(year, month - 1, ...rest)
}

/** "Today, 22:46" for a video with the name that Dulo gave it, otherwise that name. */
export function recorded(name) {
  const time = timeIn(name)
  return time === undefined ? name.replace(/\.mp4$/i, '') : `${day(time)}, ${hour(new Date(time))}`
}

/** "0.4 MB", "12 MB" or "1.2 GB" */
export function weight(bytes) {
  const short = (number) => (number < 9.95 ? Number(number.toFixed(1)) : Math.round(number))
  const megabytes = bytes / 1e6
  return megabytes < 999.5 ? `${Math.max(0.1, short(megabytes))} MB` : `${short(megabytes / 1000)} GB`
}
