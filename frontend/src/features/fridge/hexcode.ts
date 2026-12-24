/** Legacy OpenMoji sticker identifiers. */
const HEXCODE = /^[0-9A-Fa-f]{4,6}(-[0-9A-Fa-f]{4,6})*$/

export const isHexcode = (id: string) => HEXCODE.test(id)
