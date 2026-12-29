import { expect, test, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'

const noteArticle = (page: Page, name: string) => page.getByRole('article', { name, exact: true })

async function mockGestureApi(page: Page, baseURL: string) {
  await page.routeWebSocket('**/*', ws => ws.close())
  await page.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin !== new URL(baseURL).origin || request.method() !== 'GET') return route.abort()
    if (url.pathname === '/') {
      const html = await readFile('index.html', 'utf8')
      return route.fulfill({ contentType: 'text/html', body: html.replace('</head>', `<script type="module">import RefreshRuntime from '/@react-refresh'; RefreshRuntime.injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => type => type; window.__vite_plugin_react_preamble_installed__ = true;</script></head>`) })
    }
    return route.continue()
  })
  await page.route(url => url.origin === new URL(baseURL).origin && url.pathname.startsWith('/api/'), route => {
    if (route.request().method() !== 'GET') return route.abort()
    const path = new URL(route.request().url()).pathname
    if (path === '/api/catalog') return route.fulfill({ json: { papers: [{ key: 'yellow', color: '#fff2a0' }], inks: [{ key: 'black', color: '#1f2937' }], fonts: ['caveat'], paper_shapes: ['square'], shapes: [], stickers: [], sticker_groups: [], stamps: [], limits: { text_max: 280, strokes_max: 64, points_max: 2000, stickers_max: 12, rotation_max: 12 } } })
    if (path === '/api/fridges/global/notes' || path === '/api/fridges/global/share/view') return route.fulfill({ json: { at: '2025-01-01T00:00:00Z', notes: [] } })
    if (path === '/api/fridges/global') return route.fulfill({ json: { slug: 'global', name: 'global', capacity: 150, note_ttl_seconds: 604800, visible_count: 0 } })
    if (path === '/api/fridges/global/visitors') return route.fulfill({ json: { date: '2025-01-01', count: 0 } })
    return route.abort()
  })
}

for (const memory of [false, true]) {
  test(`short zoom layout proxy in ${memory ? 'memory' : 'live'} view`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, viewport: { width: 639, height: 359 }, locale: 'en-US' })
    try {
      const page = await context.newPage()
      await mockGestureApi(page, baseURL!)
      await page.goto(memory ? '/?lang=en&at=2025-01-01T00%3A00%3A00Z' : '/?lang=en')
      const fridge = page.locator('#fridge')
      await expect(fridge).toHaveAttribute('data-ready', 'true')
      if (memory) await expect(page.getByRole('region', { name: 'Read-only memory' })).toBeVisible()
      // 180 CSS px reserves roughly half this short viewport for the fridge, rather than fitting it into the leftover sliver.
      expect((await fridge.boundingBox())!.height).toBeGreaterThanOrEqual(180)
      const stage = page.locator('.stage')
      await expect(page.locator('.boot')).toHaveCount(0)
      const backgroundCoversViewport = async () => {
        const coverage = await page.locator('.stage__bg').evaluate(el => {
          const rect = el.getBoundingClientRect()
          const stageRect = el.closest('.stage')!.getBoundingClientRect()
          const points = [2, window.innerHeight - 2].map(y => document.elementsFromPoint(2, y).includes(el))
          return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom,
            stageLeft: stageRect.left, stageTop: stageRect.top, stageRight: stageRect.right, stageBottom: stageRect.bottom,
            image: getComputedStyle(el).backgroundImage, points }
        })
        expect(coverage.left).toBeLessThanOrEqual(coverage.stageLeft + 1)
        expect(coverage.top).toBeLessThanOrEqual(coverage.stageTop + 1)
        expect(coverage.right).toBeGreaterThanOrEqual(coverage.stageRight - 1)
        expect(coverage.bottom).toBeGreaterThanOrEqual(coverage.stageBottom - 1)
        expect(coverage.image).toContain('kitchen-')
        expect(coverage.points).toEqual([true, true])
      }
      await backgroundCoversViewport()
      await stage.evaluate(el => { el.scrollTop = el.scrollHeight })
      expect(await stage.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
      await backgroundCoversViewport()
      await stage.evaluate(el => { el.scrollTop = 0 })
      expect(await stage.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
      const zoom = page.getByRole('button', { name: 'Zoom in' })
      await zoom.scrollIntoViewIfNeeded()
      await expect(zoom).toBeInViewport({ ratio: 1 })
      const before = await page.locator('[data-world]').evaluate(el => (el as HTMLElement).style.transform)
      await zoom.click()
      await expect.poll(() => page.locator('[data-world]').evaluate(el => (el as HTMLElement).style.transform)).not.toBe(before)
      const clock = page.getByRole('button', { name: /Memories · travel to another day/ })
      await clock.evaluate(el => el.scrollIntoView({ block: 'center', inline: 'nearest' }))
      await expect(clock).toBeInViewport({ ratio: 1 })
      expect(await stage.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
      await clock.click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(clock).toBeFocused()
    } finally {
      await context.close()
    }
  })
}

for (const width of [320, 390, 639]) {
  for (const memory of [false, true]) {
    // 639 CSS px is a compact-layout proxy, not a simulation of browser zoom.
    test(`coarse pointer zoom controls at ${width}px in ${memory ? 'memory' : 'live'} view`, async ({ browser, baseURL }) => {
      const context = await browser.newContext({ baseURL, viewport: { width, height: 844 }, hasTouch: true, isMobile: true, locale: 'en-US' })
      try {
        const page = await context.newPage()
        await mockGestureApi(page, baseURL!)
        await page.goto(memory ? '/?lang=en&at=2025-01-01T00%3A00%3A00Z' : '/?lang=en')
        await expect(page.locator('#fridge')).toHaveAttribute('data-ready', 'true')
        if (memory) await expect(page.getByRole('region', { name: 'Read-only memory' })).toBeVisible()
        const zoom = page.locator('.zc')
        const controls = ['Zoom out', 'Zoom in', 'Fit the whole fridge'].map(name => page.getByRole('button', { name }))
        for (const control of controls) {
          await expect(control).toBeVisible()
          const box = (await control.boundingBox())!
          expect(box.width).toBeGreaterThanOrEqual(44)
          expect(box.height).toBeGreaterThanOrEqual(44)
          expect(box.x).toBeGreaterThanOrEqual(0)
          expect(box.y).toBeGreaterThanOrEqual(0)
          expect(box.x + box.width).toBeLessThanOrEqual(width)
          expect(box.y + box.height).toBeLessThanOrEqual(844)
        }
        const group = (await zoom.boundingBox())!
        for (const other of [page.getByRole('button', { name: 'New note' }), page.locator('.under-wrap'), page.locator('#fridge')]) {
          const box = (await other.boundingBox())!
          expect(group.x + group.width <= box.x || box.x + box.width <= group.x || group.y + group.height <= box.y || box.y + box.height <= group.y).toBe(true)
        }
        const transform = () => page.locator('[data-world]').evaluate(el => (el as HTMLElement).style.transform)
        const before = await transform()
        await controls[1].tap()
        await expect.poll(transform).not.toBe(before)
        const after = await transform()
        await controls[0].tap()
        await expect.poll(transform).not.toBe(after)
      } finally {
        await context.close()
      }
    })
  }
}

