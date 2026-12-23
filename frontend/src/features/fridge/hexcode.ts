/** OpenMoji hexcodes are the only thing that reaches a sticker URL: anything else is never rendered. */
const HEXCODE = /^[0-9A-Fa-f]{4,6}(-[0-9A-Fa-f]{4,6})*$/

export const isHexcode = (id: string) => HEXCODE.test(id)
