import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { createBrowserHolder, createContextPool } from './server.mjs'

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

/** Deterministic pseudo-random numbers, so a failing run can be repeated from its seed. */
function random(seed) {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Fails a test that would otherwise hang forever (a deadlock in the holder). */
function guard(promise, ms = 10_000) {
  let timer
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(reject, ms, new Error(`deadlock: still pending after ${ms} ms`))
  })
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer))
}

/** A holder over slow fake browsers that count their leases and how many are alive at once. */
function timedHolder({ launchMs = 0, closeMs = 0, failLaunch = () => false, closeFails = false, ...options }) {
  const state = { alive: 0, maxAlive: 0, launches: 0, closes: 0, violations: [] }
  const holder = createBrowserHolder({
    launch: async () => {
      const number = (state.launches += 1)
      state.alive += 1
      state.maxAlive = Math.max(state.maxAlive, state.alive)
      if (state.alive > 1) state.violations.push(`b${number} launched while another browser was alive`)
      await sleep(launchMs)
      if (failLaunch(number)) {
        state.alive -= 1
        throw new Error(`launch ${number} failed`)
      }
      const browser = fakeBrowser([], `b${number}`)
      browser.leases = 0
      browser.close = async () => {
        state.closes += 1
        if (browser.leases > 0) state.violations.push(`${browser.name} closed with ${browser.leases} open leases`)
        await sleep(closeMs)
        browser.connected = false
        state.alive -= 1
        browser.emit('disconnected')
        if (closeFails) throw new Error('close failed')
      }
      return browser
    },
    ...options,
  })
  return { holder, state }
}

test('300 randomised acquires never close a browser with an open lease or keep two browsers alive', async () => {
  const next = random(20261228)
  const { holder, state } = timedHolder({ maxRenders: 5, idleMs: 15, launchMs: 3, closeMs: 4 })
  let served = 0
  await guard(Promise.all(Array.from({ length: 300 }, async () => {
    await sleep(next() * 400)
    const lease = await holder.acquire()
    lease.browser.leases += 1
    await sleep(next() * 8)
    lease.browser.leases -= 1
    lease.release()
    served += 1
  })))
  await sleep(60)
  assert.equal(served, 300)
  assert.deepEqual(state.violations, [])
  assert.equal(state.maxAlive, 1)
  assert.equal(state.alive, 0, 'the idle browser was closed in the end')
  assert.equal(state.closes, state.launches)
})

test('a launch that fails every third time never wedges 200 concurrent acquires', async () => {
  const { holder, state } = timedHolder({ maxRenders: 7, idleMs: 15, launchMs: 3, closeMs: 2, failLaunch: n => n % 3 === 0 })
  const results = await guard(Promise.allSettled(Array.from({ length: 200 }, async () => {
    const lease = await holder.acquire()
    await sleep(1)
    lease.release()
  })))
  const failed = results.filter(result => result.status === 'rejected')
  assert.ok(failed.length > 0, 'some renders saw the failed launch')
  assert.ok(failed.every(result => /launch \d+ failed/.test(result.reason.message)))
  assert.ok(results.length - failed.length > 0, 'some renders were served')
  assert.deepEqual(state.violations, [])

  const lease = await guard(holder.acquire().catch(() => holder.acquire()).catch(() => holder.acquire()))
  lease.release()
})

test('a close() that throws does not stop later renders from getting a browser', async () => {
  const { holder, state } = timedHolder({ maxRenders: 1, closeMs: 1, closeFails: true })
  for (let render = 0; render < 5; render += 1) {
    const lease = await guard(holder.acquire())
    assert.equal(lease.browser.name, `b${render + 1}`)
    lease.release()
  }
  assert.equal(state.launches, 5)
  assert.deepEqual(state.violations, [])
})

test('a crash while a render is in flight reports unhealthy until the next render recovers', async () => {
  const { holder, log, browsers } = holderOf()
  const lease = await holder.acquire()
  assert.equal(await holder.healthy(), true)

  browsers[0].connected = false
  browsers[0].emit('disconnected')
  assert.equal(await holder.healthy(), false)
  assert.deepEqual(log, ['launch b1'], 'the crashed browser still has a render to finish')

  lease.release()
  const next = await guard(holder.acquire())
  assert.equal(next.browser, browsers[1])
  assert.equal(await holder.healthy(), true)
  next.release()
})

