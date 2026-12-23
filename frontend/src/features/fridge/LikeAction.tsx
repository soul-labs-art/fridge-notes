import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Heart } from 'pixelarticons/react/Heart.js'
import { useTranslation } from 'react-i18next'

import { setNoteLike } from '../../api/client'
import { FRIDGE_SLUG, notesKey } from '../../api/queries'
import type { Note } from '../../api/types'
import { errorMessage } from '../../i18n'

const icon = <Heart width={15} height={13} aria-hidden="true" focusable={false} />

export function LikeAction({ note, readOnly }: { note: Note; readOnly?: boolean }) {
  const { t } = useTranslation()
  const count = t('like.count', { count: note.like_count })
  return readOnly ? (
    <span className="note__like" role="img" aria-label={count} data-tip={count}>
      {icon}<span aria-hidden="true">{note.like_count}</span>
    </span>
  ) : (
    <LikeButton note={note} count={count} />
  )
}

function LikeButton({ note, count }: { note: Note; count: string }) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const mutation = useMutation({
    mutationFn: (liked: boolean) => setNoteLike(FRIDGE_SLUG, note.id, liked),
    onSuccess: () => client.invalidateQueries({ queryKey: notesKey }),
  })

  return (
    <div className="note__like">
      <button
        type="button"
        className="note__act note__like-button"
        aria-label={t('like.button', { count })}
        data-tip={t('like.button', { count })}
        aria-pressed={note.liked}
        aria-disabled={mutation.isPending}
        onClick={() => { if (!mutation.isPending) mutation.mutate(!note.liked) }}
      >
        {icon}<span aria-hidden="true">{note.like_count}</span>
      </button>
      {mutation.isError && <span className="note__like-error" role="status">{errorMessage(t, mutation.error)}</span>}
    </div>
  )
}
