import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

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
  const frame = useRef<HTMLDialogElement>(null)
  const linkField = useRef<HTMLInputElement>(null)
  const preview = useRef<HTMLImageElement>(null)
  const lang = i18n.resolvedLanguage ?? i18n.language
  const url = shareUrl(target, lang)
  const imagePath = shareImagePath(target, format, lang)
  const image = useQuery({
    queryKey: ['share-png', imagePath],
    queryFn: async () => {
      const response = await fetch(imagePath, { cache: 'no-store' })
      if (!response.ok) throw new Error('share_unavailable')
      return new File([await response.blob()], `fridge-notes-${format}.png`, { type: 'image/png' })
    },
    retry: false,
    staleTime: 0,
    gcTime: 0,
  })
  const file = image.isSuccess && !image.isFetching ? image.data : null
  const nativeShare = file && typeof navigator.share === 'function' &&
    navigator.canShare?.({ files: [file] })

  useEffect(() => {
    frame.current?.showModal()
  }, [])

  useEffect(() => {
    const img = preview.current
    if (!file || !img) return
    const source = URL.createObjectURL(file)
    img.src = source
    return () => URL.revokeObjectURL(source)
  }, [file])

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

  const download = () => {
    if (!file) return
    const source = URL.createObjectURL(file)
    const link = document.createElement('a')
    link.href = source
    link.download = file.name
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(source), 1000)
  }

  const share = async () => {
    if (!file) return
    if (!nativeShare) {
      await copy()
      return
    }
    try {
      await navigator.share({ files: [file], url, title: 'fridge-notes' })
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) setNotice(t('share.useDownload'))
    }
  }

  return (
    <dialog ref={frame} className="window share-dialog" aria-labelledby="share-title"
      onClick={(event) => { if (event.target === event.currentTarget) close() }}
      onCancel={(event) => { event.preventDefault(); close() }}>
      <i className="share-dialog__tape share-dialog__tape--left" aria-hidden="true" />
      <i className="share-dialog__tape share-dialog__tape--right" aria-hidden="true" />
      <div className="title-bar">
        <h2 id="share-title" className="title-bar-text">{t('share.trigger')}</h2>
        <button type="button" className="tbb" aria-label={t('share.close')} data-tip={t('share.close')} onClick={close}>×</button>
      </div>
      <div className="window-body share-dialog__body">
        <figure className="share-dialog__preview">
          {file && <img ref={preview} alt={t('share.preview')} />}
          <figcaption>{dimensions[format]}</figcaption>
        </figure>
        <div className="share-dialog__controls">
        <strong>{'note' in target ? t('share.noteTitle') : t('share.fridgeTitle')}</strong>
        <fieldset className="share-dialog__formats">
          <legend>{t('share.format')}</legend>
          {formats.map((item) => (
            <label className="share-dialog__format" key={item}>
              <input type="radio" name="share-format" checked={format === item} onChange={() => { setFormat(item); setNotice('') }} />
              <i className={`share-format share-format--${item}`} aria-hidden="true" />
              <span><b>{t(`share.${item}`)}</b><small aria-hidden="true">{dimensions[item]}</small></span>
            </label>
          ))}
        </fieldset>
        <label htmlFor="share-link">{t('share.link')}</label>
        <div className="share-dialog__row">
          <input id="share-link" ref={linkField} value={url} readOnly />
          <button type="button" onClick={() => void copy()}>{t('share.copy')}</button>
        </div>
        <div className="share-dialog__row">
          <button type="button" disabled={!file} onClick={() => void share()}>{t('share.send')}</button>
          <button type="button" disabled={!file} onClick={download}>{t('share.download')}</button>
          {image.isError && <button type="button" onClick={() => void image.refetch()}>{t('fridge.retry')}</button>}
        </div>
        <p role="status" className="share-dialog__status">
          {notice || (image.isFetching ? t('share.preparing') : image.isError ? t('share.unavailable') : '')}
        </p>
        </div>
      </div>
    </dialog>
  )
}
