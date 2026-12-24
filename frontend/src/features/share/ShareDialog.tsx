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

function ExportPreview({ file, label }: { file: File; label: string }) {
  const image = useRef<HTMLImageElement>(null)
  useEffect(() => {
    const element = image.current
    if (!element) return
    const source = URL.createObjectURL(file)
    element.src = source
    return () => URL.revokeObjectURL(source)
  }, [file])

  return <div className="share-frame share-frame--preview"><img ref={image} alt={label} /></div>
}

function ShareOptions({ target }: { target: ShareTarget }) {
  const { t, i18n } = useTranslation()
  const [format, setFormat] = useState<ShareFormat>('story')
  const [notice, setNotice] = useState('')
  const [storyNeedsTap, setStoryNeedsTap] = useState(false)
  const [sharing, setSharing] = useState(false)
  const shareInProgress = useRef(false)
  const frame = useRef<HTMLDialogElement>(null)
  const linkField = useRef<HTMLInputElement>(null)
  const [nativeShare] = useState(() => typeof navigator.share === 'function' &&
    window.matchMedia('(hover: none) and (pointer: coarse)').matches)
  const lang = i18n.resolvedLanguage ?? i18n.language
  const url = shareUrl(target, lang)
  const message = t('note' in target ? 'share.messageNote' : 'share.messageFridge')
  const imagePath = shareImagePath(target, format, lang)
  const image = useQuery({
    queryKey: ['share-png', imagePath],
    queryFn: async ({ signal }) => {
      const response = await fetch(imagePath, { cache: 'no-store', signal })
      if (!response.ok) throw new Error('share_unavailable')
      const blob = await response.blob()
      if (blob.type !== 'image/png' || blob.size === 0) throw new Error('share_unavailable')
      return new File([blob], `fridge-notes-${format}.png`, { type: blob.type })
    },
    // Prepare the actual preview in the background, independently of sharing the link.
    enabled: nativeShare,
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: 0,
    gcTime: 0,
  })
  const file = image.isSuccess && !image.isFetching ? image.data : null
  const storyImage = nativeShare && format === 'story' && file ? { files: [file] } : null

  useEffect(() => {
    frame.current?.showModal()
  }, [])

  const close = () => {
    frame.current?.close()
    useShare.getState().close()
  }

  const copy = async (selectOnFailure = true) => {
    try {
      await navigator.clipboard.writeText(url)
      setNotice(t('share.copied'))
    } catch {
      if (selectOnFailure) linkField.current?.select()
      setNotice(t(selectOnFailure ? 'share.copyManually' : 'share.storyCopyFailed'))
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

  const share = async (data: ShareData, story = false) => {
    if (shareInProgress.current) return
    shareInProgress.current = true
    setSharing(true)
    if (!story) setNotice('')
    try {
      if (navigator.canShare?.(data) === false) {
        setNotice(t(story ? 'share.storyShareFailed' : 'share.nativeUnavailable'))
        return
      }
      if (story && !storyNeedsTap) {
        await copy(false)
        if (!frame.current?.open) return
        // The clipboard prompt can outlast the tap required to open the system share menu.
        if (navigator.userActivation?.isActive === false) {
          setStoryNeedsTap(true)
          return
        }
      }
      if (story) setStoryNeedsTap(false)
      await navigator.share(data)
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        setNotice(t(story ? 'share.storyShareFailed' : 'share.nativeUnavailable'))
      }
    } finally {
      shareInProgress.current = false
      setSharing(false)
    }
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
          {file ? <ExportPreview file={file} label={t('share.preview')} /> : <ShareCard target={target} format={format} preview />}
        </div>
        <div className="share-dialog__controls">
          <fieldset className="share-dialog__formats" disabled={sharing}>
            <legend>{t('share.format')}</legend>
            {formats.map((item) => (
              <label className="share-dialog__format" key={item}>
                <input type="radio" name="share-format" checked={format === item} onChange={() => {
                  setFormat(item)
                  setNotice('')
                  setStoryNeedsTap(false)
                }} />
                <i className={`share-format share-format--${item}`} aria-hidden="true" />
                <span><b>{t(`share.${item}`)}</b><small>{dimensions[item]}</small></span>
              </label>
            ))}
          </fieldset>
          <div className="share-dialog__row share-dialog__link">
            <input id="share-link" aria-label={t('share.link')} ref={linkField} value={url} readOnly />
            <button type="button" disabled={sharing} onClick={() => void copy()}>{t('share.copy')}</button>
          </div>
          <div className="share-dialog__row">
            {nativeShare && (
              <button type="button" className="chunk" disabled={sharing}
                onClick={() => void share({ text: message, url })}>{t('share.send')}</button>
            )}
            {storyImage && navigator.canShare?.(storyImage) && (
              <button type="button" disabled={sharing} onClick={() => void share(storyImage, true)}>
                {t(storyNeedsTap ? 'share.sendImage' : 'share.copyAndSendImage')}
              </button>
            )}
            <button type="button" disabled={image.isFetching || sharing} onClick={() => void download()}>{t('share.download')}</button>
          </div>
          <p role="status" className={notice || image.isFetching || image.isError ? 'share-dialog__status' : 'vh'}>
            {notice || (image.isFetching ? t('share.preparing') : image.isError ? t('share.unavailable') : '')}
          </p>
        </div>
      </div>
    </dialog>
  )
}