for (const viewport of [{ width: 1278, height: 718 }, { width: 390, height: 844 }]) {
  test(`gesture ownership at ${viewport.width}px`, async ({ browser, baseURL }) => {
    let context = await browser.newContext({ baseURL, viewport, hasTouch: true, isMobile: viewport.width < 600, locale: 'en-US' })
    let page = await context.newPage()
    const preparePage = async () => {
      page.on('pageerror', error => console.log(`page error: ${error.message}`))
      await mockGestureApi(page, baseURL!)
      await page.goto('/?lang=en')
      await expect(page.locator('#fridge')).toHaveAttribute('data-ready', 'true')
    }
    try {
      await preparePage()
      const transform = () => page.locator('[data-world]').evaluate(el => (el as HTMLElement).style.transform)
      const door = page.locator('#fridge .door')
      const box = (await door.boundingBox())!
      const inside = { x: box.x + box.width / 2, y: box.y + box.height * 0.4 }
      const outside = viewport.width > 600 ? { x: 80, y: 350 } : { x: 10, y: 350 }
      const hit = (point: { x: number, y: number }) => page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('.door, .fridge__cut') !== null, point)
      expect(await hit(inside)).toBe(true)
      expect(await hit(outside)).toBe(false)
      const initial = await transform()
      await touchDrag(page, [outside.x, outside.y], [outside.x + 20, outside.y + 20])
      await page.waitForTimeout(200)
      expect(await transform()).toBe(initial)
      const pinch = async (a: { x: number, y: number }, b: { x: number, y: number }) => {
        const input = await context.newCDPSession(page)
        try {
          await input.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [a, b] })
          await input.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x, y: a.y - 30 }, { x: b.x, y: b.y + 30 }] })
          await input.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        } finally {
          await input.detach()
        }
      }
      expect(await hit({ x: outside.x, y: outside.y - 40 })).toBe(false)
      expect(await hit({ x: outside.x, y: outside.y + 40 })).toBe(false)
      await pinch({ x: outside.x, y: outside.y - 40 }, { x: outside.x, y: outside.y + 40 })
      await page.waitForTimeout(200)
      expect(await transform()).toBe(initial)
      expect(await page.evaluate(() => visualViewport!.scale)).toBeGreaterThan(1)
      // Native pinch zoom survives reload; start local-gesture checks in a fresh viewport.
      await context.close()
      context = await browser.newContext({ baseURL, viewport, hasTouch: viewport.width < 600, isMobile: viewport.width < 600, locale: 'en-US' })
      page = await context.newPage()
      await preparePage()
      expect(await page.evaluate(() => visualViewport!.scale)).toBe(1)
      const before = await transform()
      await page.mouse.move(outside.x, outside.y)
      await page.mouse.wheel(0, -120)
      await page.waitForTimeout(200)
      expect(await transform()).toBe(before)
      await page.mouse.move(inside.x, inside.y)
      await page.mouse.wheel(0, -120)
      await expect.poll(transform).not.toBe(before)
      expect(await hit(inside)).toBe(true)
      const zoomed = await transform()
      await page.mouse.wheel(0, -120)
      await expect.poll(transform).not.toBe(zoomed)

      const afterWheel = await transform()
      await touchDrag(page, [inside.x, inside.y], [inside.x + 30, inside.y + 30])
      await expect.poll(transform).not.toBe(afterWheel)

      const localBefore = await transform()
      const center = inside
      expect(await hit(center)).toBe(true)
      await pinch({ x: center.x, y: center.y - 40 }, { x: center.x, y: center.y + 40 })
      await expect.poll(transform).not.toBe(localBefore)
      expect(await page.evaluate(() => visualViewport!.scale)).toBe(1)
      const transformedOutside = { x: viewport.width - 5, y: 5 }
      expect(await hit(transformedOutside)).toBe(false)
      const afterLocalPinch = await transform()
      await page.mouse.move(transformedOutside.x, transformedOutside.y)
      await page.mouse.wheel(0, -120)
      await page.waitForTimeout(200)
      expect(await transform()).toBe(afterLocalPinch)

      if (viewport.width > 600) {
        const afterPinch = await transform()
        await page.getByRole('button', { name: 'Zoom in' }).click({ timeout: 5000 })
        await expect.poll(transform).not.toBe(afterPinch)
      }
      const afterControl = await transform()
      await page.locator('#fridge').focus()
      await page.keyboard.press('Control+=')
      expect(await transform()).toBe(afterControl)
    } finally {
      await context.close()
    }
  })
}

for (const viewport of [{ width: 1278, height: 718 }, { width: 748, height: 844 }, { width: 390, height: 844 }, { width: 320, height: 844 }]) {
  test(`memory banner reserves space above notes at ${viewport.width}px`, async ({ page }) => {
    const at = '2025-01-01T12:00:00Z'
    const note = {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', z: 1, paper: 'yellow', paper_shape: 'square',
      x: 0.5, y: 0.08, rotation: 0, texts: [{ body: 'Top row', x: 0.1, y: 0.1, rotation: 0, color: 'black', font: 'caveat' }],
      drawing: { strokes: [], shapes: [] }, stickers: [], created_at: '2025-01-01T11:00:00Z',
      expires_at: '2025-01-08T11:00:00Z', stamps: [], my_stamp: null,
    }
    await page.setViewportSize(viewport)
    await page.clock.install({ time: new Date('2025-01-02T12:00:00Z') })
    await page.routeWebSocket('**/ws/**', ws => ws.close())
    await page.route(/^https?:\/\/[^/]+\/api\//, route => {
      if (route.request().method() !== 'GET') return route.abort()
      const url = new URL(route.request().url())
      if (url.pathname === '/api/catalog') return route.continue()
      if (url.pathname.endsWith('/notes') || url.pathname.endsWith('/share/view')) return route.fulfill({ json: { at, notes: [note] } })
      if (url.pathname.endsWith('/visitors')) return route.fulfill({ json: { date: '2025-01-01', count: 0 } })
      if (url.pathname === '/api/fridges/global') return route.fulfill({ json: { slug: 'global', name: 'global', capacity: 150, note_ttl_seconds: 604800, visible_count: 1 } })
      return route.abort()
    })
    await page.goto(`/?lang=en&at=${encodeURIComponent(at)}`)
    const banner = page.getByRole('region', { name: 'Read-only memory' })
    const fridge = page.locator('#fridge')
    const topNote = noteArticle(page, 'Top row')
    await expect(banner).toBeVisible()
    await expect(topNote).toBeVisible()
    await expect(page.getByRole('button', { name: 'New note' })).toBeDisabled()
    const brand = page.getByRole('heading', { name: 'fridge-notes' })
    await expect(brand).toBeVisible()
    const brandBox = (await brand.boundingBox())!
    const bannerBox = (await banner.boundingBox())!
    if (viewport.width < 1000) {
      const metrics = await banner.evaluate(el => {
        const stamp = el.querySelector<HTMLElement>('.membar__stamp')!
        const date = el.querySelector('strong')!
        const range = document.createRange()
        range.selectNodeContents(stamp)
        const style = getComputedStyle(stamp)
        const intrinsic = range.getBoundingClientRect().width * el.clientWidth / el.getBoundingClientRect().width + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)
          + parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth)
        const banner = el.getBoundingClientRect()
        const fridge = document.querySelector('#fridge')!.getBoundingClientRect()
        return { stampWidth: stamp.offsetWidth, stampBoundsWidth: stamp.getBoundingClientRect().width, intrinsic, stampBottom: stamp.getBoundingClientRect().bottom,
          dateTop: date.getBoundingClientRect().top, bannerWidth: banner.width, bannerLeft: banner.left,
          bannerRight: banner.right, fridgeCenter: (fridge.left + fridge.right) / 2 }
      })
      console.log(`${viewport.width}px memory banner bounds: ${JSON.stringify(metrics)}`)
      expect(metrics.stampWidth).toBeLessThanOrEqual(metrics.intrinsic + 2)
      expect(metrics.stampBottom).toBeLessThanOrEqual(metrics.dateTop)
      expect(metrics.bannerWidth).toBeLessThanOrEqual(420)
      expect(metrics.bannerLeft).toBeGreaterThanOrEqual(12)
      expect(metrics.bannerRight).toBeLessThanOrEqual(viewport.width - 12)
      expect(Math.abs((metrics.bannerLeft + metrics.bannerRight) / 2 - metrics.fridgeCenter)).toBeLessThan(2)
    }
    expect(brandBox.x + brandBox.width <= bannerBox.x || bannerBox.x + bannerBox.width <= brandBox.x
      || brandBox.y + brandBox.height <= bannerBox.y || bannerBox.y + bannerBox.height <= brandBox.y).toBe(true)
    const disjoint = async () => {
      const b = (await banner.boundingBox())!
      const f = (await fridge.boundingBox())!
      expect(b.y + b.height).toBeLessThanOrEqual(f.y + 1)
    }
    await disjoint()
    for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Zoom in' }).click()
    await fridge.focus()
    await fridge.press('Shift+ArrowDown')
    await disjoint()
    await topNote.focus()
    await expect(topNote).toBeFocused()
    const visible = await topNote.evaluate(el => {
      const note = el.getBoundingClientRect()
      const clip = el.closest('#fridge')!.getBoundingClientRect()
      return Math.min(note.bottom, clip.bottom) > Math.max(note.top, clip.top)
        && Math.min(note.right, clip.right) > Math.max(note.left, clip.left)
    })
    expect(visible).toBe(true)
    const back = banner.getByRole('button', { name: 'Back to today' })
    await back.focus()
    await expect(back).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(banner).toHaveCount(0)
    await expect(page).not.toHaveURL(/[?&]at=/)
    await expect(page.getByRole('button', { name: 'New note' })).toBeEnabled()
  })
}

