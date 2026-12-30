import { within } from './follow.js'

export const FINE = 23 // how exact a picture is, from 0, the best, to 51. Small text is sharp with this.
const DETAIL = { small: [27, 0.6], normal: [FINE, 1], best: [19, 1.7] } // how exact, and how much data. Six steps are half of it, or twice as much
const COARSE = 45

/** How exact the pictures are, and the most data for them in bits per second. Less than 6 million makes text in small windows blurry. */
export function detailOf({ width, height }, { detail, fps }) {
  const [fine, share] = DETAIL[detail]
  // Twice as many pictures differ less from each other.
  return { fine, bitrate: Math.round(Math.max(6e6, width * height * (fps > 30 ? 4.5 : 3)) * share) }
}

/**
 * Every picture gets the same quality, however much data it takes: a new page is sharp at once, and a still screen takes
 * next to nothing. Only a film on the screen would make a huge file. So pictures get coarser when more than two seconds
 * of data too much have piled up, until no more comes than `bitrate` allows, in bits per second.
 */
export function createBudget(bitrate, fine = FINE) {
  let ahead = 0 // seconds of data more than planned
  let last = 0
  return {
    spend(bytes) {
      ahead = Math.min(ahead + (bytes * 8) / bitrate, 4.5)
    },
    /** How exact the picture at this time has to be. In milliseconds of the video. */
    at(time) {
      ahead = Math.max(0, ahead - (time - last) / 1000)
      last = time
      return Math.round(within(fine, fine + (ahead - 2) * 9, COARSE))
    }
  }
}
