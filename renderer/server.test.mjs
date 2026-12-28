import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { createBrowserHolder } from './server.mjs'

/** A browser that behaves like Playwright's where it matters: closing it emits 'disconnected'. */
function fakeBrowser(log, name, newContext) {
  const browser = new EventEmitter()
  browser.name = name
  browser.connected = true
  browser.isConnected = () => browser.connected
  browser.close = async () => {
    log.push(`close ${name}`)
    browser.connected = false
    browser.emit('disconnected')
  }
  browser.newContext = newContext ?? (async () => ({
    newPage: async () => ({}),
    close: async () => {},
  }))
  return browser
}

function holderOf(options = {}) {
  const log = []
  const browsers = []
  const holder = createBrowserHolder({
    launch: async () => {
      const browser = fakeBrowser(log, `b${browsers.length + 1}`, options.newContext)
      log.push(`launch ${browser.name}`)
      browsers.push(browser)
      return browser
    },
    maxRenders: options.maxRenders,
    idleMs: options.idleMs,
  })
  return { holder, log, browsers }
}

test('one browser serves renders until the limit, then the next render gets a new one', async () => {
  const { holder, log, browsers } = holderOf({ maxRenders: 3 })
  for (let render = 0; render < 3; render += 1) {
    const lease = await holder.acquire()
    assert.equal(lease.browser, browsers[0])
    lease.release()
  }
  await sleep(10)
  assert.deepEqual(log, ['launch b1', 'close b1'])

  const next = await holder.acquire()
  assert.equal(next.browser, browsers[1])
  assert.deepEqual(log, ['launch b1', 'close b1', 'launch b2'])
  next.release()
})

test('renders in flight finish on the retired browser, which closes before the next one starts', async () => {
  const { holder, log, browsers } = holderOf({ maxRenders: 2 })
  const first = await holder.acquire()
  const second = await holder.acquire() // reaches the limit: no further renders on this browser
  const third = holder.acquire()
  let thirdBrowser
  third.then(lease => { thirdBrowser = lease.browser })

  await sleep(20)
  assert.deepEqual(log, ['launch b1'], 'nothing is closed or launched while renders run')
  assert.equal(first.browser.connected, true)
  assert.equal(thirdBrowser, undefined)

  first.release()
  await sleep(20)
  assert.deepEqual(log, ['launch b1'], 'one render is still running')

  second.release()
  const lease = await third
  assert.deepEqual(log, ['launch b1', 'close b1', 'launch b2'])
  assert.equal(lease.browser, browsers[1])
  lease.release()
})

test('a browser idle for the idle period is closed and the next render starts another', async () => {
  const { holder, log, browsers } = holderOf({ idleMs: 30 })
  ;(await holder.acquire()).release()
  assert.deepEqual(log, ['launch b1'])

  await sleep(80)
  assert.deepEqual(log, ['launch b1', 'close b1'])

  const lease = await holder.acquire()
  assert.equal(lease.browser, browsers[1])
  lease.release()
})

test('a browser with a render running is not closed for being idle', async () => {
  const { holder, log } = holderOf({ idleMs: 30 })
  const lease = await holder.acquire()
  await sleep(80)
  assert.deepEqual(log, ['launch b1'])
  lease.release()
  await sleep(80)
  assert.deepEqual(log, ['launch b1', 'close b1'])
})

test('a crashed browser is reported until the next render launches another', async () => {
  const { holder, browsers } = holderOf()
  const lease = await holder.acquire()
  lease.release()
  assert.equal(await holder.healthy(), true)

  browsers[0].connected = false
  browsers[0].emit('disconnected')
  assert.equal(await holder.healthy(), false)

  const next = await holder.acquire()
  assert.equal(next.browser, browsers[1])
  assert.equal(await holder.healthy(), true)
  next.release()
})

test('a failed launch is not kept: the next render launches again', async () => {
  let launches = 0
  const holder = createBrowserHolder({
    launch: async () => {
      launches += 1
      if (launches === 1) throw new Error('no chromium')
      return fakeBrowser([], 'b2')
    },
  })
  await assert.rejects(holder.acquire(), /no chromium/)
  const lease = await holder.acquire()
  assert.equal(lease.browser.name, 'b2')
  assert.equal(launches, 2)
  lease.release()
})

test('health never launches a browser and does not keep an idle one alive', async () => {
  const { holder, log } = holderOf({ idleMs: 40 })
  assert.equal(await holder.healthy(), true)
  assert.deepEqual(log, [], 'no browser is started for a probe')

  ;(await holder.acquire()).release()
  for (let probe = 0; probe < 8; probe += 1) {
    assert.equal(await holder.healthy(), true)
    await sleep(10)
  }
  assert.deepEqual(log, ['launch b1', 'close b1'])
})

test('health fails when a trivial page cannot be opened or takes too long', async () => {
  const broken = holderOf({ newContext: async () => { throw new Error('target crashed') } })
  ;(await broken.holder.acquire()).release()
  assert.equal(await broken.holder.healthy(), false)

  const stuck = holderOf({ newContext: () => new Promise(() => {}) })
  ;(await stuck.holder.acquire()).release()
  assert.equal(await stuck.holder.healthy(50), false)
})