test('PNG render removes filters except note shadows without changing the live fridge or public card', async ({ page }) => {
  const at = '2025-01-01T12:00:00Z'
  const note = {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', z: 1, paper: 'yellow', paper_shape: 'heart',
    x: 0.4, y: 0.4, rotation: 0, texts: [{ body: 'Shaped', x: 0.1, y: 0.1, rotation: 0, color: 'black', font: 'caveat' }],
    drawing: { strokes: [], shapes: [] }, stickers: [], created_at: '2025-01-01T11:00:00Z',
    expires_at: '2025-01-08T11:00:00Z', stamps: [], my_stamp: null,
  }
  const notes = [note, { ...note, id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', paper_shape: 'square', x: 0.7 }]
  await page.clock.install({ time: new Date(at) })
  await page.routeWebSocket('**/ws/**', ws => ws.close())
  await page.route('**/api/**', async route => {
    if (route.request().method() !== 'GET') return route.abort()
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/share/view') || url.pathname.endsWith('/notes')) {
      return route.fulfill({ json: { at, notes: url.searchParams.has('note') ? [note] : notes } })
    }
    return route.continue()
  })

  await page.goto('/')
  const liveShape = page.locator('.note--shaped .note__shadow').first()
  const liveSquare = page.locator('.note--square').first()
  await expect(liveShape).toHaveCSS('filter', /drop-shadow/)
  await expect(liveSquare).toHaveCSS('box-shadow', /rgba/)
  await expect(page.locator('.cut__tape').first()).toHaveCSS('filter', /drop-shadow/)
  const shapedFilter = await liveShape.evaluate(el => getComputedStyle(el).filter)
  const squareShadow = await liveSquare.evaluate(el => getComputedStyle(el).boxShadow)

  await page.goto(`/n/${note.id}`)
  await expect(page.locator('.sc-tp').first()).toHaveCSS('filter', /drop-shadow/)
  await expect(page.locator('.note--shaped .note__shadow')).toHaveCSS('filter', shapedFilter)

  await page.goto(`/_render/share?at=${encodeURIComponent(at)}&format=story`)
  await expect(page.locator('.share-card')).toHaveAttribute('data-ready', 'true')
  await expect(page.locator('.note--shaped .note__shadow')).toHaveCSS('filter', shapedFilter)
  await expect(page.locator('.note--square')).toHaveCSS('box-shadow', squareShadow)
  const remaining = await page.locator('.share-frame').evaluate(root =>
    [root, ...root.querySelectorAll('*')].flatMap(el =>
      ([null, '::before', '::after'] as const).flatMap(pseudo => {
        const filter = getComputedStyle(el, pseudo).filter
        return filter !== 'none' && !(pseudo === null && el.matches('.note--shaped .note__shadow, .stamp [filter]'))
          ? [`${el.tagName}.${el.classList.value}${pseudo ?? ''}: ${filter}`] : []
      }),
    ),
  )
  expect(remaining).toEqual([])
  // The postmark keeps the SVG filters of its worn ink (rings and ring text); the CSS reset would have replaced them with `none`.
  await expect(page.getByRole('img', { name: 'Made with love from an internet bench' })).toBeVisible()
  const wear = await page.locator('.share-frame .stamp [filter]').evaluateAll(els => els.map(el => getComputedStyle(el).filter))
  expect(wear).toHaveLength(2)
  for (const filter of wear) expect(filter).toMatch(/^url\(/)

  await page.goto(`/_render/share?note=${note.id}&format=square`)
  await expect(page.locator('.share-card')).toHaveAttribute('data-ready', 'true')
  await expect(page.locator('.note--shaped .note__shadow')).toHaveCSS('filter', shapedFilter)
  await expect(page.locator('.share-card__paper')).toHaveCSS('filter', 'none')
  await expect(page.locator('.sc-sil')).toHaveCSS('filter', 'none')
})

test('wide desktop windows keep the tall collage as browser zoom changes', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.boot')).toHaveCount(0)
  // The same desktop window in CSS pixels at 90%, 100%, and 110% browser zoom.
  for (const zoom of [0.9, 1, 1.1]) {
    const width = Math.round(1278 / zoom)
    const height = Math.round(718 / zoom)
    await page.setViewportSize({ width, height })
    await expect(page.locator('.under .title-bar')).toBeVisible()
    await expect.poll(async () => (await page.locator('.fridge').boundingBox())!.height / height).toBeGreaterThan(0.94)
    const visitors = (await page.locator('.under-wrap').boundingBox())!
    const newNote = (await page.getByRole('button', { name: 'New note' }).boundingBox())!
    expect(visitors.y).toBeLessThan(height / 4)
    expect(newNote.y).toBeLessThan(height / 4)
    expect(newNote.x).toBeGreaterThan(width / 2)
  }

  await page.getByRole('button', { name: 'New note' }).click()
  await expect(page.getByRole('textbox', { name: 'Note text' })).toBeInViewport()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.locator('.under .title-bar')).toBeHidden()
})

