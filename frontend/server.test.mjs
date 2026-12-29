// @vitest-environment node
import { readFileSync } from 'node:fs'
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { createServer } from './server.mjs'

const here = (path) => fileURLToPath(new URL(path, import.meta.url))
const noteId = '0f8fad5b-d9cb-469f-a165-70867728950e'
const origin = 'https://fridge.test'

let scratch
let apiServer
let web
let base
/** What the fake API received, newest last. */
const seen = []

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)))

beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'fridge-server-'))
  const dist = join(scratch, 'dist')
  await mkdir(join(dist, 'assets'), { recursive: true })
  // The build copies public/ next to index.html; the test does the same with the real files.
  await cp(here('./index.html'), join(dist, 'index.html'))
  await cp(here('./public/404.html'), join(dist, '404.html'))
  await cp(here('./public/robots.txt'), join(dist, 'robots.txt'))
  await cp(here('./public/sitemap.xml'), join(dist, 'sitemap.xml'))
  for (const icon of ['favicon.ico', 'favicon-48.png', 'favicon-96.png', 'favicon-192.png', 'apple-touch-icon.png']) {
    await cp(here(`./public/${icon}`), join(dist, icon))
  }
  await mkdir(join(dist, 'collage'), { recursive: true })
  await writeFile(join(dist, 'assets', 'app-abc123.js'), 'console.log(1)')
  await writeFile(join(dist, 'collage', 'kitchen.webp'), 'RIFF....WEBP')

  apiServer = http.createServer((req, res) => {
    seen.push({ url: req.url, headers: req.headers })
    if (req.url.startsWith('/api/fridges/global/share/metadata')) {
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({
        title: 'Una nota en la heladera · fridge-notes',
        description: 'Hecho con amor desde un banco del internet',
        url: `${origin}/n/${noteId}`,
        image: `${origin}/api/fridges/global/share/image?note=${noteId}&format=wide`,
        width: 1200,
        height: 630,
      }))
    } else if (req.url === '/api/catalog') {
      res.setHeader('content-type', 'application/json')
      res.end('{"ok":true}')
    } else {
      res.statusCode = 404
      res.setHeader('content-type', 'application/json')
      res.end('{"detail":"api says no"}')
    }
  })
  const apiPort = await listen(apiServer)
  web = await createServer({ api: `http://127.0.0.1:${apiPort}`, origin, dist })
  base = `http://127.0.0.1:${await listen(web)}`
})

afterAll(async () => {
  web?.close()
  apiServer?.close()
  if (scratch) await rm(scratch, { recursive: true, force: true })
})

const get = async (path, init) => {
  const response = await fetch(base + path, { redirect: 'manual', ...init })
  return { response, status: response.status, text: await response.text() }
}
const title = (html) => /<title>([^<]*)<\/title>/.exec(html)?.[1]
const canonical = (html) => /<link rel="canonical" href="([^"]*)"/.exec(html)?.[1]
const root = (html) => /<div id="root">([\s\S]*?)<\/div>\s*<script/.exec(html)?.[1] ?? ''

