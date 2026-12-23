import { expect, test, type BrowserContext, type Page } from '@playwright/test'

const noteArticle = (page: Page, name: string) => page.getByRole('article', { name, exact: true })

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
  const calendar = page.getByRole('dialog', { name: 'Date/Time Properties' })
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

test('two browsers pin concurrently, react, and revisit the same moment', async ({ browser, baseURL }) => {
  const a = await browser.newContext({ locale: 'en-US' })
  const b = await browser.newContext({ locale: 'en-US' })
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
    }

    const one = noteArticle(first, names[0])
    await expect(one.getByRole('button', { name: /^Like note/ })).toHaveCount(0)
    // This covers keyboard reveal as well as the same live event in two sessions.
    await one.focus()
    await one.getByRole('button', { name: 'Like note, 0 likes' }).press('Enter')
    await expect(one.getByRole('button', { name: 'Like note, 1 like' })).toHaveAttribute('aria-pressed', 'true')
    const elsewhere = noteArticle(second, names[0])
    await elsewhere.focus()
    await expect(elsewhere.getByRole('button', { name: 'Like note, 1 like' })).toHaveAttribute('aria-pressed', 'false')

    const instant = await first.request.get(`${baseURL}/api/fridges/global/share/instant`)
    const { at } = await instant.json()
    await second.goto(`${baseURL}/?at=${encodeURIComponent(at)}`)
    await expect(noteArticle(second, names[1])).toBeVisible()
    await expect(second.getByRole('img', { name: /^Visits through / })).toBeVisible()
    await expect(second.getByRole('button', { name: 'New note' })).toBeDisabled()
    await noteArticle(second, names[0]).focus()
    await expect(noteArticle(second, names[0]).getByRole('button', { name: /^Like note/ })).toHaveCount(0)
    await noteArticle(second, names[0]).getByRole('button', { name: 'Share this note' }).focus()
    await expect(noteArticle(second, names[0]).getByRole('button', { name: 'Share this note' })).toBeFocused()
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
  await page.goto(link)
  await page.getByRole('button', { name: 'Share this moment' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Download PNG' })).toBeEnabled({ timeout: 20000 })
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Share this moment' })).toBeFocused()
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
  const clock = page.getByRole('button', { name: /Date and time/i })
  await clock.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(clock).toBeFocused()
  const shareBounds = await page.getByRole('button', { name: 'Share this moment' }).boundingBox()
  expect(shareBounds?.x).toBeGreaterThanOrEqual(0)
  expect(shareBounds!.x + shareBounds!.width).toBeLessThanOrEqual(360)
  await page.getByRole('link', { name: 'About and credits' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'About and credits' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'OpenMoji' })).toBeVisible()
})