test('the base photo stays covered around the blue tape when zoomed out', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 1000 })
  await page.goto('/')
  await expect(page.locator('.boot')).toHaveCount(0)
  await page.addStyleTag({ content: 'html[data-ui-scale] { zoom: 0.33 } .note { visibility: hidden }' })
  await page.evaluate(async () => {
    const photo = new Image()
    photo.src = '/collage/fridge.webp'
    await photo.decode()
  })
  const seam = page.locator('.fridge__seam')
  await expect(seam).toBeInViewport()
  const { x, y, width, height } = (await seam.boundingBox())!
  const screenshot = await page.screenshot({
    animations: 'disabled',
    clip: { x: x + width * 0.08, y: y - height * 1.2, width: width * 0.85, height: height * 2.75 },
  })
  const hasOrange = await page.evaluate(async (src) => {
    const image = new Image()
    image.src = src
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    const { data } = context.getImageData(0, 0, image.width, image.height)
    return data.some((red, i) => i % 4 === 0 && red - data[i + 1] > 35 && red - data[i + 2] > 45)
  }, `data:image/png;base64,${screenshot.toString('base64')}`)
  expect(hasOrange).toBe(false)
})

async function touchDrag(page: Page, from: [number, number], to: [number, number]) {
  const input = await page.context().newCDPSession(page)
  try {
    await input.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from[0], y: from[1] }] })
    await input.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: to[0], y: to[1] }] })
    await input.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  } finally {
    await input.detach()
  }
}

test.describe('touch layout', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 568 } })

  test('places a draft by drag or tap with a reachable confirm and keeps the draft when going back', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('.boot')).toHaveCount(0)
    await page.getByRole('button', { name: 'New note' }).tap()
    const editor = page.locator('.cmp__cols')
    await expect.poll(() => editor.evaluate((el) => [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight])).toEqual([0, 0])
    await page.getByRole('radio', { name: 'Rose ink' }).tap()
    await page.getByRole('textbox', { name: 'Note text' }).fill('A note from a small screen')
    await expect(page.getByRole('textbox', { name: 'Note text' })).toHaveCSS('color', 'rgb(233, 129, 166)')
    await page.getByRole('button', { name: 'Pin it on the fridge' }).tap()
    await expect(page.getByRole('complementary', { name: 'New note' })).toHaveCount(0)

    const note = page.getByRole('group', { name: 'Note to pin' })
    const before = (await note.boundingBox())!
    const x = before.x + before.width / 2
    const y = before.y + before.height / 2
    await touchDrag(page, [x, y], [x + 34, y + 28])
    await expect.poll(async () => (await note.boundingBox())!.x).toBeGreaterThan(before.x + 20)

    const door = (await page.locator('.door').boundingBox())!
    await page.touchscreen.tap(door.x + door.width * 0.25, door.y + door.height * 0.3)
    await expect.poll(async () => (await note.boundingBox())!.x).toBeLessThan(before.x - 20)

    const confirm = page.getByRole('button', { name: /Pin here/ })
    await expect(confirm).toBeInViewport({ ratio: 1 })
    await expect(confirm).toBeEnabled()
    await expect(confirm).toHaveCSS('min-height', '49px')
    const dock = (await confirm.boundingBox())!
    const draft = (await note.boundingBox())!
    expect(dock.y - (draft.y + draft.height)).toBeLessThan(65)
    await page.getByRole('button', { name: 'Cancel' }).tap()
    await expect(page.getByRole('textbox', { name: 'Note text' })).toHaveValue('A note from a small screen')
  })

  test('selects text on one tap, edits on two, and changes width without scaling its letters', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')
    await expect(page.locator('.boot')).toHaveCount(0)
    await page.getByRole('button', { name: 'New note' }).tap()
    const field = page.getByRole('textbox', { name: 'Note text' })
    await field.fill('One text box with more than a few words')
    await field.press('Escape')

    const format = page.getByRole('group', { name: 'Text formatting' })
    await expect(format.getByRole('radio')).toHaveCount(12)
    const blue = format.getByRole('radio', { name: 'Blue ink', exact: true })
    await blue.tap()
    await expect(blue).toBeChecked()
    await expect(field).toHaveCSS('color', 'rgb(31, 79, 209)')

    const box = (await field.boundingBox())!
    const x = box.x + box.width * 0.35
    const y = box.y + box.height / 2
    await page.touchscreen.tap(x, y)
    expect(await field.getAttribute('readonly')).not.toBeNull()
    await page.touchscreen.tap(x, y)
    await expect(field).toBeEditable()
    await field.press('Escape')

    const before = await field.evaluate((element) => getComputedStyle(element).fontSize)
    const grip = (await page.getByRole('button', { name: 'Resize box from the right' }).boundingBox())!
    const gx = grip.x + grip.width / 2
    const gy = grip.y + grip.height / 2
    await touchDrag(page, [gx, gy], [gx - 52, gy])
    await expect.poll(async () => (await field.boundingBox())!.width).toBeLessThan(box.width - 32)
    await expect(field).toHaveCSS('font-size', before)
    await format.getByRole('combobox', { name: 'Letter size' }).selectOption('36')
    await expect(field).toHaveCSS('font-size', '36px')
  })

  test('resizes and rotates a sticker with separate touch handles on the canvas', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')
    await expect(page.locator('.boot')).toHaveCount(0)
    await expect(page.locator('.zc')).toBeHidden()
    await page.getByRole('button', { name: 'New note' }).tap()
    await page.getByRole('button', { name: 'Stickers', exact: true }).tap()
    await page.locator('.pk__tray .tray__item').first().tap()
    const sticker = page.locator('.obj--selected')
    await sticker.scrollIntoViewIfNeeded()
    await expect(page.getByRole('button', { name: 'Move left' })).toHaveCount(0)

    const transform = () => sticker.evaluate((element) => {
      const matrix = new DOMMatrix(getComputedStyle(element).transform)
      return { scale: Math.hypot(matrix.a, matrix.b), angle: Math.atan2(matrix.b, matrix.a) }
    })
    const grip = (await page.getByRole('button', { name: 'Enlarge the object' }).boundingBox())!
    const x = grip.x + grip.width / 2
    const y = grip.y + grip.height / 2
    await touchDrag(page, [x, y], [x + 25, y + 25])
    const scaled = await transform()
    expect(scaled.scale).toBeGreaterThan(1.2)
    expect(scaled.angle).toBeCloseTo(0)

    const knob = (await page.getByRole('button', { name: 'Rotate the object' }).boundingBox())!
    const tx = knob.x + knob.width / 2
    const ty = knob.y + knob.height / 2
    await touchDrag(page, [tx, ty], [tx + 26, ty - 10])
    const rotated = await transform()
    expect(Math.abs(rotated.angle)).toBeGreaterThan(0.15)
    expect(rotated.scale).toBeCloseTo(scaled.scale)
  })
})

