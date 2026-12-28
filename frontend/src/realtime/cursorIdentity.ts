import { uniqueNamesGenerator } from 'unique-names-generator'

const names = {
  es: [
    ['Nutria', 'Zorro', 'Conejo', 'Colibrí', 'Gatito', 'Panda', 'Lémur', 'Búho',
      'Foca', 'Erizo', 'Koala', 'Ajolote', 'Mapache', 'Perrito', 'Quokka', 'Pingüino'],
    ['de jazz', 'de luna', 'de miel', 'de canela', 'de nube', 'de menta', 'de fresa', 'de cacao',
      'de sol', 'de vinilo', 'de limón', 'de té', 'de blues', 'de vainilla', 'de coral', 'de lavanda'],
  ],
  en: [
    ['Otter', 'Fox', 'Bunny', 'Hummingbird', 'Kitten', 'Panda', 'Lemur', 'Owl',
      'Seal', 'Hedgehog', 'Koala', 'Axolotl', 'Raccoon', 'Puppy', 'Quokka', 'Penguin'],
    ['Jazz', 'Moon', 'Honey', 'Cinnamon', 'Cloud', 'Mint', 'Berry', 'Cocoa',
      'Sunny', 'Vinyl', 'Lemon', 'Tea', 'Blues', 'Vanilla', 'Coral', 'Lavender'],
  ],
}

/** The same color and localized nickname for the kitchen list and the cursor on the door. */
export function cursorIdentity(id: string, language: string) {
  const spanish = language.startsWith('es')
  const [animals, themes] = spanish ? names.es : names.en
  const name = uniqueNamesGenerator({ seed: id, dictionaries: spanish ? [animals, themes] : [themes, animals], separator: ' ' })
  let hue = 0
  for (const char of id) hue = (hue * 31 + char.charCodeAt(0)) % 360
  return { name, hue }
}
