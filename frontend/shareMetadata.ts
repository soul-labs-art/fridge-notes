type Locale = 'es' | 'en'
type Page = 'home' | 'about'

export interface MetadataOptions {
  /** Public origin of the site, used for canonical and Open Graph addresses. */
  origin: string
  /** The visitor's Accept-Language, passed on so the API can pick the language of a card. */
  acceptLanguage?: string
}

const SITE = 'fridge-notes'

const TEXT: Record<Locale, {
  titles: Record<Page, string>
  descriptions: Record<Page, string>
  about: string
  body: Record<Page, string[]>
}> = {
  es: {
    titles: {
      home: `${SITE} · una heladera compartida para notas anónimas`,
      about: `Sobre esta heladera · ${SITE}`,
    },
    descriptions: {
      home: 'Una heladera compartida para notas anónimas que caen a los siete días. Inspirada en el communal computing y en «The Internet Has No Benches» de Spencer Chang.',
      about: 'Qué es fridge-notes: una heladera compartida en internet, notas anónimas que duran siete días, recuerdos de solo lectura y las ideas de Spencer Chang sobre communal computing.',
    },
    about: 'Sobre esta heladera',
    body: {
      home: [
        'Una heladera compartida en internet: pega una nota anónima junto a las de otras personas y mira cómo cae a los siete días.',
        'Inspirada en el communal computing y en «The Internet Has No Benches», de Spencer Chang.',
      ],
      about: [
        'La heladera es un pequeño espacio común para detenerse, observar y coincidir con otras personas, como en un banco de una plaza. Cada nota permanece hasta siete días y se va desvaneciendo con el tiempo.',
        'Inspirada en el communal computing y en «The Internet Has No Benches», de Spencer Chang.',
      ],
    },
  },
  en: {
    titles: {
      home: `${SITE} · a shared fridge for anonymous notes`,
      about: `About this fridge · ${SITE}`,
    },
    descriptions: {
      home: 'A shared fridge for anonymous notes that fall after seven days. Inspired by communal computing and Spencer Chang’s “The Internet Has No Benches”.',
      about: 'What fridge-notes is: a shared fridge on the internet, anonymous notes that last seven days, read-only memories and Spencer Chang’s ideas about communal computing.',
    },
    about: 'About this fridge',
    body: {
      home: [
        'A shared fridge on the internet: pin an anonymous note next to everyone else’s and watch it fall after seven days.',
        'Inspired by communal computing and Spencer Chang’s “The Internet Has No Benches”.',
      ],
      about: [
        'The fridge is a small common space to stop, look around and meet other people, like a bench in a square. Each note stays up to seven days and fades over time.',
        'Inspired by communal computing and Spencer Chang’s “The Internet Has No Benches”.',
      ],
    },
  },
}

/** Which pages a crawler may index; everything else is an app view (a note, a memory) or the renderer. */
function pageOf(pathname: string): Page | null {
  if (pathname === '/') return 'home'
  return /^\/about\/?$/.test(pathname) ? 'about' : null
}

const escape = (value: unknown) => String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')

/** The `X-Robots-Tag` a response needs: notes, memories (`?at=`) and the renderer stay out of search results. */
export function robotsTag(requestUrl: string): 'noindex' | undefined {
  const url = new URL(requestUrl, 'http://localhost')
  const hidden = url.pathname.startsWith('/n/') || url.pathname.startsWith('/_render/') || url.searchParams.has('at')
  return hidden ? 'noindex' : undefined
}

// Plain text on the page background, like the brand plate: the first paint and the crawlers see the same words until
// React replaces it. Styled inline so it reads well before any stylesheet arrives.
const ROOT_STYLE = 'box-sizing:border-box;min-height:100vh;margin:0;padding:24px;display:flex;flex-direction:column;'
  + 'align-items:center;justify-content:center;gap:12px;text-align:center;background:#5b4630;color:#f5f1e8;'
  + 'font:16px/1.4 \'Courier New\',Courier,monospace'
const HEADING_STYLE = 'margin:0;font:700 32px/1.1 \'Courier New\',Courier,monospace;color:#f5f1e8'
const TEXT_STYLE = 'margin:0;max-width:34em'
const LINK_STYLE = 'color:#f4c95d'

