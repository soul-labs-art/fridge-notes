import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Close } from 'pixelarticons/react/Close.js'

import { ShareCard } from './ShareCard'
import { shareImagePath, shareUrl, type ShareFormat, type ShareTarget, useShare } from './share'

const formats: ShareFormat[] = ['story', 'square', 'wide']
const dimensions: Record<ShareFormat, string> = { story: '1080×1920', square: '1080×1080', wide: '1200×630' }

export function ShareDialog() {
  const target = useShare((state) => state.target)
  return target ? <ShareOptions key={shareUrl(target)} target={target} /> : null
}

function ShareOptions({ target }: { target: ShareTarget }) {
  const { t, i18n } = useTranslation()
  const [format, setFormat] = useState<ShareFormat>('story')
  const [notice, setNotice] = useState('')
  const [shareOptions, setShareOptions] = useState(false)
  const frame = useRef<HTMLDialogElement>(null)
  const linkField = useRef<HTMLInputElement>(null)
  const hasNativeShare = typeof navigator.share === 'function'
  const [nativeOnPrimary] = useState(() => hasNativeShare &&
    window.matchMedia('(hover: none) and (pointer: coarse)').matches)
  const [shareFiles] = useState(() => hasNativeShare &&
    navigator.canShare?.({ files: [new File(['png'], 'fridge-notes.png', { type: 'image/png' })] }) === true)
  const lang = i18n.resolvedLanguage ?? i18n.language
  const url = shareUrl(target, lang)
  const imagePath = shareImagePath(target, format, lang)
  const image = useQuery({
    queryKey: ['share-png', imagePath],
    queryFn: async ({ signal }) => {
      const response = await fetch(imagePath, { cache: 'no-store', signal })
      if (!response.ok) throw new Error('share_unavailable')
      return new File([await response.blob()], `fridge-notes-${format}.png`, { type: 'image/png' })
    },
    // Native sharing must already have its file when the user taps the button.
    enabled: shareFiles && (nativeOnPrimary || shareOptions),
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: 0,
    gcTime: 0,
  })
  const file = image.isSuccess && !image.isFetching ? image.data : null
  const preparingShare = shareFiles && image.isFetching
  const showNativeDirectly = nativeOnPrimary && !shareOptions

  useEffect(() => {
    frame.current?.showModal()
  }, [])

  const close = () => {
    frame.current?.close()
    useShare.getState().close()
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setNotice(t('share.copied'))
    } catch {
      linkField.current?.select()
      setNotice(t('share.copyManually'))
    }
  }

  const download = async () => {
    setNotice('')
    const result = file ? undefined : await image.refetch()
    const exportFile = file ?? (result?.isSuccess ? result.data : null)
    if (!exportFile || !frame.current?.open) return
    const source = URL.createObjectURL(exportFile)
    const link = document.createElement('a')
    link.href = source
    link.download = exportFile.name
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(source), 1000)
  }

  const shareWithDevice = async () => {
    setNotice('')
    const data = file && navigator.canShare?.({ files: [file] }) ? { files: [file] } : { url }
    if (typeof navigator.share !== 'function' || navigator.canShare?.(data) === false) {
      setShareOptions(true)
      return
    }
    try {
      // Send the image by itself so the OS can offer apps that accept a photo.
      await navigator.share(data)
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) setShareOptions(true)
    }
  }

  const share = () => {
    if (showNativeDirectly) {
      void shareWithDevice()
      return
    }
    setShareOptions((visible) => !visible)
  }

  return (
    <dialog ref={frame} className="window share-dialog" aria-labelledby="share-title"
      onClick={(event) => { if (event.target === event.currentTarget) close() }}
      onCancel={(event) => { event.preventDefault(); close() }}>
      <div className="share-dialog__tapes" aria-hidden="true">
        <i className="share-dialog__tape share-dialog__tape--left" />
        <i className="share-dialog__tape share-dialog__tape--right" />
      </div>
      <div className="title-bar">
        <h2 id="share-title" className="title-bar-text">{t('share.trigger')}</h2>
        <button type="button" className="tbb" aria-label={t('share.close')} data-tip={t('share.close')} onClick={close}>
          <Close width={16} height={16} aria-hidden="true" focusable={false} />
        </button>
      </div>
      <div className="window-body share-dialog__body">
        <div className={`share-dialog__preview share-dialog__preview--${format}`}>
          <ShareCard target={target} format={format} preview />
        </div>
        <div className="share-dialog__controls">
          <fieldset className="share-dialog__formats">
            <legend>{t('share.format')}</legend>
            {formats.map((item) => (
              <label className="share-dialog__format" key={item}>
                <input type="radio" name="share-format" checked={format === item} onChange={() => { setFormat(item); setNotice('') }} />
                <i className={`share-format share-format--${item}`} aria-hidden="true" />
                <span><b>{t(`share.${item}`)}</b><small>{dimensions[item]}</small></span>
              </label>
            ))}
          </fieldset>
          <div className="share-dialog__row share-dialog__link">
            <input id="share-link" aria-label={t('share.link')} ref={linkField} value={url} readOnly />
            <button type="button" onClick={() => void copy()}>{t('share.copy')}</button>
          </div>
          <div className="share-dialog__row">
            <button type="button" className="chunk" disabled={showNativeDirectly && preparingShare}
              aria-expanded={showNativeDirectly ? undefined : shareOptions}
              onClick={share}>{t('share.send')}</button>
            <button type="button" disabled={image.isFetching} onClick={() => void download()}>{t('share.download')}</button>
          </div>
          {format === 'story' && (
            <details className="share-dialog__story-help">
              <summary>{t('share.storyLink')}</summary>
              <p>{t('share.storyLinkHelp')}</p>
            </details>
          )}
          {shareOptions && (
            <div className="share-dialog__fallback">
              <a href={`https://wa.me/?${new URLSearchParams({ text: url })}`} target="_blank" rel="noopener noreferrer">
                {t('share.whatsapp')}
              </a>
              {hasNativeShare && (
                <button type="button" disabled={preparingShare} onClick={() => void shareWithDevice()}>
                  {t('share.moreApps')}
                </button>
              )}
              <p>{t('share.instagramFallback')}</p>
            </div>
          )}
          <p role="status" className={notice || image.isFetching || image.isError ? 'share-dialog__status' : 'vh'}>
            {notice || (image.isFetching ? t('share.preparing') : image.isError ? t('share.unavailable') : '')}
          </p>
        </div>
      </div>
    </dialog>
  )
}