async function mockVisitor(context: BrowserContext, ip: string) {
  await context.route('**/api/**', route =>
    route.continue({ headers: { ...route.request().headers(), 'x-forwarded-for': ip } }),
  )
}

async function prepare(page: Page, text: string) {
  const box = page.getByRole('textbox', { name: 'Note text' })
  if (!(await box.isVisible())) {
    const tab = page.getByRole('button', { name: 'New note' })
    if (await tab.isVisible()) await tab.click()
  }
  await box.fill(text)
  await page.getByRole('button', { name: 'Pin it on the fridge' }).click()
}

test('the calendar opens above the editor and preserves its draft', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.boot')).toHaveCount(0)
  const clock = page.locator('#clock-button')
  const calendar = page.getByRole('dialog', { name: 'Memories · Date/Time Properties' })
  const editor = page.getByRole('complementary', { name: 'New note' })
  const tab = page.getByRole('button', { name: 'New note' })
  const draft = page.getByRole('textbox', { name: 'Note text' })
  await tab.click()
  await expect(editor).toBeVisible()
  await expect(tab).toBeHidden()
  await draft.fill('Tea for whoever gets here later')
  await clock.click()
  await expect(editor).toBeVisible()
  await expect(tab).toBeHidden()
  await expect(calendar).toBeVisible()
  const box = await calendar.boundingBox()
  expect(box?.x).toBeGreaterThan(885)
  expect(box?.x).toBeLessThan(905)
  expect(box?.y).toBeGreaterThan(280)
  expect(box?.y).toBeLessThan(300)
  expect(box?.width).toBeGreaterThan(515)
  expect(await calendar.evaluate((panel) => {
    const box = panel.getBoundingClientRect()
    const top = document.elementFromPoint(box.left + 100, box.top + 100)
    return panel.contains(top)
  })).toBe(true)
  await page.getByRole('radio', { name: 'Week' }).check()
  await expect(editor).toBeVisible()
  await clock.click()
  await expect(calendar).toBeHidden()
  await expect(clock).toHaveAttribute('aria-expanded', 'false')
  await expect(draft).toHaveValue('Tea for whoever gets here later')
  await page.locator('.fv').click({ position: { x: 330, y: 120 } })
  await expect(editor).toBeHidden()
  await expect(tab).toBeVisible()
  await tab.click()
  await expect(editor).toBeVisible()
  await expect(tab).toBeHidden()
  await expect(draft).toHaveValue('Tea for whoever gets here later')
})

test('two browsers pin concurrently, stamp a neighbour’s note, and revisit the same moment', async ({ browser, baseURL }) => {
  const viewport = { width: 1440, height: 900 }
  const a = await browser.newContext({ locale: 'en-US', viewport })
  const b = await browser.newContext({ locale: 'en-US', viewport })
  try {
    await Promise.all([mockVisitor(a, '192.0.2.11'), mockVisitor(b, '192.0.2.12')])
    const [first, second] = await Promise.all([a.newPage(), b.newPage()])
    const seed = Date.now().toString(36)
    const names = [`A note from the first browser ${seed}`, `A note from the second browser ${seed}`]
    await first.goto(baseURL!)
    await expect(first.locator('.boot')).toHaveCount(0)
    await first.getByRole('button', { name: '1 person in the kitchen' }).click()
    const kitchen = first.getByRole('region', { name: 'Kitchen visitors' })
    await expect(kitchen.getByRole('listitem')).toHaveCount(1)
    await expect(kitchen.getByText('(you)')).toBeVisible()
    await second.goto(baseURL!)
    const presence = first.getByRole('button', { name: '2 people in the kitchen' })
    await expect(presence).toBeVisible({ timeout: 15000 })
    await expect(kitchen.getByRole('listitem')).toHaveCount(2)
    const otherVisitor = kitchen.getByRole('listitem').filter({ hasNotText: '(you)' })
    const otherDoor = (await second.locator('.door').boundingBox())!
    await second.mouse.move(otherDoor.x + otherDoor.width * 0.45, otherDoor.y + otherDoor.height * 0.45)
    const cursor = first.locator('.ghost span')
    await expect(cursor).toHaveText((await otherVisitor.textContent())!.trim())
    const hue = await otherVisitor.locator('.cursor-icon').evaluate((icon) => icon.style.getPropertyValue('--hue'))
    await expect(first.locator('.ghost')).toHaveCSS('--hue', hue)
    await presence.click()
    await expect(kitchen).toHaveCount(0)
    await expect(cursor).toHaveCount(1)
    await Promise.all([prepare(first, names[0]), prepare(second, names[1])])

    await Promise.all([first, second].map(async (page, index) => {
      const placement = page.getByRole('group', { name: 'Note to pin' })
      const direction = index === 0 ? 'Shift+ArrowLeft' : 'Shift+ArrowRight'
      await placement.press(direction)
      await placement.press(direction)
      await placement.press('Enter')
    }))
    for (const page of [first, second]) {
      for (const name of names) await expect(noteArticle(page, name)).toBeVisible()
      await expect(page.getByRole('complementary', { name: 'New note' })).toHaveCount(0)
    }

    const one = noteArticle(first, names[0])
    const picker = { name: 'Choose a stamp' }
    await one.focus()
    await expect(one.getByRole('button', picker)).toHaveCount(0)
    // Keyboard placement on the neighbour's note, then public visibility in the owner's session.
    const neighbour = noteArticle(first, names[1])
    await neighbour.focus()
    await neighbour.getByRole('button', picker).press('Enter')
    await neighbour.getByRole('button', { name: 'Star', exact: true }).press('Space')
    const place = neighbour.getByRole('button', { name: 'Place stamp on the note' })
    await expect(place).toBeFocused()
    await place.press('Enter')
    await expect(neighbour.getByRole('img', { name: 'Star stamp' })).toBeVisible()
    const elsewhere = noteArticle(second, names[1])
    await expect(elsewhere.getByRole('img', { name: 'Star stamp' })).toBeVisible()

    const instant = await first.request.get(`${baseURL}/api/fridges/global/share/instant`)
    const { at } = await instant.json()
    await second.goto(`${baseURL}/?at=${encodeURIComponent(at)}`)
    await expect(noteArticle(second, names[1])).toBeVisible()
    await expect(second.getByRole('img', { name: /^Visits through / })).toBeVisible()
    await expect(second.getByRole('button', { name: 'New note' })).toBeDisabled()
    const remembered = noteArticle(second, names[1])
    await remembered.focus()
    await expect(remembered.getByRole('img', { name: 'Star stamp' })).toBeVisible()
    await expect(remembered.getByRole('button', picker)).toHaveCount(0)
    await expect(remembered.getByRole('button', { name: 'Place stamp on the note' })).toHaveCount(0)
    await remembered.getByRole('button', { name: 'Share this note' }).focus()
    await expect(remembered.getByRole('button', { name: 'Share this note' })).toBeFocused()
  } finally {
    await Promise.all([a.close(), b.close()])
  }
})

