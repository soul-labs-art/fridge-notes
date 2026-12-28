import { expect, test, type BrowserContext, type Page } from '@playwright/test'

const noteArticle = (page: Page, name: string) => page.getByRole('article', { name, exact: true })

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
  const clock = page.locator('#clock-button')
  const calendar = page.getByRole('dialog', { name: 'Memories · Date/Time Properties' })
  const editor = page.getByRole('complementary', { name: 'New note' })
  const tab = page.getByRole('button', { name: 'New note' })
  const draft = page.getByRole('textbox', { name: 'Note text' })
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
    await Promise.all([first.goto(baseURL!), second.goto(baseURL!)])
    await expect(first.getByText('2 people in the kitchen')).toBeVisible({ timeout: 15000 })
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
  await page.getByRole('button', { name: 'Share this moment' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  const dialog = page.getByRole('dialog')
  const exportedPreview = dialog.locator('.share-dialog__preview img[src^="blob:"]:visible')
  await expect(dialog.getByText('Preparing the image…')).toBeVisible()
  await expect(exportedPreview).toHaveCount(0)
  releaseImage()
  await expect(exportedPreview).toBeVisible({ timeout: 25_000 })
  expect(await page.getByRole('dialog').evaluate((dialog) => dialog.scrollWidth - dialog.clientWidth)).toBeLessThanOrEqual(1)
  const preview = (await exportedPreview.boundingBox())!
  const controls = (await page.locator('.share-dialog__controls').boundingBox())!
  expect(preview.y + preview.height).toBeLessThan(controls.y)
  await expect(dialog.getByRole('button', { name: 'Share', exact: true })).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Copy link' })).toBeVisible()
  const downloaded = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download', exact: true }).click()
  expect((await downloaded).suggestedFilename()).toBe('fridge-notes-story.png')
  await expect.poll(() => exportedPreview.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1080)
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
  const trigger = page.getByRole('button', { name: 'Share this moment' })
  await trigger.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: 'Share', exact: true })).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Download', exact: true })).toBeEnabled()
  await expect(dialog.getByRole('button', { name: 'Copy link' })).toBeEnabled()
  await expect(page.locator('body')).not.toHaveAttribute('data-native-share-started', 'true')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(trigger).toBeFocused()
})

test('pins Icons D2 artwork and includes its license in the download', async ({ page, context, request }) => {
  await mockVisitor(context, '192.0.2.41')
  await page.goto('/')
  const tab = page.getByRole('button', { name: 'New note' })
  if (await tab.isVisible()) await tab.click()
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
      stickers: [{ id: '1F600', x: 0.7, y: 0.7, rotation: 0, scale: 1 }],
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
    expect(png.includes('Stickers: OpenMoji')).toBe(true)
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
  const clock = page.getByRole('button', { name: /Memories · travel to another day/i })
  await clock.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(clock).toBeFocused()
  const shareBounds = await page.getByRole('button', { name: 'Share this moment' }).boundingBox()
  expect(shareBounds?.x).toBeGreaterThanOrEqual(0)
  expect(shareBounds!.x + shareBounds!.width).toBeLessThanOrEqual(360)
  await page.getByRole('link', { name: 'About this fridge' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'About this fridge' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'OpenMoji' })).toBeVisible()
})

for (const viewport of [{ width: 360, height: 740 }, { width: 390, height: 844 }, { width: 768, height: 1024 }]) {
  test(`the people in the kitchen indicator is visible on a ${viewport.width}x${viewport.height} screen`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await page.goto('/')
    const presence = page.getByRole('status').filter({ hasText: /in the kitchen/ })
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
  })
}
