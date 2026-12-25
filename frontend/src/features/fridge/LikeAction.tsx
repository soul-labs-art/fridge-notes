import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Heart } from 'pixelarticons/react/Heart.js'
import { useTranslation } from 'react-i18next'

import { setNoteLike } from '../../api/client'
import { FRIDGE_SLUG, notesKey } from '../../api/queries'
import type { Note, NotesResponse } from '../../api/types'
import { errorMessage } from '../../i18n'

/** The pixel heart is only an outline: the shape under it is its inside, painted when the note is liked. */
const icon = (
  <svg viewBox="0 0 24 24" width={15} height={13} aria-hidden="true" focusable={false}>
    <path className="note__like-fill" fill="none" d="M5 4h4v2h2v2h2V6h2V4h4v2h2v6h-2v2h-2v2h-2v2h-2v2h-2v-2H9v-2H7v-2H5v-2H3V6h2z" />
    <Heart />
  </svg>
)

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
    onSuccess: (stats) => {
      client.setQueryData<NotesResponse>(notesKey, (old) => old && {
        ...old,
        notes: old.notes.map((other) => other.id === note.id ? { ...other, ...stats } : other),
      })
      void client.invalidateQueries({ queryKey: notesKey })
    },
  })
  // The heart answers the press at once; if the server refuses, it goes back.
  const liked = mutation.isPending ? mutation.variables : note.liked

  return (
    <div className="note__like">
      <button
        type="button"
        className="note__act note__like-button"
        aria-label={t('like.button', { count })}
        data-tip={t('like.button', { count })}
        aria-pressed={liked}
        aria-disabled={mutation.isPending}
        onClick={() => { if (!mutation.isPending) mutation.mutate(!note.liked) }}
      >
        {icon}<span aria-hidden="true">{note.like_count}</span>
      </button>
      {mutation.isError && <span className="note__like-error" role="status">{errorMessage(t, mutation.error)}</span>}
    </div>
  )
}
