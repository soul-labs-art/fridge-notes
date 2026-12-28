import { useQueries } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Close } from 'pixelarticons/react/Close.js'

import { Cutout } from '../../components/Cutout'
import { FridgeIcon } from '../../components/pixelIcons'
import { shareImagePath, shareUrl, type ShareFormat, type ShareTarget, useShare } from './share'

const formats: ShareFormat[] = ['story', 'square', 'wide']
const RETRY_DELAY = 1500
const dimensions: Record<ShareFormat, string> = { story: '1080×1920', square: '1080×1080', wide: '1200×630' }

export function ShareDialog() {
  const target = useShare((state) => state.target)
  return target ? <ShareOptions key={shareUrl(target)} target={target} /> : null
}

function ExportPreview({ file, label, hidden }: { file: File; label: string; hidden: boolean }) {
  const image = useRef<HTMLImageElement>(null)
  useEffect(() => {
    const element = image.current
    if (!element) return
    const source = URL.createObjectURL(file)
    element.src = source
    return () => URL.revokeObjectURL(source)
  }, [file])

  return <img ref={image} alt={label} hidden={hidden} />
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
  const images = useQueries({
    queries: formats.map((item) => {
      const path = shareImagePath(target, item, lang)
      return {
        queryKey: ['share-png', path],
        queryFn: async ({ signal }: { signal: AbortSignal }) => {
          const timeout = AbortSignal.timeout(35_000)
          const response = await fetch(path, { cache: 'no-store', signal: AbortSignal.any([signal, timeout]) })
          if (!response.ok) throw Object.assign(new Error('share_unavailable'), { status: response.status })
          const blob = await response.blob()
          if (blob.type !== 'image/png' || blob.size === 0) throw new Error('share_unavailable')
          return new File([blob], `fridge-notes-${item}.png`, { type: blob.type })
        },
        enabled: false,
        retry: false,
        staleTime: Infinity,
        gcTime: 0,
      }
    }),
  })
  const image = images[formats.indexOf(format)]
  // One render at a time on the 1-CPU renderer: only the selected format is requested, and a render started for
  // another format is not cancelled (it goes on server-side), so the next one waits for it.
  const busy = images.some((item) => item.fetchStatus !== 'idle')
  const pending = image.isPending && image.fetchStatus === 'idle'
  const next = !busy && pending ? image.refetch : undefined
  useEffect(() => {
    if (!next) return
    let active = true
    queueMicrotask(() => {
      if (active) void next({ cancelRefetch: false })
    })
    return () => { active = false }
  }, [next])
  const [retried, setRetried] = useState<ShareFormat[]>([])
  const failed = image.isError && !image.isFetching
  const status = (image.error as { status?: number } | null)?.status
  const autoRetry = failed && status !== 404 && !retried.includes(format)
  const retry = image.refetch
  useEffect(() => {
    if (!autoRetry || busy) return
    const timer = window.setTimeout(() => {
      setRetried((list) => [...list, format])
      void retry()
    }, RETRY_DELAY)
    return () => window.clearTimeout(timer)
  }, [autoRetry, busy, format, retry])
  const file = image.data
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

  const download = () => {
    setNotice('')
    if (!file || !frame.current?.open) return
    const source = URL.createObjectURL(file)
    const link = document.createElement('a')
    link.href = source
    link.download = file.name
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
    <dialog ref={frame} className="share-dialog" aria-labelledby="share-title"
      onClick={(event) => { if (event.target === event.currentTarget) close() }}
      onCancel={(event) => { event.preventDefault(); close() }}>
      <Cutout className="share-dialog__paper" tapes={1}>
        <div className="window collage-window share-dialog__window">
          <div className="title-bar">
            <FridgeIcon className="collage-window__icon" />
            <div className="title-bar-text"><h2 id="share-title">{t('share.trigger')}</h2></div>
            <button type="button" className="tbb share-dialog__close" aria-label={t('share.close')} data-tip={t('share.close')} onClick={close}>
              <Close width={16} height={16} aria-hidden="true" focusable={false} />
            </button>
          </div>
          <div className="window-body share-dialog__body">
            <div className={`share-dialog__preview share-dialog__preview--${format}`}>
              <div className="share-frame share-frame--preview">
                {images.map((item, index) => item.data && (
                  <ExportPreview key={formats[index]} file={item.data} label={t('share.preview')} hidden={format !== formats[index]} />
                ))}
                {!file && (
                  <div className="share-dialog__placeholder">
                    <p role="status">{t(failed && !autoRetry ? 'share.unavailable' : 'share.preparing')}</p>
                    {failed && !autoRetry && (
                      <button type="button" disabled={busy} onClick={() => void image.refetch()}>{t('fridge.retry')}</button>
                    )}
                  </div>
                )}
              </div>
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
                <button type="button" disabled={!file || sharing} onClick={download}>{t('share.download')}</button>
              </div>
              <p role="status" className={notice ? 'share-dialog__status' : 'vh'}>{notice}</p>
            </div>
          </div>
        </div>
      </Cutout>
    </dialog>
  )
}
