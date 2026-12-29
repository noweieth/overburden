import { useMemo } from 'react'
import { readOutline } from '../ledger/analyze.ts'
import { KINDS } from '../ledger/types.ts'

/** A session's chart in miniature. */
export function Outline({ data, width, height }: { data: string; width: number; height: number }) {
  const { beds, surface } = useMemo(() => {
    const steps = readOutline(data)
    const step = width / steps.length
    const beds = KINDS.map(() => '')
    let surface = ''
    steps.forEach((shares, i) => {
      let bottom = 0
      const left = (i * step).toFixed(1)
      const right = ((i + 1) * step).toFixed(1)
      shares.forEach((share, kind) => {
        if (!share) return
        const top = bottom + share
        const [low, high] = [bottom, top].map((each) => ((1 - each) * height).toFixed(1))
        beds[kind] += `M${left},${low}V${high}H${right}V${low}Z`
        bottom = top
      })
      const y = ((1 - bottom) * height).toFixed(1)
      surface += `${i ? 'L' : 'M'}${left},${y}H${right}`
    })
    return { beds, surface }
  }, [data, width, height])
  return (
    <svg
      className="outline"
      viewBox={`0 -1 ${width} ${height + 2}`}
      width={width}
      height={height + 2}
      aria-hidden="true"
    >
      {beds.map((path, i) => path && <path key={i} d={path} fill={`var(--${KINDS[i]})`} />)}
      <path className="surface" d={surface} />
    </svg>
  )
}
