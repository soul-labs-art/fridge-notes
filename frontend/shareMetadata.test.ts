// @vitest-environment node
import { readFileSync } from 'node:fs'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { robotsTag, shareMetadata } from './shareMetadata.ts'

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
    expect(title(html)).toBe('fridge-notes · una heladera compartida para notas anónimas')
    expect(named(html, 'description')).toContain('heladera compartida para notas anónimas')
    expect(named(html, 'description')).toContain('Spencer Chang')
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
    expect(title(html)).toBe('fridge-notes · a shared fridge for anonymous notes')
    expect(named(html, 'description')).toContain('shared fridge for anonymous notes')
    expect(canonical(html)).toBe(`${origin}/?lang=en`)
    expect(property(html, 'og:url')).toBe(`${origin}/?lang=en`)
    expect(property(html, 'og:title')).toBe(title(html))
  })

  it('describes the about page in each language', async () => {
    const es = await render('/about')
    expect(es).toContain('<html lang="es">')
    expect(title(es)).toBe('Sobre esta heladera · fridge-notes')
    expect(canonical(es)).toBe(`${origin}/about`)
    expect(property(es, 'og:url')).toBe(`${origin}/about`)
    expect(named(es, 'description')).not.toBe(named(await render('/'), 'description'))

    const en = await render('/about?lang=en')
    expect(en).toContain('<html lang="en">')
    expect(title(en)).toBe('About this fridge · fridge-notes')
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
    expect(property(html, 'og:image')).toBe(`${meta.image}&lang=es`)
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
