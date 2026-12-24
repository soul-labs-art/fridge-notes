/** Use the same Open Graph tags in Vite and in the production server. */
export async function shareMetadata(html: string, requestUrl: string, api: string): Promise<string> {
  const url = new URL(requestUrl, 'http://localhost')
  const note = /^\/n\/([a-f\d-]{36})\/?$/i.exec(url.pathname)?.[1]
  const at = url.pathname === '/' ? url.searchParams.get('at') : null
  if (!note && !at) return html
  const query = new URLSearchParams(note ? { note } : { at: at! })
  const lang = url.searchParams.get('lang')
  if (lang) query.set('lang', lang)
  try {
    const response = await fetch(`${api}/api/fridges/global/share/metadata?${query}`, {
      signal: AbortSignal.timeout(4000),
    })
    if (!response.ok) return html
    const meta = await response.json() as Record<string, string | number>
    const image = new URL(String(meta.image))
    const canonical = new URL(String(meta.url))
    const locale = lang?.toLowerCase() === 'en' ? 'en' : 'es'
    image.searchParams.set('lang', locale)
    if (lang) canonical.searchParams.set('lang', locale)
    // A new card revision gives social crawlers a distinct URL for the corrected artwork.
    if (url.searchParams.get('card') === '2') {
      image.searchParams.set('card', '2')
      canonical.searchParams.set('card', '2')
    }
    const tags = {
      'og:type': 'website',
      'og:title': meta.title,
      'og:description': meta.description,
      'og:url': canonical.href,
      'og:image': image.href,
      'og:image:width': meta.width,
      'og:image:height': meta.height,
      'twitter:card': 'summary_large_image',
    }
    const elements = Object.entries(tags).map(([name, value]) => {
      const escaped = String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
      const attr = name.startsWith('og:') ? 'property' : 'name'
      return `<meta ${attr}="${name}" content="${escaped}">`
    })
    return html.replace('</head>', () => elements.join('\n') + '\n</head>')
  } catch {
    // A temporary API failure should not prevent the app from loading.
    return html
  }
}