async function pinForStamps(request: APIRequestContext, ip: string) {
  const name = `A note for stamps ${Date.now()}`
  const response = await request.post('/api/fridges/global/notes', {
    headers: { 'x-forwarded-for': ip },
    data: {
      paper: 'pink', paper_shape: 'square', x: 0.5, y: 0.5, rotation: 7,
      texts: [{ body: name, x: 0.1, y: 0.1, rotation: 0, color: 'black', font: 'caveat' }],
      drawing: { strokes: [], shapes: [] }, stickers: [],
    },
  })
  expect(response.status(), await response.text()).toBe(201)
  const { id } = await response.json()
  return { name, id, endpoint: `/api/fridges/global/notes/${id}/stamp` }
}

async function chooseStamp(note: ReturnType<typeof noteArticle>, stamp: string) {
  await note.focus()
  await note.getByRole('button', { name: 'Choose a stamp' }).press('Enter')
  await note.getByRole('button', { name: stamp, exact: true }).press('Space')
  return note.getByRole('button', { name: 'Place stamp on the note' })
}

const stampNames = (note: ReturnType<typeof noteArticle>) =>
  note.getByRole('img', { name: / stamp$/ }).evaluateAll(marks => marks.map(mark => mark.getAttribute('aria-label')))

test('a pointer stamp lands at the midpoint of turned paper under 90% CSS zoom', async ({ page, request }) => {
  const { name, endpoint } = await pinForStamps(request, '192.0.2.51')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?lang=es')
  await expect(page.locator('.boot')).toHaveCount(0)
  await expect(page.locator('html')).toHaveCSS('zoom', '0.9')
  const note = noteArticle(page, name)
  await note.focus()
  await note.getByRole('button', { name: 'Elegir un sello' }).press('Enter')
  await note.getByRole('button', { name: 'Estrella', exact: true }).press('Space')
  const target = note.getByRole('button', { name: 'Poner el sello en la nota' })
  await expect(target).toBeVisible()
  const instructions = 'Haz clic o toca la nota, o presiona Enter para sellar el centro.'
  const hint = note.getByText(instructions)
  await expect(target).toHaveAccessibleDescription(instructions)
  const { x, y, width, height } = (await target.boundingBox())!
  await page.mouse.move(x + width / 2, y + height / 2)
  await expect(hint).toHaveCSS('opacity', '1')
  const hintBox = (await hint.boundingBox())!
  await page.mouse.move(hintBox.x + hintBox.width / 2, hintBox.y + hintBox.height / 2)
  await expect(hint).toHaveCSS('opacity', '0.55')
  await expect(hint).toHaveCSS('pointer-events', 'none')
  await page.mouse.move(x + width / 2, y + height / 2)
  await expect(hint).toHaveCSS('opacity', '1')
  const saved = page.waitForResponse(response => response.url().endsWith(endpoint) && response.request().method() === 'PUT')
  await page.mouse.click(x + width / 2, y + height / 2)
  const response = await saved
  expect(response.status()).toBe(200)
  const { my_stamp } = await response.json()
  expect(my_stamp.stamp).toBe('star')
  expect(Math.abs(my_stamp.x - 0.5)).toBeLessThan(0.015)
  expect(Math.abs(my_stamp.y - 0.5)).toBeLessThan(0.015)
  await expect(note.getByRole('img', { name: 'Sello: Estrella' })).toBeVisible()
})

test('same visitor tabs reconcile a displaced stamp, its replacement and removal', async ({ page: first, context, request }) => {
  test.setTimeout(65_000)
  const { name, id, endpoint } = await pinForStamps(request, '192.0.2.52')
  const visitor = '192.0.2.53'
  const stamp = async (key: string, ip: string) => {
    const response = await request.put(endpoint, { headers: { 'x-forwarded-for': ip }, data: { stamp: key, x: 0.3, y: 0.7 } })
    expect(response.status()).toBe(200)
  }
  await stamp('star', visitor)
  await mockVisitor(context, visitor)
  await first.goto('/')
  await expect(first.locator('.boot')).toHaveCount(0)
  const second = await context.newPage()
  const frames: unknown[] = []
  second.on('websocket', socket => socket.on('framereceived', ({ payload }) => {
    const message = JSON.parse(String(payload))
    if (message.type === 'note.stamps' && message.id === id) frames.push(message)
  }))
  await second.goto('/')
  const actor = noteArticle(first, name)
  const peer = noteArticle(second, name)
  await expect(peer.getByRole('img', { name: 'Star stamp' })).toBeVisible({ timeout: 15_000 })

  const publicKeys = ['heart', 'coffee', 'music', 'gift', 'sun']
  for (const [index, key] of publicKeys.entries()) await stamp(key, `192.0.2.${54 + index}`)
  const publicNames = ['Heart stamp', 'Coffee stamp', 'Music stamp', 'Gift stamp', 'Sun stamp']
  await expect.poll(() => stampNames(peer)).toEqual(['Star stamp', ...publicNames.slice(1)])
  const publicFrame = (keys: string[]) => ({ type: 'note.stamps', id, stamps: keys.map(key => ({ stamp: key, x: 0.3, y: 0.7 })) })
  await expect.poll(() => frames.at(-1)).toEqual(publicFrame(publicKeys))

  const { at } = await (await request.get('/api/fridges/global/share/instant')).json()
  const memory = await context.newPage()
  let pastReads = 0
  memory.on('request', pending => { if (pending.url().includes('/notes?at=')) pastReads++ })
  await memory.goto(`/?at=${encodeURIComponent(at)}`)
  const past = noteArticle(memory, name)
  await expect.poll(() => stampNames(past)).toEqual(publicNames)

  await (await chooseStamp(actor, 'Smile')).press('Enter')
  await expect(actor.getByRole('img', { name: 'Smile stamp' })).toBeVisible()
  await expect.soft.poll(() => stampNames(peer)).toEqual([...publicNames.slice(1), 'Smile stamp'])
  await peer.focus()
  const peerPicker = peer.getByRole('button', { name: 'Choose a stamp' })
  await peerPicker.press('Enter')
  await expect.soft(peer.getByRole('button', { name: 'Smile', exact: true })).toHaveAttribute('aria-pressed', 'true')

  await actor.focus()
  await actor.getByRole('button', { name: 'Choose a stamp' }).press('Enter')
  await actor.getByRole('button', { name: 'Remove my stamp' }).press('Enter')
  await expect.poll(() => stampNames(actor)).toEqual(publicNames)
  await expect.soft.poll(() => stampNames(peer)).toEqual(publicNames)
  await expect.soft(peer.getByRole('button', { name: 'Remove my stamp' })).toHaveCount(0)
  await expect.poll(() => frames.at(-1)).toEqual(publicFrame(publicKeys))
  expect(await stampNames(past)).toEqual(publicNames)
  expect(pastReads).toBe(1)
})

