/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import App from '../App'
import { ReportDialog } from '../features/report/ReportDialog'
import { useShare } from '../features/share/share'
import { NOW, mockApi } from '../test/fixtures'
import { useReport } from '../store/report'
import { Cutout } from './Cutout'

const strips = (el: Element | null) => [...(el?.querySelectorAll(':scope > .cut__tape') ?? [])]

describe('Cutout tape (S10)', () => {
  it('keeps two strips by default, one on each top corner', () => {
    const { container } = render(<Cutout className="x">hola</Cutout>)

    const sides = strips(container.querySelector('.cut')).map((tape) => tape.className)
    expect(sides).toEqual(['cut__tape cut__tape--a', 'cut__tape cut__tape--b'])
  })

  it.each([0, 1, 2] as const)('renders exactly %i strip(s) when asked for that many', (tapes) => {
    const { container } = render(<Cutout className="x" tapes={tapes}>hola</Cutout>)

    expect(strips(container.querySelector('.cut'))).toHaveLength(tapes)
  })

  it('hangs a single strip from the left corner unless told which side', () => {
    const left = render(<Cutout className="x" tapes={1}>a</Cutout>)
    expect(strips(left.container.querySelector('.cut')).map((tape) => tape.className)).toEqual(['cut__tape cut__tape--a'])
    left.unmount()

    const right = render(<Cutout className="x" tapes={1} tapeSide="b">b</Cutout>)
    expect(strips(right.container.querySelector('.cut')).map((tape) => tape.className)).toEqual(['cut__tape cut__tape--b'])
  })

  it('draws the strips as decoration only and still shows its children (and `taped={false}` still means none)', () => {
    const { container, getByText } = render(<Cutout className="x" tapes={2}>contenido</Cutout>)
    expect(getByText('contenido')).toBeTruthy()
    for (const tape of strips(container.querySelector('.cut'))) expect(tape.getAttribute('aria-hidden')).toBe('true')

    const bare = render(<Cutout className="y" taped={false}>sin cinta</Cutout>)
    expect(bare.container.querySelectorAll('.cut__tape')).toHaveLength(0)
  })
})

describe('the secondary panels carry less tape (S10)', () => {
  afterEach(() => {
    useReport.getState().cancel()
    useShare.getState().close()
  })

  it('has one strip on the taskbar, brand plate, visitors window and tab, and none on the capacity plate', () => {
    mockApi({})
    const { container } = render(<App />)

    expect(strips(container.querySelector('.taskbar'))).toHaveLength(1)
    expect(strips(container.querySelector('.brandp'))).toHaveLength(1)
    expect(strips(container.querySelector('.capp'))).toHaveLength(0)
    expect(strips(container.querySelector('.under'))).toHaveLength(1)
    expect(container.querySelectorAll('.cmptab > .cut__tape')).toHaveLength(1)
    // 9 strips on these panels before this change.
    expect(container.querySelectorAll('.cut__tape')).toHaveLength(4)
  })

  it('keeps both strips on the composer, where the tape holds the note being written', () => {
    mockApi({})
    const { container } = render(<App />)

    fireEvent.click(screen.getByRole('button', { name: 'New note' }))

    expect(strips(container.querySelector('.cmp'))).toHaveLength(2)
  })

  it('keeps both strips of the memory banner', () => {
    const css = readFileSync('src/styles/travel.css', 'utf8')
    const banner = /\.membar::before,\s*\.membar::after {([^}]*)}/.exec(css)?.[1] ?? ''

    expect(banner).toMatch(/background: var\(--tape-photo\)/)
    expect(css).toMatch(/\.membar::before {[^}]*rotate\(-28deg\)/)
    expect(css).toMatch(/\.membar::after {[^}]*rotate\(28deg\)/)
  })

  it('has one strip on the Date/Time window', () => {
    mockApi({})
    const { container } = render(<App />)

    fireEvent.click(screen.getByRole('button', { name: /Memories · travel to another day/ }))

    expect(strips(container.querySelector('.dtp'))).toHaveLength(1)
  })

  it('has one strip on the report confirm', () => {
    useReport.getState().ask('note-1', null)
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}><ReportDialog /></QueryClientProvider>,
    )

    expect(strips(container.querySelector('.rpt'))).toHaveLength(1)
  })

  it('has one strip on the share dialog', () => {
    mockApi({})
    HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) { this.setAttribute('open', '') }
    const { container } = render(<App />)

    act(() => useShare.getState().open({ at: NOW.toISOString() }, null))

    expect(strips(container.querySelector('.share-dialog__paper'))).toHaveLength(1)
  })
})
