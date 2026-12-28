import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ShareDialog } from './ShareDialog'
import { useShare } from './share'

type Pending = { format: string; finish: () => void }
let mode = 200

describe('the share dialog prepares one picture at a time', () => {
  const started: Pending[] = []
  const formats = () => started.map((item) => item.format)

  beforeEach(() => {
    started.length = 0
    mode = 200
    HTMLDialogElement.prototype.showModal = function showModal() { this.setAttribute('open', '') }
    HTMLDialogElement.prototype.close = function close() { this.removeAttribute('open') }
    vi.stubGlobal('fetch', (path: string) => new Promise<Response>((resolve) => {
      const format = new URL(path, 'http://localhost').searchParams.get('format') ?? ''
      const done = () => resolve(mode === 200
        ? new Response(new Blob(['png'], { type: 'image/png' }))
        : new Response('', { status: mode }))
      started.push({ format, finish: done })
      if (mode !== 200) done()
    }))
    URL.createObjectURL = () => 'blob:preview'
    URL.revokeObjectURL = () => {}
    useShare.setState({ target: { at: '2026-01-01T10:00:00.000Z' } })
  })

  const open = () => render(
    <QueryClientProvider client={new QueryClient()}><ShareDialog /></QueryClientProvider>,
  )
  const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)) })

  it('requests only the selected format', async () => {
    open()
    await settle()

    expect(formats()).toEqual(['story'])
    await act(async () => { started[0].finish() })
    await settle()
    expect(formats()).toEqual(['story'])
  })

  it('requests a picked format only once the running render is over, and reuses a fetched one', async () => {
    open()
    await settle()
    fireEvent.click(screen.getByRole('radio', { name: /1200×630/ }))
    await settle()
    expect(formats()).toEqual(['story'])

    await act(async () => { started[0].finish() })
    await settle()
    expect(formats()).toEqual(['story', 'wide'])
    await act(async () => { started[1].finish() })
    await settle()
    fireEvent.click(screen.getByRole('radio', { name: /1080×1920/ }))
    await settle()
    expect(formats()).toEqual(['story', 'wide'])
  })

  it('retries once by itself after a 5xx, then shows the error with the manual retry', async () => {
    mode = 503
    open()
    await settle()
    expect(formats()).toEqual(['story'])
    expect(document.querySelector('.share-dialog__placeholder p')?.textContent).toMatch(/\S/)
    expect(screen.queryByRole('button', { name: /retry|reintentar/i })).toBeNull()

    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 1700)) })
    expect(formats()).toEqual(['story', 'story'])
    expect(screen.getByRole('button', { name: /retry|reintentar/i })).toBeTruthy()
  })

  it('does not retry a 404 by itself', async () => {
    mode = 404
    open()
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 1700)) })

    expect(formats()).toEqual(['story'])
    expect(screen.getByRole('button', { name: /retry|reintentar/i })).toBeTruthy()
  })
})