test('health does not launch a browser while a launch is pending', async () => {
  const { holder, state } = timedHolder({ launchMs: 40 })
  const pending = holder.acquire()
  await sleep(5)
  assert.equal(await holder.healthy(), true)
  assert.equal(await holder.healthy(), true)
  assert.equal(state.launches, 1)
  ;(await pending).release()
  assert.deepEqual(state.violations, [])
})

test('a browser whose close hangs is killed after the timeout and only then is the next one launched', async () => {
  const events = []
  let launches = 0
  const holder = createBrowserHolder({
    launch: async () => {
      const browser = fakeBrowser(events, `b${(launches += 1)}`)
      events.push(`launch ${browser.name}`)
      if (launches === 1) {
        browser.close = () => new Promise(() => {}) // Chromium that never answers
        browser.kill = async () => {
          events.push('kill b1')
          browser.connected = false
          browser.emit('disconnected')
        }
      }
      return browser
    },
    maxRenders: 1,
    closeTimeoutMs: 40,
  })
  const first = await holder.acquire()
  first.release()

  const started = performance.now()
  const second = await guard(holder.acquire(), 2000)
  assert.ok(performance.now() - started >= 35, 'waited for the close before giving up on it')
  assert.deepEqual(events, ['launch b1', 'kill b1', 'launch b2'])
  assert.equal(second.browser.name, 'b2')
  second.release()
})

test('a hung close with nothing to kill is dropped after the timeout so renders go on', async () => {
  let launches = 0
  const holder = createBrowserHolder({
    launch: async () => {
      const browser = fakeBrowser([], `b${(launches += 1)}`)
      browser.close = () => new Promise(() => {})
      return browser
    },
    maxRenders: 1,
    closeTimeoutMs: 30,
  })
  ;(await holder.acquire()).release()
  const second = await guard(holder.acquire(), 2000)
  assert.equal(second.browser.name, 'b2')
  second.release()
})

test('renders of one language share a context, so a browser fetches the card\'s assets once', async () => {
  const opened = []
  const contextOf = createContextPool(async (browser, lang) => {
    opened.push(`${browser.name} ${lang}`)
    return { browser, lang }
  })
  const b1 = { name: 'b1' }
  const b2 = { name: 'b2' }
  const first = await contextOf(b1, 'en')
  assert.equal(await contextOf(b1, 'en'), first)
  assert.notEqual(await contextOf(b1, 'es'), first)
  assert.notEqual(await contextOf(b2, 'en'), first)
  assert.deepEqual(opened, ['b1 en', 'b1 es', 'b2 en'])
})

test('concurrent renders open one context, and a context that fails to open is not kept', async () => {
  let opened = 0
  const contextOf = createContextPool(async () => {
    opened += 1
    await sleep(5)
    if (opened === 1) throw new Error('target crashed')
    return { opened }
  })
  const browser = {}
  const failed = await Promise.allSettled([contextOf(browser, 'en'), contextOf(browser, 'en')])
  assert.deepEqual(failed.map((result) => result.status), ['rejected', 'rejected'])
  const [a, b] = await Promise.all([contextOf(browser, 'en'), contextOf(browser, 'en')])
  assert.equal(a, b)
  assert.equal(opened, 2)
})

test('a context that stopped working is forgotten, so the next render opens a new one', async () => {
  let opened = 0
  const contextOf = createContextPool(async () => ({ id: (opened += 1) }))
  const browser = {}
  const stale = await contextOf(browser, 'en')
  contextOf.forget(browser, 'en', stale)
  assert.equal((await contextOf(browser, 'en')).id, 2)
  // Forgetting a context that was already replaced leaves the replacement alone.
  contextOf.forget(browser, 'en', stale)
  assert.equal((await contextOf(browser, 'en')).id, 2)
})
