import { create } from 'zustand'

export type ShareTarget = { at: string } | { note: string }
export type ShareFormat = 'story' | 'square' | 'wide'

interface ShareState {
  target: ShareTarget | null
  open: (target: ShareTarget, returnTo: HTMLElement | null) => void
  close: () => void
}

export const useShare = create<ShareState>((set) => {
  let trigger: HTMLElement | null = null
  return {
    target: null,
    open: (target, returnTo) => {
      trigger = returnTo
      set({ target })
    },
    close: () => {
      set({ target: null })
      trigger?.focus()
      trigger = null
    },
  }
})

export const shareQuery = (target: ShareTarget): Record<string, string> =>
  'note' in target ? { note: target.note } : { at: target.at }

export const shareUrl = (target: ShareTarget, lang?: string) => {
  const path = 'note' in target ? `/n/${encodeURIComponent(target.note)}` : `/?${new URLSearchParams(shareQuery(target))}`
  const url = new URL(path, location.origin)
  if (lang === 'es' || lang === 'en') url.searchParams.set('lang', lang)
  url.searchParams.set('card', '2')
  return url.href
}

export const shareImagePath = (target: ShareTarget, format: ShareFormat, lang: string) =>
  `/api/fridges/global/share/image?${new URLSearchParams({ ...shareQuery(target), format, lang })}`