test('a historical fridge renders an actual Open Graph preview and three PNG sizes', async ({ page, request }) => {
  test.setTimeout(65000)
  const clock = await request.get('/api/fridges/global/share/instant')
  const { at } = await clock.json()
  const link = `/?at=${encodeURIComponent(at)}`
  const html = await request.get(link)
  expect(await html.text()).toContain('property="og:image"')
  for (const [format, width, height] of [
    ['story', 1080, 1920],
    ['square', 1080, 1080],
    ['wide', 1200, 630],
  ] as const) {
    const image = await request.get(`/api/fridges/global/share/image?at=${encodeURIComponent(at)}&format=${format}`)
    expect(image.ok()).toBe(true)
    expect(image.headers()['content-type']).toBe('image/png')
    const png = await image.body()
    expect(png.readUInt32BE(16)).toBe(width)
    expect(png.readUInt32BE(20)).toBe(height)
  }
  await page.setViewportSize({ width: 390, height: 667 })
  const imageRequests: string[] = []
  let releaseImage!: () => void
  const imageGate = new Promise<void>((resolve) => { releaseImage = resolve })
  await page.route(/\/share\/image\?/, async (route) => {
    await imageGate
    await route.continue()
  })
  await page.addInitScript(() => Object.defineProperty(navigator, 'share', { value: undefined }))
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.endsWith('/share/image')) imageRequests.push(request.url())
  })
  await page.goto(link)
  await expect(page.locator('.boot')).toHaveCount(0)
  await page.getByRole('button', { name: 'Share this moment' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  const dialog = page.getByRole('dialog')
  await expect(dialog.locator('.cut__paper')).toBeVisible()
  await expect(dialog.locator('.cut__tape')).toHaveCount(1)
  await expect(dialog.locator('.collage-window')).toHaveCSS('background-color', 'rgb(245, 241, 232)')
  // The printed grid covers the dialog (S19) but sits under the kraft preview, which stacks one level above it.
  expect(await dialog.locator('.share-dialog__paper').evaluate((paper) => {
    const grid = getComputedStyle(paper, '::after')
    const preview = getComputedStyle(paper.querySelector('.share-dialog__preview')!)
    return { grid: grid.content, gridLevel: grid.zIndex, previewLevel: preview.zIndex, previewPosition: preview.position }
  })).toEqual({ grid: '""', gridLevel: '50', previewLevel: '51', previewPosition: 'relative' })
  const exportedPreview = dialog.locator('.share-dialog__preview img[src^="blob:"]:visible')
  await expect(dialog.getByText('Preparing the image…')).toBeVisible()
  await expect(exportedPreview).toHaveCount(0)
  releaseImage()
  await expect(exportedPreview).toBeVisible({ timeout: 25_000 })
  expect(await dialog.locator('.share-dialog__body').evaluate((body) => body.scrollWidth - body.clientWidth)).toBeLessThanOrEqual(1)
  const preview = (await exportedPreview.boundingBox())!
  const controls = (await page.locator('.share-dialog__controls').boundingBox())!
  expect(preview.y + preview.height).toBeLessThan(controls.y)
  await expect(dialog.getByRole('button', { name: 'Share', exact: true })).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Copy link' })).toBeVisible()
  const downloaded = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download', exact: true }).click()
  const file = await downloaded
  expect(file.suggestedFilename()).toBe('fridge-notes-story.png')
  const previewHash = await exportedPreview.evaluate(async (image: HTMLImageElement) => {
    const response = await fetch(image.src)
    const hash = await crypto.subtle.digest('SHA-256', await response.arrayBuffer())
    return Array.from(new Uint8Array(hash))
  })
  expect(createHash('sha256').update(await readFile(await file.path())).digest()).toEqual(Buffer.from(previewHash))
  await expect.poll(() => exportedPreview.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1080)
  await expect(dialog.locator('.share-dialog__preview img[src^="blob:"]')).toHaveCount(3, { timeout: 25_000 })
  expect(imageRequests.map((url) => new URL(url).searchParams.get('format'))).toEqual(['story', 'square', 'wide'])
  await dialog.getByText('Square 1:1').click()
  await expect.poll(() => exportedPreview.evaluate((img: HTMLImageElement) => img.naturalHeight)).toBe(1080)
  await dialog.getByText('Wide 1.91:1').click()
  await expect.poll(() => exportedPreview.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1200)
  await dialog.getByText('Story 9:16').click()
  await expect.poll(() => exportedPreview.evaluate((img: HTMLImageElement) => img.naturalHeight)).toBe(1920)
  expect(imageRequests.map((url) => new URL(url).searchParams.get('format'))).toEqual(['story', 'square', 'wide'])
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Share this moment' })).toBeFocused()
})

test('shares a personalized link with the native picker on a touch device', async ({ browser, request, baseURL }) => {
  const { at } = await (await request.get('/api/fridges/global/share/instant')).json()
  const page = await browser.newPage({ baseURL, hasTouch: true, isMobile: true, locale: 'en-US', viewport: { width: 390, height: 667 } })
  try {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'canShare', { value: (data: ShareData) => Boolean(data.url) })
      Object.defineProperty(navigator, 'share', { value: async (data: ShareData) => {
        document.body.dataset.sharedMessage = JSON.stringify(data)
      } })
    })
    await page.goto(`/?at=${encodeURIComponent(at)}`)
    await expect(page.locator('.boot')).toHaveCount(0)
    await page.getByRole('button', { name: 'Share this moment' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByText('Square 1:1').click()
    await dialog.getByRole('button', { name: 'Share', exact: true }).click({ timeout: 20_000 })
    const url = await dialog.getByRole('textbox', { name: 'Link' }).inputValue()
    await expect(page.locator('body')).toHaveAttribute('data-shared-message', JSON.stringify({
      text: 'Here’s a moment from the fridge on Fridge Notes.', url,
    }))
  } finally {
    await page.close()
  }
})

test('desktop offers download and copy without opening a native picker', async ({ page, request }) => {
  const { at } = await (await request.get('/api/fridges/global/share/instant')).json()
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: () => {
      document.body.dataset.nativeShareStarted = 'true'
      return new Promise<void>(() => {})
    } })
    Object.defineProperty(navigator, 'canShare', { value: () => true })
  })
  await page.goto(`/?at=${encodeURIComponent(at)}`)
  await expect(page.locator('.boot')).toHaveCount(0)
  const trigger = page.getByRole('button', { name: 'Share this moment' })
  await trigger.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: 'Share', exact: true })).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Download', exact: true })).toBeEnabled({ timeout: 25_000 })
  await expect(dialog.getByRole('button', { name: 'Copy link' })).toBeEnabled()
  await expect(page.locator('body')).not.toHaveAttribute('data-native-share-started', 'true')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(trigger).toBeFocused()
})

