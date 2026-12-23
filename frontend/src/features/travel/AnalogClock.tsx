import { useEffect, useState } from 'react'

const TICKS = Array.from({ length: 12 }, (_, i) => i)

/** Win98's analog clock and its digital twin, ticking every second while the window is open. */
export function Clock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])

  const seconds = now.getSeconds()
  const minutes = now.getMinutes() + seconds / 60
  const hours = (now.getHours() % 12) + minutes / 60
  const two = (n: number) => String(n).padStart(2, '0')

  return (
    <>
      <svg className="analog" viewBox="0 0 128 128" aria-hidden="true" focusable="false">
        <circle cx="64" cy="64" r="61" fill="#fff" stroke="#808080" strokeWidth="3" />
        <circle cx="64" cy="64" r="63" fill="none" stroke="#000" />
        {TICKS.map((i) => (
          <line
            key={i}
            x1="64"
            y1={i % 3 === 0 ? 8 : 12}
            x2="64"
            y2={i % 3 === 0 ? 20 : 17}
            stroke="#000"
            strokeWidth={i % 3 === 0 ? 3 : 2}
            transform={`rotate(${i * 30} 64 64)`}
          />
        ))}
        <line x1="64" y1="64" x2="64" y2="38" stroke="#000" strokeWidth="5" strokeLinecap="square" transform={`rotate(${hours * 30} 64 64)`} />
        <line x1="64" y1="64" x2="64" y2="22" stroke="#000" strokeWidth="3" strokeLinecap="square" transform={`rotate(${minutes * 6} 64 64)`} />
        <line x1="64" y1="72" x2="64" y2="16" stroke="#c00000" strokeWidth="1.5" transform={`rotate(${seconds * 6} 64 64)`} />
        <circle cx="64" cy="64" r="4" fill="#000" />
      </svg>
      <output className="digi" role="timer" aria-live="off">
        {two(now.getHours())}:{two(now.getMinutes())}:{two(seconds)}
      </output>
    </>
  )
}
