import { expect, test, type Page } from '@playwright/test'

const AT = '2025-12-24T12:00:00Z'
const NAME = { en: 'Made with love from an internet bench', es: 'Hecho con amor desde un banco del internet' }

async function open(page: Page, lang: 'en' | 'es', memory: boolean) {
  await page.clock.install({ time: new Date('2025-12-28T12:00:00Z') })
  await page.routeWebSocket('**/ws/**', ws => ws.close())
  await page.route(/^https?:\/\/[^/]+\/api\//, route => {
    if (route.request().method() !== 'GET') return route.abort()
    const url = new URL(route.request().url())
    if (url.pathname === '/api/catalog') return route.continue()
    if (url.pathname.endsWith('/notes') || url.pathname.endsWith('/share/view')) return route.fulfill({ json: { at: AT, notes: [] } })
    if (url.pathname.endsWith('/visitors')) return route.fulfill({ json: { date: '2025-12-24', count: memory ? 0 : 15 } })
    if (url.pathname === '/api/fridges/global') return route.fulfill({ json: { slug: 'global', name: 'global', capacity: 150, note_ttl_seconds: 604800, visible_count: 0 } })
    return route.abort()
  })
  await page.goto(`/?lang=${lang}${memory ? `&at=${encodeURIComponent(AT)}` : ''}`)
  const stamp = page.getByRole('img', { name: NAME[lang], exact: true })
  await expect(stamp).toBeVisible()
  await expect(page.getByRole('img', { name: /^(Total visits|Visits through|Visitas)/ })).toBeVisible()
  const box = async (loc: ReturnType<Page['locator']>) => (await loc.boundingBox())!
  const win = page.locator('.under .window')
  await expect(page.locator('.visitors__today')).not.toBeEmpty()
  const w = await box(win)
  const s = await box(stamp)
  const l = await box(page.locator('.visitors__today'))
  const o = await box(page.locator('.odo'))
  return { win: w, stamp: s, label: l, odo: o, within: { x: s.x - w.x, y: s.y - w.y } }
}

for (const lang of ['en', 'es'] as const) {
  for (const viewport of [{ width: 1278, height: 718 }, { width: 390, height: 844 }, { width: 320, height: 844 }]) {
    test(`visitors window and stamp keep size and place in live and memory (${lang}, ${viewport.width}px)`, async ({ browser }) => {
      const run = async (memory: boolean) => {
        const context = await browser.newContext({ viewport, baseURL: test.info().project.use.baseURL })
        const page = await context.newPage()
        const result = await open(page, lang, memory)
        if (process.env.VISITORS_SHOTS) await page.screenshot({ path: `${process.env.VISITORS_SHOTS}/visitors-${lang}-${viewport.width}-${memory ? 'memory' : 'live'}.png` })
        await context.close()
        return result
      }
      const live = await run(false)
      const memory = await run(true)
      expect(memory.win).toEqual(live.win)
      expect(memory.stamp).toEqual(live.stamp)
      // The label stays for assistive technology only: no visible box, so it never widens or reflows the panel.
      expect(live.label.width).toBeLessThanOrEqual(1)
      expect(memory.label.width).toBeLessThanOrEqual(1)
      expect(live.stamp.x - (live.odo.x + live.odo.width)).toBeLessThan(16)
      expect(memory.odo).toEqual(live.odo)
      expect(live.stamp.width).toBeGreaterThan(40)
      expect(Math.abs(live.stamp.width - live.stamp.height)).toBeLessThan(0.5 + live.stamp.width * 0.2) // rotated square
    })
  }
}
