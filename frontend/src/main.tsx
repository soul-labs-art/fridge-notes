import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import '98.css'
// Latin subsets only: notes are written in Spanish and English.
import '@fontsource/caveat/latin-400.css'
import '@fontsource/caveat/latin-ext-400.css'
import '@fontsource/gaegu/latin-400.css'
import '@fontsource/patrick-hand/latin-400.css'
import '@fontsource/patrick-hand/latin-ext-400.css'
import '@fontsource/reenie-beanie/latin-400.css'
import '@fontsource/shadows-into-light/latin-400.css'
import '@fontsource/shadows-into-light/latin-ext-400.css'
import './styles/tokens.css'
import './styles/collage-shapes.css'
import './styles/base.css'
import './styles/collage.css'
import './styles/chrome.css'
import './styles/composer.css'
import './styles/realtime.css'
import './styles/travel.css'
import './styles/share.css'
import './styles/compact.css'
import './styles/tooltip.css'
import { AppErrorBoundary } from './components/AppErrorBoundary'

const pageModule = (location.pathname === '/_render/share'
  ? import('./features/share/RenderShare')
  : import('./App')).catch((error: unknown) => ({ default: () => { throw error } }))

/** The most the backdrop waits for the scene; a slow connection or a failed request must never keep the app hidden. */
const GIVE_UP_MS = 4000
/** The length of the fade, as .boot's transition in index.html. */
const FADE_MS = 400
/** What the app marks when its first view is complete: the fridge once notes and catalog are in, the share card, or the error screen. */
const SCENE_READY = '#fridge[data-ready], .share-card[data-ready], .errscreen'

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))

/** The photos this screen is about to show: the ones index.html preloads for its window shape. */
function heroPhotos(): string[] {
  return [...document.head.querySelectorAll<HTMLLinkElement>('link[rel="preload"][as="image"]')]
    .filter((link) => !link.media || matchMedia(link.media).matches)
    .map((link) => link.href)
}

/** Waits until every picture is decoded; one that cannot be does not hold anything back. */
function decoded(sources: Iterable<string>) {
  return Promise.all([...new Set(sources)].map((src) => {
    const image = new Image()
    image.src = src
    return image.decode()
  })).catch(() => undefined)
}

/** What the notes on the door drew once they were in the page: stickers and magnets, paper textures, fruit. */
function notePictures(): string[] {
  const sources: string[] = []
  for (const element of document.querySelectorAll<HTMLElement>('#fridge .note, #fridge .note *')) {
    for (const [, url] of getComputedStyle(element).backgroundImage.matchAll(/url\("?([^")]+)"?\)/g)) sources.push(url!)
  }
  for (const image of document.querySelectorAll<HTMLImageElement>('#fridge img')) sources.push(image.src)
  return sources
}

function sceneReady(giveUp: Promise<void>) {
  return new Promise<void>((resolve) => {
    const observer = new MutationObserver(() => {
      if (document.querySelector(SCENE_READY)) stop()
    })
    const stop = () => {
      observer.disconnect()
      resolve()
    }
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-ready'] })
    if (document.querySelector(SCENE_READY)) stop()
    void giveUp.then(stop)
  })
}

function fadeOut(backdrop: HTMLElement) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return backdrop.remove()
  backdrop.classList.add('boot--leaving')
  const remove = () => backdrop.remove()
  backdrop.addEventListener('transitionend', remove, { once: true })
  // A hidden tab does not run transitions.
  setTimeout(remove, FADE_MS + 200)
}

/**
 * index.html paints a blurred kitchen and fridge over the page (.boot), so the first frame is never a bare wall and the
 * app does not arrive piece by piece. It goes once the whole scene is there (photos decoded, notes and catalog in,
 * the pictures and fonts the notes use loaded), in one fade, or after GIVE_UP_MS. It lets every pointer through meanwhile.
 */
async function releaseBackdrop() {
  const backdrop = document.querySelector<HTMLElement>('.boot')
  if (!backdrop) return
  // The renderer photographs this page: nothing may cover the card.
  if (location.pathname === '/_render/share') return backdrop.remove()
  const giveUp = wait(GIVE_UP_MS)
  const scene = (async () => {
    await Promise.all([decoded(heroPhotos()), sceneReady(giveUp)])
    // The notes are laid out: they have asked for their pictures and fonts.
    await nextFrame()
    await Promise.all([decoded(notePictures()), document.fonts?.ready])
  })()
  await Promise.race([scene, giveUp])
  // Let the sharp photos paint under the backdrop before it fades.
  await nextFrame()
  await nextFrame()
  fadeOut(backdrop)
}

/** The app stylesheets are loaded without blocking the first paint (vite.config.ts): the app starts once they are in. */
const stylesheetsLoaded = () => Promise.all([...document.head.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')]
  .filter((link) => !link.sheet)
  .map((link) => new Promise((resolve) => {
    link.addEventListener('load', resolve, { once: true })
    link.addEventListener('error', resolve, { once: true })
  })))

void releaseBackdrop()
// Start loading the chosen page while its stylesheets arrive.
void Promise.all([stylesheetsLoaded(), pageModule]).then(([, { default: Page }]) => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <AppErrorBoundary>
        <Page />
      </AppErrorBoundary>
    </StrictMode>,
  )
})
