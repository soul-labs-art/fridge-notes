import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ShareDialog } from './ShareDialog'
import { useShare } from './share'

type Pending = { format: string; finish: () => void }

describe('the share dialog prepares at most two pictures at once', () => {
  const started: Pending[] = []
  const formats = () => started.map((item) => item.format)

  beforeEach(() => {
    started.length = 0
    HTMLDialogElement.prototype.showModal = function showModal() { this.setAttribute('open', '') }
    HTMLDialogElement.prototype.close = function close() { this.removeAttribute('open') }
    vi.stubGlobal('fetch', (path: string) => new Promise<Response>((resolve) => {
      const format = new URL(path, 'http://localhost').searchParams.get('format') ?? ''
      started.push({
        format,
        finish: () => resolve(new Response(new Blob(['png'], { type: 'image/png' }))),
      })
    }))
    URL.createObjectURL = () => 'blob:preview'
    URL.revokeObjectURL = () => {}
    useShare.setState({ target: { at: '2026-01-01T10:00:00.000Z' } })
  })

  const open = () => render(
    <QueryClientProvider client={new QueryClient()}><ShareDialog /></QueryClientProvider>,
  )
  const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)) })

  it('starts the selected format and the next one together, and no third', async () => {
    open()
    await settle()

    expect(formats()).toEqual(['story', 'square'])
  })

  it('starts the last format as soon as a slot frees, never with two running', async () => {
    open()
    await settle()
    await act(async () => { started[0].finish() })
    await settle()

    expect(formats()).toEqual(['story', 'square', 'wide'])
  })

  it('does not start a third render when a format is picked while two run', async () => {
    open()
    await settle()
    fireEvent.click(screen.getByRole('radio', { name: /1200×630/ }))
    await settle()

    expect(formats()).toEqual(['story', 'square'])
    await act(async () => { started[1].finish() })
    await settle()
    expect(formats()).toEqual(['story', 'square', 'wide'])
  })
})