function rootContent(page: Page, locale: Locale, suffix: string): string {
  const text = TEXT[locale]
  const heading = page === 'about' ? `<h2 style="${TEXT_STYLE}">${escape(text.about)}</h2>` : ''
  const paragraphs = text.body[page].map((line) => `<p style="${TEXT_STYLE}">${escape(line)}</p>`).join('')
  const links = [['/', locale === 'es' ? 'Ver la heladera' : 'View the fridge'], ['/about', text.about]]
    .map(([path, label]) => `<a href="${path}${suffix}" style="${LINK_STYLE}">${escape(label)}</a>`)
    .join(' · ')
  return `<main style="${ROOT_STYLE}"><h1 style="${HEADING_STYLE}">${SITE}</h1>${heading}${paragraphs}<nav>${links}</nav></main>`
}

function describePage(html: string, page: Page, locale: Locale, origin: string): string {
  const text = TEXT[locale]
  const suffix = locale === 'en' ? '?lang=en' : ''
  const url = `${origin}${page === 'about' ? '/about' : '/'}${suffix}`
  const title = text.titles[page]
  const description = text.descriptions[page]
  const tags = [
    `<meta name="description" content="${escape(description)}">`,
    `<link rel="canonical" href="${escape(url)}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="${SITE}">`,
    `<meta property="og:title" content="${escape(title)}">`,
    `<meta property="og:description" content="${escape(description)}">`,
    `<meta property="og:url" content="${escape(url)}">`,
    // There is no static card image, so the plain summary card.
    `<meta name="twitter:card" content="summary">`,
  ]
  return html
    .replace(/<title>[^<]*<\/title>/, () => `<title>${escape(title)}</title>`)
    .replace('</head>', () => tags.join('\n') + '\n</head>')
    .replace('<div id="root"></div>', () => `<div id="root">${rootContent(page, locale, suffix)}</div>`)
}

/** Use the same page metadata in Vite and in the production server. */
export async function shareMetadata(html: string, requestUrl: string, api: string, options: MetadataOptions): Promise<string> {
  const url = new URL(requestUrl, 'http://localhost')
  const lang = url.searchParams.get('lang')
  const locale: Locale = lang?.toLowerCase() === 'en' ? 'en' : 'es'
  html = html.replace(/<html lang="[^"]*"/, `<html lang="${locale}"`)
  const note = /^\/n\/([a-f\d-]{36})\/?$/i.exec(url.pathname)?.[1]
  const at = url.pathname === '/' ? url.searchParams.get('at') : null
  if (!note && !at) {
    const page = pageOf(url.pathname)
    return page ? describePage(html, page, locale, options.origin) : html
  }
  const query = new URLSearchParams(note ? { note } : { at: at! })
  if (lang) query.set('lang', lang)
  try {
    const response = await fetch(`${api}/api/fridges/global/share/metadata?${query}`, {
      headers: options.acceptLanguage ? { 'Accept-Language': options.acceptLanguage } : undefined,
      signal: AbortSignal.timeout(4000),
    })
    if (!response.ok) return html
    const meta = await response.json() as Record<string, string | number>
    const image = new URL(String(meta.image))
    const canonical = new URL(String(meta.url))
    image.searchParams.set('lang', locale)
    if (lang) canonical.searchParams.set('lang', locale)
    // A new card revision gives social crawlers a distinct URL for the corrected artwork.
    if (url.searchParams.get('card') === '2') {
      image.searchParams.set('card', '2')
      canonical.searchParams.set('card', '2')
    }
    const tags = {
      'og:type': 'website',
      'og:title': meta.title,
      'og:description': meta.description,
      'og:url': canonical.href,
      'og:image': image.href,
      'og:image:width': meta.width,
      'og:image:height': meta.height,
      'twitter:card': 'summary_large_image',
    }
    const elements = Object.entries(tags).map(([name, value]) => {
      const attr = name.startsWith('og:') ? 'property' : 'name'
      return `<meta ${attr}="${name}" content="${escape(value)}">`
    })
    return html.replace('</head>', () => elements.join('\n') + '\n</head>')
  } catch {
    // A temporary API failure should not prevent the app from loading.
    return html
  }
}
