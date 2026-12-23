import type es from './es'

type Messages = typeof es

const en: Messages = {
  skip: 'Skip to the fridge',
  fridge: {
    heading: 'The fridge',
    region: 'Whole fridge. Arrow keys pan, + and − zoom, 0 fits everything.',
    loading: 'Loading the fridge…',
    empty: 'The fridge is empty… nobody has pinned a note yet.',
    retry: 'Try again',
  },
  capacity: {
    label: 'Fridge capacity',
    count: '{{visible}} / {{capacity}} notes',
  },
  note: {
    blank: 'Note',
    drawing: 'Note with a drawing',
    stickers: 'Note with stickers',
    drawingStickers: 'Note with a drawing and stickers',
  },
  age: {
    now: 'now',
    minutes: '{{n}} min ago',
    hours: '{{n}} h ago',
    days: '{{n}} d ago',
  },
  zoom: {
    group: 'Zoom',
    in: 'Zoom in',
    out: 'Zoom out',
    fit: 'Fit the whole fridge',
    fitShort: 'Fit',
  },
  visitors: {
    file: 'visitors.txt',
    counter: 'Visitors today: {{value}}',
    today: 'today',
    bench: 'Made with love from an internet bench',
  },
  presence: '— people in the kitchen',
  newNote: 'New note',
  language: 'Language',
  errors: {
    invalid_note: 'That note is not valid.',
    fridge_not_found: 'We could not find that fridge.',
    note_not_found: 'That note is no longer on the fridge.',
    rate_limited: 'Too many requests. Try again in a few seconds.',
    rate_limited_in: 'Too many requests. Try again in {{seconds}} s.',
    text_rejected: 'That text cannot be posted. Try different words.',
    past_view_read_only: 'You are looking at a memory: notes cannot be pinned there.',
    network: 'We could not reach the server. Check your connection.',
    unknown: 'Something went wrong. Please try again.',
  },
}

export default en