test('pins Icons D2 artwork and includes its license in the download', async ({ page, context, request }) => {
  await mockVisitor(context, '192.0.2.41')
  await page.goto('/')
  await expect(page.locator('.boot')).toHaveCount(0)
  await page.getByRole('button', { name: 'New note' }).click()
  const name = `D2 artwork ${Date.now()}`
  await page.getByRole('combobox', { name: /Paper shape/ }).click()
  await page.getByRole('option', { name: 'Speech bubble' }).click()
  await page.getByRole('textbox', { name: 'Note text' }).fill(name)
  await page.getByRole('radio', { name: 'Lavender ink' }).click()
  await page.getByRole('button', { name: 'Stickers', exact: true }).click()
  await page.getByRole('button', { name: 'Apple', exact: true }).click()
  await page.getByRole('button', { name: 'Shapes', exact: true }).click()
  await page.getByRole('button', { name: 'Heart', exact: true }).click()
  await page.getByRole('button', { name: 'Pin it on the fridge' }).click()

  const posted = page.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith('/notes'))
  await page.getByRole('button', { name: /Pin here/ }).click()
  expect((await posted).status()).toBe(201)
  const note = await (await posted).json()
  expect(note.paper_shape).toBe('bubble')
  expect(note.texts[0].color).toBe('lavender')
  expect(note.stickers[0].id).toBe('d2-apple')
  expect(note.drawing.shapes[0].shape).toBe('d2-heart')
  await expect(page.getByRole('complementary', { name: 'New note' })).toHaveCount(0)
  await expect(noteArticle(page, name).locator('img[src="/stickers/d2/apple.svg"]')).toBeVisible()
  await expect(noteArticle(page, name).locator('[data-paper-shape="bubble"]')).toHaveCSS('clip-path', /#paper-bubble/)

  const image = await request.get(`/api/fridges/global/share/image?note=${note.id}&format=story`)
  expect(image.ok()).toBe(true)
  const png = (await image.body()).toString('utf8')
  expect(png).toContain('with icons contributors')
  expect(png).toContain('Praveen Juge')
  expect(png).toContain('Neitram')
  expect(png).toContain('MichaelFrey')
  expect(png).not.toContain('OpenMoji')
})

test('a note permalink and its rendered image disappear when the note is hidden', async ({ page, request }) => {
  test.setTimeout(65000)
  const created = await request.post('/api/fridges/global/notes', {
    headers: { 'x-forwarded-for': '192.0.2.31' },
    data: {
      paper: 'pink',
      paper_shape: 'heart',
      x: 0.55,
      y: 0.6,
      rotation: 0,
      texts: [{ body: 'A note to share', x: 0.4, y: 0.4, rotation: 0, color: 'black', font: 'caveat' }],
      drawing: { strokes: [], shapes: [] },
      stickers: [{ id: 'd2-apple', x: 0.7, y: 0.7, rotation: 0, scale: 1 }],
    },
  })
  expect(created.status()).toBe(201)
  const { id } = await created.json()
  const link = `/n/${id}`
  const image = `/api/fridges/global/share/image?note=${id}&format=square`
  expect(await (await request.get(link)).text()).toContain('property="og:image"')
  await page.goto(link)
  await expect(noteArticle(page, 'A note to share')).toBeVisible()
  for (const [format, width, height] of [['story', 1080, 1920], ['square', 1080, 1080], ['wide', 1200, 630]] as const) {
    const rendered = await request.get(`/api/fridges/global/share/image?note=${id}&format=${format}`)
    expect(rendered.headers()['content-type']).toBe('image/png')
    const png = await rendered.body()
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([width, height])
    expect(png.includes('OpenMoji')).toBe(false)
    expect(png.includes('Praveen Juge')).toBe(true)
  }
  for (const visitor of [32, 33, 34]) {
    const reported = await request.post(`/api/fridges/global/notes/${id}/reports`, {
      headers: { 'x-forwarded-for': `192.0.2.${visitor}` },
    })
    expect(reported.status()).toBe(202)
  }
  expect((await request.get(image)).status()).toBe(404)
  expect(await (await request.get(link)).text()).not.toContain('property="og:image"')
  await page.reload()
  await expect(page.getByRole('alert')).toHaveText('This moment or note is unavailable.')
})

test('a narrow screen can open the calendar and the credits by keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 })
  await page.goto('/')
  await expect(page.locator('.boot')).toHaveCount(0)
  const clock = page.getByRole('button', { name: /Memories · travel to another day/i })
  await clock.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(clock).toBeFocused()
  await clock.click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('heading', { name: 'fridge-notes', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const shareBounds = await page.getByRole('button', { name: 'Share this moment' }).boundingBox()
  expect(shareBounds?.x).toBeGreaterThanOrEqual(0)
  expect(shareBounds!.x + shareBounds!.width).toBeLessThanOrEqual(360)
  await page.getByRole('link', { name: 'About this fridge' }).focus()
  await page.keyboard.press('Enter')
  const about = page.getByRole('dialog', { name: 'About this fridge' })
  await expect(about).toBeVisible()
  await expect(about.locator('.cut__paper')).toBeVisible()
  await expect(about.locator('.cut__tape')).toHaveCount(1)
  await expect(about.getByRole('link', { name: 'Icons D2' })).toBeVisible()
  await expect(about.getByRole('link', { name: 'OpenMoji' })).toHaveCount(0)
  await expect(page.locator('#fridge')).toBeVisible()
  await expect(page).toHaveURL(/\/$/)
  const title = about.locator('.title-bar')
  const top = (await title.boundingBox())!.y
  const body = about.locator('.about__body')
  await body.evaluate((element) => element.scrollTo(0, element.scrollHeight))
  await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
  expect((await title.boundingBox())!.y).toBeCloseTo(top, 0)
  await expect(title.getByRole('button', { name: 'View the fridge' })).toBeInViewport()
  await page.keyboard.press('Escape')
  await expect(about).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'About this fridge' })).toBeFocused()

  await page.goto('/about?lang=en')
  await expect(page.locator('.boot')).toHaveCount(0)
  await expect(about).toBeVisible()
  await about.locator('.title-bar').getByRole('button', { name: 'View the fridge' }).click()
  await expect(about).toHaveCount(0)
  await expect(page).toHaveURL(/\/\?lang=en$/)
})

for (const viewport of [{ width: 360, height: 740 }, { width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1278, height: 718 }]) {
  test(`the people in the kitchen indicator is visible on a ${viewport.width}x${viewport.height} screen`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await page.goto('/')
    await expect(page.locator('.boot')).toHaveCount(0)
    const presence = page.getByRole('button', { name: /^\d+ (person|people) in the kitchen$/ })
    await expect(presence).toBeVisible({ timeout: 15000 })
    const bounds = await presence.boundingBox()
    const clock = await page.locator('#clock-button').boundingBox()
    expect(bounds!.x).toBeGreaterThanOrEqual(0)
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width)
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(clock!.x)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    // Where the taskbar is tight the number stands in for the sentence; the sentence stays its accessible name.
    if (viewport.width < 600) await expect(presence.locator('.presence__n')).toHaveText(/^\d+$/)
    await expect(presence).toHaveAccessibleName(/^\d+ (person|people) in the kitchen$/)
    await presence.click()
    const kitchen = page.getByRole('region', { name: 'Kitchen visitors' })
    await expect(kitchen.getByText('(you)')).toBeVisible()
    expect(await kitchen.evaluate((panel) => {
      const box = panel.getBoundingClientRect()
      return panel.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2))
    })).toBe(true)
    const panel = (await kitchen.boundingBox())!
    expect(panel.x).toBeGreaterThanOrEqual(0)
    expect(panel.x + panel.width).toBeLessThanOrEqual(viewport.width)
    expect(Math.abs(panel.x + panel.width / 2 - (bounds!.x + bounds!.width / 2))).toBeLessThan(2)
    await kitchen.getByText('(you)').click()
    await expect(kitchen).toBeVisible()
    await page.locator('.brand h1').click()
    await expect(kitchen).toBeHidden()
    await expect(presence).toHaveAttribute('aria-expanded', 'false')
  })
}