describe('the app routes', () => {
  it('serves the home page with metadata and crawlable text, indexable', async () => {
    const { response, status, text } = await get('/')
    expect(status).toBe(200)
    expect(response.headers.get('content-type')).toMatch(/^text\/html; charset=utf-8/)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('x-robots-tag')).toBeNull()
    expect(text).toContain('<html lang="es">')
    expect(title(text)).toContain('fridge-notes')
    expect(canonical(text)).toBe(`${origin}/`)
    expect(root(text)).toMatch(/<h1[^>]*>fridge-notes<\/h1>/)
  })

  it('serves /about and the English variants indexable', async () => {
    const about = await get('/about')
    expect(about.status).toBe(200)
    expect(about.response.headers.get('x-robots-tag')).toBeNull()
    expect(canonical(about.text)).toBe(`${origin}/about`)
    const english = await get('/?lang=en')
    expect(english.status).toBe(200)
    expect(english.text).toContain('<html lang="en">')
    expect(canonical(english.text)).toBe(`${origin}/?lang=en`)
    expect(english.response.headers.get('x-robots-tag')).toBeNull()
    for (const page of [about, english]) {
      expect([...page.text.matchAll(/hreflang="([^"]*)"/g)].map((match) => match[1])).toEqual(['es', 'en', 'x-default'])
    }
    expect(about.text).toContain('"@type":"FAQPage"')
  })

  it('keeps notes out of search results but still gives social bots their tags', async () => {
    const { response, status, text } = await get(`/n/${noteId}`)
    expect(status).toBe(200)
    expect(response.headers.get('x-robots-tag')).toBe('noindex')
    expect(text).toContain('<meta property="og:title" content="Una nota en la heladera · fridge-notes">')
    expect(text).toContain('og:image')
    expect(text).not.toContain('rel="canonical"')
    const unknown = await get('/n/test')
    expect(unknown.status).toBe(200)
    expect(unknown.response.headers.get('x-robots-tag')).toBe('noindex')
  })

  it('keeps memories out of search results', async () => {
    const { response, status, text } = await get('/?at=2026-12-27T00:00:00Z')
    expect(status).toBe(200)
    expect(response.headers.get('x-robots-tag')).toBe('noindex')
    expect(text).toContain('og:image')
  })

  it.each(['/?at=', '/about?at=2026-01-01T00:00:00Z', '/about?at='])(
    'serves %s noindex without indexable-only metadata',
    async (url) => {
      const { response, status, text } = await get(url)
      expect(status).toBe(200)
      expect(response.headers.get('x-robots-tag')).toBe('noindex')
      const about = url.startsWith('/about')
      expect(title(text)).toBe(about ? 'Sobre esta heladera: notas anónimas · fridge-notes' : 'fridge-notes · notas anónimas en una heladera compartida')
      expect(canonical(text)).toBe(`${origin}${about ? '/about' : '/'}`)
      expect(text).not.toContain('hreflang=')
      expect(text).not.toContain('property="og:locale')
      const nodes = [...text.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((match) => JSON.parse(match[1]))
      expect(nodes.map((node) => node['@type'])).toEqual(['WebSite'])
    },
  )

  it('keeps the renderer page out of search results', async () => {
    const { response, status } = await get('/_render/share?slug=global')
    expect(status).toBe(200)
    expect(response.headers.get('x-robots-tag')).toBe('noindex')
  })

  it('forwards only the visitor language to the API', async () => {
    seen.length = 0
    await get(`/n/${noteId}`, { headers: { 'Accept-Language': 'en-GB,en;q=0.8', 'X-Forwarded-For': '203.0.113.9', Cookie: 'a=b' } })
    const call = seen.find((item) => item.url.includes('/share/metadata'))
    expect(call.headers['accept-language']).toBe('en-GB,en;q=0.8')
    expect(call.headers['x-forwarded-for']).toBeUndefined()
    expect(call.headers.cookie).toBeUndefined()
  })
})

describe('files', () => {
  it('serves robots.txt', async () => {
    const { response, status, text } = await get('/robots.txt')
    expect(status).toBe(200)
    expect(response.headers.get('content-type')).toMatch(/^text\/plain/)
    expect(text).toMatch(/^User-agent: \*$/m)
    expect(text).toMatch(/^Allow: \/$/m)
    expect(text).toMatch(/^Disallow: \/_render\/$/m)
    expect(text).toMatch(/^Sitemap: https:\/\/fridge-notes\.soul-labs\.art\/sitemap\.xml$/m)
  })

  it('serves a sitemap with both pages in both languages, each with its alternates and a date', async () => {
    const { response, status, text } = await get('/sitemap.xml')
    expect(status).toBe(200)
    expect(response.headers.get('content-type')).toMatch(/xml/)
    expect(text).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9" xmlns:xhtml="http:\/\/www\.w3\.org\/1999\/xhtml">/)
    expect(text.trimEnd().endsWith('</urlset>')).toBe(true)
    // Every opened element is closed: no stray or missing tag.
    const stack = []
    for (const [, close, name, selfClosing] of text.matchAll(/<(\/?)([A-Za-z:]+)[^>]*?(\/?)>/g)) {
      if (selfClosing) continue
      if (close) expect(stack.pop()).toBe(name)
      else stack.push(name)
    }
    expect(stack).toEqual([])

    const site = 'https://fridge-notes.soul-labs.art'
    const urls = [...text.matchAll(/<url>([\s\S]*?)<\/url>/g)].map((match) => match[1])
    expect(urls.map((url) => /<loc>([^<]*)<\/loc>/.exec(url)?.[1])).toEqual([
      `${site}/`, `${site}/?lang=en`, `${site}/about`, `${site}/about?lang=en`,
    ])
    for (const [index, page] of ['/', '/', '/about', '/about'].entries()) {
      expect(/<lastmod>(\d{4}-\d{2}-\d{2})<\/lastmod>/.test(urls[index])).toBe(true)
      expect([...urls[index].matchAll(/<xhtml:link rel="alternate" hreflang="([^"]*)" href="([^"]*)"\/>/g)].map((match) => [match[1], match[2]])).toEqual([
        ['es', `${site}${page}`], ['en', `${site}${page}?lang=en`], ['x-default', `${site}${page}`],
      ])
    }
  })

  it('serves the icons as images that search engines can read, and robots.txt does not block them', async () => {
    const types = {
      '/favicon.ico': /^image\/(x-icon|vnd\.microsoft\.icon)/,
      '/favicon-48.png': /^image\/png/,
      '/favicon-96.png': /^image\/png/,
      '/favicon-192.png': /^image\/png/,
      '/apple-touch-icon.png': /^image\/png/,
    }
    const robots = (await get('/robots.txt')).text
    for (const [path, type] of Object.entries(types)) {
      const { response, status } = await get(path)
      expect(status, path).toBe(200)
      expect(response.headers.get('content-type'), path).toMatch(type)
      expect(robots).not.toContain(`Disallow: ${path}`)
    }
  })

  it('declares the WebSite name once on the home page', async () => {
    const { text } = await get('/')
    const nodes = [...text.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((match) => JSON.parse(match[1]))
    expect(nodes.filter((node) => node['@type'] === 'WebSite')).toHaveLength(1)
    expect(nodes[0]).toMatchObject({ '@type': 'WebSite', name: 'fridge-notes', url: 'https://fridge-notes.soul-labs.art/' })
    expect(nodes.filter((node) => node['@type'] === 'WebApplication')).toHaveLength(1)
  })

  it('serves hashed assets as immutable and answers 404 for a missing one', async () => {
    const asset = await get('/assets/app-abc123.js')
    expect(asset.status).toBe(200)
    expect(asset.response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    const missing = await get('/assets/missing.js')
    expect(missing.status).toBe(404)
  })
})

describe('the collage pictures', () => {
  // Their names are not hashed, so a replaced picture must reach visitors: a day fresh, then revalidated in the background.
  it('are cached for a day and revalidated, never immutable', async () => {
    const picture = await get('/collage/kitchen.webp')
    expect(picture.status).toBe(200)
    const control = picture.response.headers.get('cache-control')
    expect(control).toMatch(/\bmax-age=86400\b/)
    expect(control).toMatch(/\bstale-while-revalidate=\d+/)
    expect(control).not.toContain('immutable')
    expect(picture.response.headers.get('etag')).toBeTruthy()
    const again = await fetch(base + '/collage/kitchen.webp', { cache: 'no-cache', headers: { 'If-None-Match': picture.response.headers.get('etag') } })
    expect(again.status).toBe(304)
  })

  it('answers a missing one with the noindex 404', async () => {
    const { response, status } = await get('/collage/missing.webp')
    expect(status).toBe(404)
    expect(response.headers.get('x-robots-tag')).toBe('noindex')
  })

  it('leaves the other files of the site on the short cache', async () => {
    const robots = await get('/robots.txt')
    expect(robots.response.headers.get('cache-control')).toBe('public, max-age=3600')
  })
})

describe('unknown paths', () => {
  it.each(['/nope', '/n', '/n/a/b', '/_render/other', '/assets/missing.css', '/404.html', '/index.html'])(
    'answers %s with a friendly noindex 404',
    async (path) => {
      const { response, status, text } = await get(path)
      expect(status).toBe(404)
      expect(response.headers.get('x-robots-tag')).toBe('noindex')
      expect(response.headers.get('content-type')).toMatch(/^text\/html; charset=utf-8/)
      expect(text).toContain('<html lang="es">')
      expect(text).toMatch(/<a [^>]*href="\/"/)
      expect(text).not.toContain('Cannot GET')
    },
  )

  // S26: the same screen as the app's error panel, from the same pictures and shapes, without a script.
  describe('the 404 page', () => {
    let page
    beforeAll(async () => { page = (await get('/nope')).text })

    it('is the collage: the kitchen, the fridge and a taped paper window with a Win98 title bar, never flat brown', () => {
      expect(page).toContain('/collage/kitchen-blur3-v2.webp')
      expect(page).toContain('/collage/kitchen-mobile-blur3-v2.webp')
      expect(page).toContain('/collage/fridge.webp')
      expect(page).toContain('/collage/fasteners/tape.webp')
      expect(page).toMatch(/class="cut__paper"/)
      expect(page.match(/class="cut__tape /g)).toHaveLength(2)
      expect(page).toMatch(/\.cut::after\s*{[^}]*repeating-linear-gradient\(90deg/)
      expect(page).toMatch(/class="title-bar"/)
      expect(page).not.toMatch(/background:\s*#5b4630/i)
    })

    it('centres the window on both axes and has no script', () => {
      expect(page).toMatch(/main\s*{[^}]*display:\s*grid[^}]*place-items:\s*center/)
      expect(page).not.toMatch(/<script/i)
    })

    it('keeps its copy and the way back to the fridge as a button', () => {
      expect(page).toContain('<h1>Esta nota no está en la heladera</h1>')
      expect(page).toContain('No encontramos esa página. Quizá el enlace está mal escrito.')
      expect(page).toMatch(/<a class="chunk" href="\/">Volver a la heladera<\/a>/)
    })

    it('draws the paper and the fridge with the shapes of collage-shapes.css', () => {
      const shapes = readFileSync(here('./src/styles/collage-shapes.css'), 'utf8')
      for (const name of ['torn-edge', 'fridge-cutout', 'floor-edge']) {
        const polygon = new RegExp(`--${name}:\\s*(polygon\\([^;]*\\));`).exec(shapes)?.[1]
        expect(polygon, name).toBeTruthy()
        expect(page, name).toContain(`--${name}:${polygon}`)
      }
    })
  })

  it('answers other methods the same way', async () => {
    const { status, response } = await get('/nope', { method: 'POST' })
    expect(status).toBe(404)
    expect(response.headers.get('x-robots-tag')).toBe('noindex')
  })
})

describe('the API proxy', () => {
  it('passes API answers through untouched, with no robots header', async () => {
    const ok = await get('/api/catalog')
    expect(ok.status).toBe(200)
    expect(JSON.parse(ok.text)).toEqual({ ok: true })
    expect(ok.response.headers.get('x-robots-tag')).toBeNull()
    const refused = await get('/api/unknown')
    expect(refused.status).toBe(404)
    expect(JSON.parse(refused.text)).toEqual({ detail: 'api says no' })
    expect(refused.response.headers.get('x-robots-tag')).toBeNull()
  })
})

describe('health', () => {
  it('answers ok', async () => {
    const { status, text } = await get('/health')
    expect(status).toBe(200)
    expect(text).toBe('ok')
  })
})
