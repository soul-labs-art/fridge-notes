import { useEffect, useState } from 'react'

const MINUTE = 60_000

/** Current time in ms, refreshed at every minute boundary (ageing and the clock only show minutes). */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const schedule = () => {
      timer = setTimeout(() => {
        setNow(Date.now())
        schedule()
      }, MINUTE - (Date.now() % MINUTE) + 50)
    }
    schedule()
    return () => clearTimeout(timer)
  }, [])
  return now
}
