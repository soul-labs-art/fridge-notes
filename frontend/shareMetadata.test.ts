// @vitest-environment node
import { readFileSync } from 'node:fs'

import { afterEach, describe, expect, it, vi } from 'vitest'

import en from './src/i18n/locales/en.ts'
import es from './src/i18n/locales/es.ts'
import { robotsTag, shareMetadata } from './shareMetadata.ts'
import config from './vite.config.ts'

const template = readFileSync(new URL('./index.html', import.meta.url), 'utf8')
const origin = 'https://fridge.test'
const api = 'http://api.test:8000'
const noteId = '0f8fad5b-d9cb-469f-a165-70867728950e'

const meta = {
  title: 'Una nota en la heladera · fridge-notes',
  description: 'Hecho con amor desde un banco del internet',
  url: `${origin}/n/${noteId}`,
  image: `${origin}/api/fridges/global/share/image?note=${noteId}&format=wide`,
  width: 1200,
  height: 630,
}

function stubApi(response: Response | Error = Response.json(meta)) {
  const fetchMock = vi.fn<typeof fetch>(async () => {
    if (response instanceof Error) throw response
    return response.clone()
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const render = (url: string, acceptLanguage?: string) => shareMetadata(template, url, api, { origin, acceptLanguage })
const decode = (value: string | undefined) => value?.replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&amp;', '&')
const tag = (html: string, pattern: RegExp) => decode(html.match(pattern)?.[1])
const title = (html: string) => tag(html, /<title>([^<]*)<\/title>/)
const named = (html: string, name: string) => tag(html, new RegExp(`<meta name="${name}" content="([^"]*)"`))
const property = (html: string, name: string) => tag(html, new RegExp(`<meta property="${name}" content="([^"]*)"`))
const canonical = (html: string) => tag(html, /<link rel="canonical" href="([^"]*)"/)
const root = (html: string) => /<div id="root">([\s\S]*?)<\/div>\s*<script/.exec(html)?.[1] ?? ''
const count = (html: string, text: string) => html.split(text).length - 1

afterEach(() => vi.unstubAllGlobals())

describe('the template', () => {
  it('is Spanish by default', () => {
    expect(template).toContain('<html lang="es">')
  })
})

describe('home and about metadata', () => {
  it('describes the home page in Spanish with its canonical address', async () => {
    const fetchMock = stubApi()
    const html = await render('/')
    expect(html).toContain('<html lang="es">')
    expect(title(html)).toBe('fridge-notes · notas anónimas en una heladera compartida')
    expect(named(html, 'description')).toBe('Una heladera compartida en internet: un muro de notas anónimas, sin cuenta, que caen a los siete días. Communal computing inspirado en Spencer Chang.')
    expect(canonical(html)).toBe(`${origin}/`)
    expect(property(html, 'og:title')).toBe(title(html))
    expect(property(html, 'og:description')).toBe(named(html, 'description'))
    expect(property(html, 'og:url')).toBe(`${origin}/`)
    expect(property(html, 'og:type')).toBe('website')
    expect(property(html, 'og:site_name')).toBe('fridge-notes')
    expect(named(html, 'twitter:card')).toBe('summary')
    // No static card exists, and none is made from live notes.
    expect(html).not.toContain('og:image')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('describes the home page in English with ?lang=en', async () => {
    const html = await render('/?lang=en')
    expect(html).toContain('<html lang="en">')
    expect(title(html)).toBe('fridge-notes · anonymous notes on a shared fridge')
    expect(named(html, 'description')).toBe('A shared fridge on the internet: a wall of anonymous notes, no account, that fall after seven days. Communal computing inspired by Spencer Chang.')
    expect(canonical(html)).toBe(`${origin}/?lang=en`)
    expect(property(html, 'og:url')).toBe(`${origin}/?lang=en`)
    expect(property(html, 'og:title')).toBe(title(html))
  })

  it('describes the about page in each language', async () => {
    const es = await render('/about')
    expect(es).toContain('<html lang="es">')
    expect(title(es)).toBe('Sobre esta heladera: notas anónimas · fridge-notes')
    expect(named(es, 'description')).toBe('Cómo funciona fridge-notes: una heladera compartida de notas anónimas, sin cuenta, que caen a los siete días. Sellos en vez de likes y communal computing.')
    expect(canonical(es)).toBe(`${origin}/about`)
    expect(property(es, 'og:url')).toBe(`${origin}/about`)
    expect(named(es, 'description')).not.toBe(named(await render('/'), 'description'))

    const en = await render('/about?lang=en')
    expect(en).toContain('<html lang="en">')
    expect(title(en)).toBe('About this fridge: anonymous notes · fridge-notes')
    expect(named(en, 'description')).toBe('How fridge-notes works: a shared fridge of anonymous notes, no account, that fall after seven days. Stamps instead of likes, and communal computing.')
    expect(canonical(en)).toBe(`${origin}/about?lang=en`)
    expect(property(en, 'og:url')).toBe(`${origin}/about?lang=en`)
  })

  it('canonicalises tracking parameters, trailing slashes and unknown languages', async () => {
    expect(canonical(await render('/about/?utm_source=x'))).toBe(`${origin}/about`)
    expect(canonical(await render('/?utm_source=x'))).toBe(`${origin}/`)
    const unknown = await render('/?lang=fr')
    expect(unknown).toContain('<html lang="es">')
    expect(canonical(unknown)).toBe(`${origin}/`)
    expect(canonical(await render('/?lang=EN'))).toBe(`${origin}/?lang=en`)
  })

  it('writes each tag once', async () => {
    const html = await render('/')
    for (const text of ['<title>', 'name="description"', 'rel="canonical"', 'property="og:title"', 'name="twitter:card"']) {
      expect(count(html, text)).toBe(1)
    }
  })

  it('escapes the origin it was given', async () => {
    const html = await shareMetadata(template, '/', api, { origin: 'https://fridge.test/"><x' })
    expect(html).not.toContain('"><x')
  })
})

describe('the site name and icons (index.html)', () => {
  const nodes = (html: string) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((match) => JSON.parse(match[1]!))

  it('declares one WebSite node on the home page, exactly once and unchanged', async () => {
    stubApi()
    for (const url of ['/', '/?lang=en']) {
      expect(nodes(await render(url)).filter((node) => node['@type'] === 'WebSite')).toEqual([{
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: 'fridge-notes',
        alternateName: ['Fridge Notes', 'fridge-notes.soul-labs.art'],
        url: 'https://fridge-notes.soul-labs.art/',
      }])
    }
  })

  it('keeps it once on the other pages without breaking their metadata', async () => {
    stubApi()
    for (const url of ['/about', `/n/${noteId}`, '/?at=2026-01-01T00:00:00Z']) {
      const html = await render(url)
      expect(nodes(html).filter((node) => node['@type'] === 'WebSite')).toHaveLength(1)
      expect(property(html, 'og:title')).toBeTruthy()
    }
  })

  it('links the SVG first, then the raster icons Google can read, and the Apple touch icon', () => {
    const links = [...template.matchAll(/<link rel="(?:icon|apple-touch-icon)"[^>]*>/g)].map((match) => match[0])
    expect(links).toEqual([
      '<link rel="icon" type="image/svg+xml" href="/favicon.svg" />',
      '<link rel="icon" type="image/png" sizes="48x48" href="/favicon-48.png" />',
      '<link rel="icon" type="image/png" sizes="96x96" href="/favicon-96.png" />',
      '<link rel="icon" type="image/png" sizes="192x192" href="/favicon-192.png" />',
      '<link rel="icon" href="/favicon.ico" sizes="any" />',
      '<link rel="apple-touch-icon" href="/apple-touch-icon.png" />',
    ])
  })
})

describe('language versions', () => {
  const alternates = (html: string) => [...html.matchAll(/<link rel="alternate" hreflang="([^"]*)" href="([^"]*)">/g)].map((match) => [match[1], decode(match[2])])
  const locales = (html: string) => [...html.matchAll(/<meta property="og:locale(?::alternate)?" content="([^"]*)">/g)].map((match) => match[0])

  it.each([['/', ''], ['/about', '/about']])('links the es, en and x-default versions of %s from both languages', async (path, page) => {
    for (const url of [path, `${path}?lang=en`]) {
      expect(alternates(await render(url))).toEqual([
        ['es', `${origin}${page || '/'}`],
        ['en', `${origin}${page || '/'}?lang=en`],
        ['x-default', `${origin}${page || '/'}`],
      ])
    }
  })

  it('says the locale of the page and offers the other one', async () => {
    expect(locales(await render('/'))).toEqual([
      '<meta property="og:locale" content="es_419">',
      '<meta property="og:locale:alternate" content="en_US">',
    ])
    expect(locales(await render('/about?lang=en'))).toEqual([
      '<meta property="og:locale" content="en_US">',
      '<meta property="og:locale:alternate" content="es_419">',
    ])
  })

  it('keeps each canonical on its own language and never adds the tags to noindex pages', async () => {
    expect(canonical(await render('/?lang=en'))).toBe(`${origin}/?lang=en`)
    stubApi()
    for (const url of [`/n/${noteId}`, '/?at=2026-01-01T00:00:00Z', '/_render/share']) {
      const html = await render(url)
      expect(alternates(html)).toEqual([])
      expect(locales(html)).toEqual([])
    }
  })
})

describe('noindex at parameters', () => {
  it.each(['/?at=', '/about?at=2026-01-01T00:00:00Z', '/about?at='])(
    'keeps %s noindex without indexable-only metadata, while preserving its page metadata',
    async (url) => {
      const fetchMock = stubApi()
      const html = await render(url)
      const about = url.startsWith('/about')
      expect(robotsTag(url)).toBe('noindex')
      expect(title(html)).toBe(about ? 'Sobre esta heladera: notas anónimas · fridge-notes' : 'fridge-notes · notas anónimas en una heladera compartida')
      expect(canonical(html)).toBe(`${origin}${about ? '/about' : '/'}`)
      expect(property(html, 'og:title')).toBe(title(html))
      expect(property(html, 'og:url')).toBe(canonical(html))
      expect(fetchMock).not.toHaveBeenCalled()
      expect(html).not.toContain('hreflang=')
      expect(html).not.toContain('property="og:locale')
      const nodes = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((match) => JSON.parse(match[1]!))
      expect(nodes.map((node) => node['@type'])).toEqual(['WebSite'])
    },
  )
})

describe('structured data per page', () => {
  const nodes = (html: string) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((match) => JSON.parse(match[1]!))
  const ofType = (html: string, type: string) => nodes(html).filter((node) => node['@type'] === type)

  it('adds a WebApplication to the home page beside the single WebSite', async () => {
    for (const [url, description] of [['/', named(await render('/'), 'description')], ['/?lang=en', named(await render('/?lang=en'), 'description')]]) {
      const html = await render(url!)
      expect(ofType(html, 'WebSite')).toHaveLength(1)
      expect(ofType(html, 'WebApplication')).toEqual([{
        '@context': 'https://schema.org',
        '@type': 'WebApplication',
        name: 'fridge-notes',
        url: `${origin}/`,
        applicationCategory: 'SocialNetworkingApplication',
        operatingSystem: 'Web',
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        inLanguage: ['es', 'en'],
        description,
      }])
      expect(ofType(html, 'FAQPage')).toEqual([])
    }
  })

  it.each([['/about', es], ['/about?lang=en', en]])('adds a FAQPage on %s whose questions are the visible ones', async (url, locale) => {
    const html = await render(url)
    expect(ofType(html, 'WebSite')).toHaveLength(1)
    expect(ofType(html, 'WebApplication')).toEqual([])
    const credits = locale.credits as Record<string, string>
    expect(ofType(html, 'FAQPage')).toEqual([{
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: [1, 2, 3, 4, 5].map((n) => ({
        '@type': 'Question',
        name: credits[`faqQ${n}`],
        acceptedAnswer: { '@type': 'Answer', text: credits[`faqA${n}`] },
      })),
    }])
  })

  it('keeps the notes and memories with the WebSite only, and cannot be closed early by the origin', async () => {
    stubApi()
    for (const url of [`/n/${noteId}`, '/?at=2026-01-01T00:00:00Z']) {
      expect(nodes(await render(url)).map((node) => node['@type'])).toEqual(['WebSite'])
    }
    const hostile = await shareMetadata(template, '/', api, { origin: 'https://fridge.test/</script><x' })
    expect(hostile).not.toContain('</script><x')
    expect(ofType(hostile, 'WebApplication')[0]?.url).toBe('https://fridge.test/</script><x/')
  })

  it('writes the about text and its questions into the noscript fallback', async () => {
    for (const [url, locale] of [['/about', es], ['/about?lang=en', en]] as const) {
      const fallback = root(await render(url))
      const credits = locale.credits as Record<string, string>
      expect(fallback).toContain(`<h2>${credits.faqTitle}</h2>`)
      for (const n of [1, 2, 3, 4, 5]) {
        expect(decode(fallback)).toContain(credits[`faqQ${n}`])
        expect(decode(fallback)).toContain(credits[`faqA${n}`])
      }
    }
  })
})

describe('the first paint (index.html)', () => {
  const head = template.slice(0, template.indexOf('</head>'))
  const critical = /<style>([\s\S]*?)<\/style>/.exec(head)?.[1] ?? ''
  const preloads = [...head.matchAll(/<link rel="preload"[^>]*>/g)].map((match) => match[0])
  const lqips = [...critical.matchAll(/data:image\/webp;base64,([A-Za-z0-9+/=]+)/g)].map((match) => Buffer.from(match[1]!, 'base64'))

  it('carries the Google Search Console verification tag, also after metadata injection', () => {
    const tag = '<meta name="google-site-verification" content="CWDyRY4Ghgm8LQT6NLx9at58WIydLNHCULLLxn7J3G0" />'
    expect(head).toContain(tag)
  })

  it('paints the page from an inline style that arrives before the script and the stylesheet', () => {
    expect(critical).not.toBe('')
    expect(template.indexOf('<style>')).toBeLessThan(template.indexOf('<script'))
    expect(critical).toMatch(/html\s*{[^}]*background/)
    // The first frame is never solid wood brown (or white): the kitchen is already there.
    expect(critical).not.toMatch(/#5b4630/i)
    expect(critical.length).toBeLessThan(12_000)
  })

  it('carries a tiny blurred kitchen and fridge as inline WebP pictures', () => {
    // The kitchen for a wide window, the kitchen for a tall one and the fridge.
    expect(lqips.length).toBeGreaterThanOrEqual(3)
    for (const picture of lqips) {
      expect(picture.subarray(0, 4).toString()).toBe('RIFF')
      expect(picture.subarray(8, 12).toString()).toBe('WEBP')
      expect(picture.length).toBeLessThan(2048)
    }
    expect(critical).toMatch(/filter:\s*blur\(/)
    expect(critical).toMatch(/max-aspect-ratio:\s*1\/1/)
  })

  it('lays the backdrop over the app, lets every pointer through and fades it out', () => {
    const boot = /\.boot\s*{([^}]*)}/.exec(critical)?.[1] ?? ''
    expect(boot).toMatch(/position:fixed/)
    expect(Number(/z-index:(\d+)/.exec(boot)?.[1])).toBeGreaterThanOrEqual(100)
    expect(boot).toContain('pointer-events:none')
    expect(boot).toMatch(/transition:opacity \.4s/)
    expect(critical).toMatch(/\.boot--leaving\s*{opacity:0}/)
    expect(critical).toMatch(/prefers-reduced-motion:\s*reduce\)\s*{\s*\.boot\s*{transition:none}/)
  })

  it('puts the backdrop before #root, where React never clears it', () => {
    const backdrop = template.indexOf('class="boot"')
    expect(backdrop).toBeGreaterThan(template.indexOf('<body'))
    expect(backdrop).toBeLessThan(template.indexOf('<div id="root">'))
    expect(template).toMatch(/class="boot"[^>]*aria-hidden="true"/)
  })

  it('preloads the photos of this screen at high priority, ahead of the script', () => {
    const wanted: Record<string, RegExp | null> = {
      '/collage/kitchen-blur3-v2.webp': /media="not all and \(max-aspect-ratio: 1\/1\)"/,
      '/collage/kitchen-mobile-blur3-v2.webp': /media="\(max-aspect-ratio: 1\/1\)"/,
      '/collage/fridge.webp': null,
    }
    for (const [href, media] of Object.entries(wanted)) {
      const link = preloads.find((item) => item.includes(`href="${href}"`))
      expect(link, href).toBeDefined()
      expect(link).toContain('as="image"')
      expect(link).toContain('type="image/webp"')
      expect(link).toContain('fetchpriority="high"')
      if (media) expect(link).toMatch(media)
      else expect(link).not.toContain('media=')
      expect(template.indexOf(link!)).toBeLessThan(template.indexOf('<script'))
    }
  })
})

describe('the built page and its stylesheet', () => {
  type Plugin = { name: string; apply?: string; transformIndexHtml?: { order: string; handler: (html: string) => string } }
  const plugin = (config.plugins as Plugin[]).find((item) => item.name === 'fridge-async-stylesheet')
  const built = '<head><link rel="stylesheet" crossorigin href="/assets/index-abc.css"></head>'

  it('loads the app stylesheet without blocking the first paint, and normally when scripts are off', () => {
    expect(plugin?.apply).toBe('build')
    expect(plugin!.transformIndexHtml!.order).toBe('post')
    const html = plugin!.transformIndexHtml!.handler(built)
    expect(html).toContain(
      '<link rel="stylesheet" crossorigin href="/assets/index-abc.css" media="print" onload="this.media=\'all\'">',
    )
    expect(html).toContain('<noscript><link rel="stylesheet" crossorigin href="/assets/index-abc.css"></noscript>')
  })

  it('leaves a page without a stylesheet link alone', () => {
    expect(plugin!.transformIndexHtml!.handler('<head></head>')).toBe('<head></head>')
  })
})

describe('crawlable content inside #root', () => {
  it('has a heading, a short Spanish description and real links', async () => {
    const content = root(await render('/'))
    expect(content).toMatch(/<h1[^>]*>fridge-notes<\/h1>/)
    expect(content).toContain('heladera')
    expect(content).toContain('siete días')
    expect(content).toContain('Spencer Chang')
    expect(content).toMatch(/<a [^>]*href="\/"/)
    expect(content).toMatch(/<a [^>]*href="\/about"/)
    expect(content.length).toBeLessThan(2500)
  })

  it('is plain visible text styled inline, never hidden', async () => {
    const content = root(await render('/'))
    expect(content).toContain('style="')
    expect(content).not.toMatch(/display:\s*none|visibility:\s*hidden|text-indent|left:\s*-|clip/i)
  })

  it('sits in a <noscript>, so people with scripts see only the blurred kitchen while the app loads', async () => {
    const html = await render('/')
    const content = root(html)
    expect(content).toMatch(/^<noscript>[\s\S]*<\/noscript>$/)
    expect(content.replace(/<noscript>[\s\S]*<\/noscript>/, '')).toBe('')
    expect(html.replace(/<noscript>[\s\S]*?<\/noscript>/g, '')).not.toContain('<h1')
    expect(html.replace(/<noscript>[\s\S]*?<\/noscript>/g, '')).not.toContain('<main class="boot__card"')
  })

  it('is a small paper card of the collage for them, not text on the wall brown', async () => {
    const content = root(await render('/'))
    expect(content).toMatch(/<main class="boot__card"/)
    expect(content).toContain('#f5f1e8')
    expect(content).not.toContain('#5b4630')
  })

  it('is covered by the page style: a fixed paper card above the backdrop', () => {
    const critical = /<style>([\s\S]*?)<\/style>/.exec(template)?.[1] ?? ''
    const card = /\.boot__card\s*{([^}]*)}/.exec(critical)?.[1] ?? ''
    expect(card).toContain('position:fixed')
    const z = (rule: string) => Number(/z-index:(\d+)/.exec(rule)?.[1])
    expect(z(card)).toBeGreaterThan(z(/\.boot\s*{([^}]*)}/.exec(critical)?.[1] ?? ''))
  })

  describe('the same paper cut-out as the error screens (ErrorPanel, 404.html)', () => {
    const critical = /<style>([\s\S]*?)<\/style>/.exec(template)?.[1] ?? ''
    const squash = (css: string) => css.replace(/\s+/g, '')
    const rule = (selector: string) => squash(new RegExp(`${selector.replaceAll('.', '\\.')}\\s*{([^}]*)}`).exec(critical)?.[1] ?? '')
    const shapes = readFileSync(new URL('./src/styles/collage-shapes.css', import.meta.url), 'utf8')
    const collage = readFileSync(new URL('./src/styles/collage.css', import.meta.url), 'utf8')

    it('is torn paper, two strips of tape, a title bar with the name and a window body with the text and the links', async () => {
      const content = root(await render('/about'))
      expect(content).toMatch(/<main class="boot__card">\s*<i class="boot__paper"[^>]*><i[^>]*><\/i><\/i>/)
      expect(count(content, 'class="boot__tape boot__tape--')).toBe(2)
      expect(content).toMatch(/<div class="boot__bar"[^>]*><h1>fridge-notes<\/h1><\/div>/)
      expect(content).toMatch(/<div class="boot__body">[\s\S]*<h2>Sobre esta heladera<\/h2>[\s\S]*<nav>[\s\S]*<\/nav><\/div>/)
      expect(content).toMatch(/<a class="boot__chunk" href="\/">Ver la heladera<\/a>/)
      expect(content).toMatch(/<a class="boot__chunk" href="\/about">Sobre esta heladera<\/a>/)
      expect(content).not.toMatch(/<script/i)
    })

    it('uses names of its own, so the app stylesheet that loads beside <noscript> cannot restyle it', async () => {
      const classes = [...root(await render('/')).matchAll(/class="([^"]*)"/g)].flatMap((match) => match[1]!.split(' '))
      expect(classes.length).toBeGreaterThan(5)
      for (const name of classes) expect(name, name).toMatch(/^boot__/)
    })

    it('cuts the paper with the torn edge of collage-shapes.css and lifts it with the same shadow and margin', () => {
      const polygon = /--torn-edge:\s*(polygon\([^;]*\));/.exec(shapes)?.[1]
      expect(polygon).toBeTruthy()
      expect(critical).toContain(`--torn-edge:${polygon}`)
      expect(rule('.boot__paper')).toContain('inset:-13px')
      expect(rule('.boot__paper')).toContain(squash('filter:drop-shadow(0 5px 6px rgba(0,0,0,0.5))'))
      expect(rule('.boot__paper>i')).toContain('clip-path:var(--torn-edge)')
      expect(rule('.boot__paper>i')).toContain('radial-gradient(rgba(60,50,40,0.22)0.7px,transparent0.9px)00/3px3px')
    })

    it('prints the same grid over the window as .cut::after', () => {
      const layers = squash(/\.cut::after\s*{[^}]*background-image:([^;]*);/.exec(collage)?.[1] ?? '')
      expect(layers).toContain('repeating-conic-gradient')
      expect(squash(critical)).toContain(layers)
      const grid = rule('.boot__card::after')
      expect(grid).toContain('background-size:3px3px,16px16px,auto,auto')
      expect(grid).toContain('mix-blend-mode:multiply')
      expect(grid).toContain('pointer-events:none')
    })

    it('tapes the paper like the collage: the tape photo, 92 by 26, tilted 34 degrees to each side', () => {
      expect(rule('.boot__tape')).toContain('url(/collage/fasteners/tape.webp)')
      expect(rule('.boot__tape')).toContain('width:92px')
      expect(rule('.boot__tape')).toContain('height:26px')
      expect(rule('.boot__tape--a')).toContain('rotate(-34deg)')
      expect(rule('.boot__tape--b')).toContain('rotate(34deg)')
    })

    it('has the Win98 title bar and the green button of the error screens', () => {
      expect(rule('.boot__bar')).toContain('background:linear-gradient(90deg,#000080,#1084d0)')
      expect(rule('.boot__bar')).toContain('height:26px')
      expect(rule('.boot__bar')).toContain('color:#fff')
      expect(rule('.boot__chunk')).toContain('background:#9ee6b8')
      expect(rule('.boot__chunk')).toContain('min-height:44px')
      expect(rule('.boot__card')).toContain('width:min(29rem,calc(100%-56px))')
    })

    it('stays centred in the window, even tall, and above the backdrop', () => {
      const card = rule('.boot__card')
      expect(card).toContain('position:fixed')
      expect(card).toContain('isolation:isolate')
      expect(card).toMatch(/left:50%;top:50%;.*transform:translate\(-50%,-50%\)/)
      expect(rule('.boot__body')).toMatch(/max-height:calc\(100vh-\d+px\);overflow:auto/)
    })
  })

  it('follows the language in its links', async () => {
    const content = root(await render('/?lang=en'))
    expect(content).toContain('shared fridge')
    expect(content).toMatch(/<a [^>]*href="\/\?lang=en"/)
    expect(content).toMatch(/<a [^>]*href="\/about\?lang=en"/)
  })

  it('gives the about page its own text', async () => {
    const home = root(await render('/'))
    const about = root(await render('/about'))
    expect(about).toMatch(/<h1[^>]*>fridge-notes<\/h1>/)
    expect(about).not.toBe(home)
    expect(about).toContain('Sobre esta heladera')
  })

  it('leaves the rest of the document untouched', async () => {
    const html = await render('/')
    expect(html).toContain('<script type="module" src="/src/main.tsx"></script>')
    expect(html).toContain('<meta name="viewport"')
  })
})

describe('note links and memories', () => {
  it('keeps the share metadata of /n/<id> and does not describe the home page', async () => {
    const fetchMock = stubApi()
    const html = await render(`/n/${noteId}`)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0]![0])).toBe(`${api}/api/fridges/global/share/metadata?note=${noteId}`)
    expect(property(html, 'og:title')).toBe(meta.title)
    expect(property(html, 'og:description')).toBe(meta.description)
    expect(property(html, 'og:url')).toBe(meta.url)
    expect(property(html, 'og:image')).toBe(`${meta.image}&lang=es&type=jpeg`)
    expect(property(html, 'og:image:type')).toBe('image/jpeg')
    expect(property(html, 'og:image:width')).toBe('1200')
    expect(property(html, 'og:image:height')).toBe('630')
    expect(property(html, 'og:type')).toBe('website')
    expect(named(html, 'twitter:card')).toBe('summary_large_image')
    expect(title(html)).toBe('fridge-notes')
    expect(html).not.toContain('rel="canonical"')
    expect(html).not.toContain('name="description"')
    expect(root(html)).toBe('')
  })

  it('keeps the share metadata of ?at= and its language', async () => {
    const fetchMock = stubApi(Response.json({ ...meta, url: `${origin}/?at=2026-12-27T00%3A00%3A00%2B00%3A00` }))
    const html = await render('/?at=2026-12-27T00:00:00Z&lang=en&card=2')
    expect(String(fetchMock.mock.calls[0]![0])).toBe(
      `${api}/api/fridges/global/share/metadata?at=2026-12-27T00%3A00%3A00Z&lang=en`,
    )
    expect(html).toContain('<html lang="en">')
    expect(property(html, 'og:url')).toBe(`${origin}/?at=2026-12-27T00%3A00%3A00%2B00%3A00&lang=en&card=2`)
    expect(property(html, 'og:image')).toContain('lang=en')
    expect(property(html, 'og:image')).toContain('card=2')
    expect(property(html, 'og:image')).toContain('type=jpeg')
    expect(title(html)).toBe('fridge-notes')
    expect(html).not.toContain('rel="canonical"')
    expect(root(html)).toBe('')
  })

  it('serves the plain page when the API is down or refuses', async () => {
    stubApi(new Error('down'))
    const down = await render(`/n/${noteId}`)
    expect(down).toBe(template)
    stubApi(new Response('nope', { status: 404 }))
    expect(await render('/?at=2026-12-27T00:00:00Z')).toBe(template)
  })

  it('leaves other routes alone apart from the language', async () => {
    const fetchMock = stubApi()
    expect(await render('/_render/share')).toBe(template)
    expect(await render('/n/not-a-note')).toBe(template)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('the visitor language sent to the API', () => {
  it('forwards Accept-Language and nothing else', async () => {
    const fetchMock = stubApi()
    await render(`/n/${noteId}`, 'en-GB,en;q=0.8')
    const init = fetchMock.mock.calls[0]![1]
    expect(init?.headers).toEqual({ 'Accept-Language': 'en-GB,en;q=0.8' })
  })

  it('sends no language header when the visitor has none', async () => {
    const fetchMock = stubApi()
    await render('/?at=2026-12-27T00:00:00Z')
    const init = fetchMock.mock.calls[0]![1]
    expect(init?.headers ?? {}).toEqual({})
  })
})

describe('robotsTag', () => {
  it.each([
    [`/n/${noteId}`],
    ['/n/test'],
    ['/?at=2026-12-27T00:00:00Z'],
    ['/about?at=2026-12-27T00:00:00Z'],
    ['/_render/share?slug=global'],
    ['/_render/anything'],
  ])('keeps %s out of search results', (url) => {
    expect(robotsTag(url)).toBe('noindex')
  })

  it.each([['/'], ['/about'], ['/?lang=en'], ['/about?lang=en'], ['/robots.txt'], ['/api/fridges/global']])(
    'says nothing about %s',
    (url) => {
      expect(robotsTag(url)).toBeUndefined()
    },
  )
})
