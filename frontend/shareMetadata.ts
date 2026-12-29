type Locale = 'es' | 'en'
type Page = 'home' | 'about'

export interface MetadataOptions {
  /** Public origin of the site, used for canonical and Open Graph addresses. */
  origin: string
  /** The visitor's Accept-Language, passed on so the API can pick the language of a card. */
  acceptLanguage?: string
}

const SITE = 'fridge-notes'

/** The <title> of each page; the app sets the same ones when it opens and closes the About dialog. */
export const PAGE_TITLES: Record<Locale, Record<Page, string>> = {
  es: {
    home: `${SITE} · notas anónimas en una heladera compartida`,
    about: `Sobre esta heladera: notas anónimas · ${SITE}`,
  },
  en: {
    home: `${SITE} · anonymous notes on a shared fridge`,
    about: `About this fridge: anonymous notes · ${SITE}`,
  },
}

/** The questions of the About dialog. The runtime image ships only this file, so the copy of src/i18n/locales is repeated here; shareMetadata.test.ts checks that both say the same. */
interface Faq { title: string, items: [question: string, answer: string][] }

const TEXT: Record<Locale, {
  descriptions: Record<Page, string>
  about: string
  body: Record<Page, string[]>
  faq: Faq
}> = {
  es: {
    descriptions: {
      home: 'Una heladera compartida en internet: un muro de notas anónimas, sin cuenta, que caen a los siete días. Communal computing inspirado en Spencer Chang.',
      about: 'Cómo funciona fridge-notes: una heladera compartida de notas anónimas, sin cuenta, que caen a los siete días. Sellos en vez de likes y communal computing.',
    },
    about: 'Sobre esta heladera',
    faq: {
      title: 'Preguntas frecuentes',
      items: [
        ['¿Es anónimo?', 'Sí. No hay cuentas, nombres ni perfiles: las notas se pegan sin firma y nadie ve quién escribió cada una.'],
        ['¿Necesito cuenta?', 'No. Entras a la heladera y pegas tu nota, sin registrarte ni iniciar sesión.'],
        ['¿Cuánto dura una nota?', 'Hasta siete días: se va desvaneciendo y después cae. Después puedes volver a verla en los recuerdos, de solo lectura.'],
        ['¿Qué pasa cuando la heladera se llena?', 'Hay espacio para 150 notas. Si llega una nueva y la heladera está llena, la nota más antigua cae para hacerle sitio.'],
        ['¿Puedo borrar mi nota?', 'Sí, desde el mismo navegador con el que la pegaste: usa «Retirar mi nota». Desaparece para todos, también de los recuerdos, y no se puede deshacer.'],
      ],
    },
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
    descriptions: {
      home: 'A shared fridge on the internet: a wall of anonymous notes, no account, that fall after seven days. Communal computing inspired by Spencer Chang.',
      about: 'How fridge-notes works: a shared fridge of anonymous notes, no account, that fall after seven days. Stamps instead of likes, and communal computing.',
    },
    about: 'About this fridge',
    faq: {
      title: 'Frequently asked questions',
      items: [
        ['Is it anonymous?', 'Yes. There are no accounts, names or profiles: notes are pinned unsigned and nobody sees who wrote each one.'],
        ['Do I need an account?', 'No. You walk up to the fridge and pin your note, with no sign-up and no login.'],
        ['How long does a note last?', 'Up to seven days: it gradually fades and then falls. Afterwards you can still find it in the memories, read-only.'],
        ['What happens when the fridge is full?', 'There is room for 150 notes. If a new one arrives and the fridge is full, the oldest note falls to make space.'],
        ['Can I delete my note?', 'Yes, from the same browser you pinned it with: use “Withdraw my note”. It disappears for everyone, memories included, and it cannot be undone.'],
      ],
    },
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

// The words crawlers and visitors without scripts read, as the paper cut-out of the error screens (ErrorPanel,
// public/404.html): torn paper, tape and a Win98 window, drawn by the .boot__* rules of index.html with names of
// their own, so the app stylesheet that loads beside a <noscript> cannot restyle it. A <noscript> keeps it out of the
// picture while the app loads: people with scripts see only the blurred kitchen, then the fridge. The paper colour is
// inline so it reads well before any style arrives.
const PAPER = 'background-color:#f5f1e8'

function rootContent(page: Page, locale: Locale, suffix: string): string {
  const text = TEXT[locale]
  const heading = page === 'about' ? `<h2>${escape(text.about)}</h2>` : ''
  const paragraphs = text.body[page].map((line) => `<p>${escape(line)}</p>`).join('')
  const faq = page === 'about'
    ? `<h2>${escape(text.faq.title)}</h2>` + text.faq.items.map(([q, a]) => `<h3>${escape(q)}</h3><p>${escape(a)}</p>`).join('')
    : ''
  const links = [['/', locale === 'es' ? 'Ver la heladera' : 'View the fridge'], ['/about', text.about]]
    .map(([path, label]) => `<a class="boot__chunk" href="${path}${suffix}">${escape(label)}</a>`)
    .join('')
  return `<noscript><main class="boot__card"><i class="boot__paper" aria-hidden="true"><i style="${PAPER}"></i></i>`
    + '<i class="boot__tape boot__tape--a" aria-hidden="true"></i><i class="boot__tape boot__tape--b" aria-hidden="true"></i>'
    + `<div class="boot__window" style="${PAPER};color:#000"><div class="boot__bar"><h1>${SITE}</h1></div>`
    + `<div class="boot__body">${heading}${paragraphs}${faq}<nav>${links}</nav></div></div></main></noscript>`
}

/** One JSON-LD node as a script; "<" is escaped so no text or address can close the script early. */
function jsonLd(node: object): string {
  return `<script type="application/ld+json">${JSON.stringify(node).replaceAll('<', '\\u003c')}</script>`
}

const OG_LOCALES: Record<Locale, string> = { es: 'es_419', en: 'en_US' }

function describePage(html: string, page: Page, locale: Locale, origin: string, indexable: boolean): string {
  const text = TEXT[locale]
  const suffix = locale === 'en' ? '?lang=en' : ''
  const path = `${origin}${page === 'about' ? '/about' : '/'}`
  const url = `${path}${suffix}`
  const title = PAGE_TITLES[locale][page]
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
  if (indexable) {
    tags.push(
      `<meta property="og:locale" content="${OG_LOCALES[locale]}">`,
      `<meta property="og:locale:alternate" content="${OG_LOCALES[locale === 'es' ? 'en' : 'es']}">`,
      // The Spanish and English versions of this page point at each other; the Spanish one is the default.
      `<link rel="alternate" hreflang="es" href="${escape(path)}">`,
      `<link rel="alternate" hreflang="en" href="${escape(`${path}?lang=en`)}">`,
      `<link rel="alternate" hreflang="x-default" href="${escape(path)}">`,
    )
  }
  if (indexable && page === 'home') {
    tags.push(jsonLd({
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: SITE,
      url: `${origin}/`,
      applicationCategory: 'SocialNetworkingApplication',
      operatingSystem: 'Web',
      isAccessibleForFree: true,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      inLanguage: ['es', 'en'],
      description,
    }))
  } else if (indexable) {
    tags.push(jsonLd({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: text.faq.items.map(([name, answer]) => ({ '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text: answer } })),
    }))
  }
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
    return page ? describePage(html, page, locale, options.origin, robotsTag(requestUrl) !== 'noindex') : html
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
    // Chat apps drop a big og:image (WhatsApp, over ~300 KB), so the preview is the compact JPEG.
    image.searchParams.set('type', 'jpeg')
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
      'og:image:type': 'image/jpeg',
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
