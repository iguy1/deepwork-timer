import { useEffect, useRef } from 'react'

export type CompletionInfo = {
  title: string
  subline: string
  nextLabel: string
}

type Props = {
  info: CompletionInfo
  onStartNext: () => void
  onDismiss: () => void
}

const AUTO_DISMISS_MS = 8000
const CONFETTI_MS = 3000
const PARTICLES = 120

type Particle = {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  rot: number
  vr: number
  color: string
}

function ConfettiCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) {
      return
    }

    const dpr = window.devicePixelRatio || 1
    const width = window.innerWidth
    const height = window.innerHeight
    canvas.width = width * dpr
    canvas.height = height * dpr
    ctx.scale(dpr, dpr)

    const styles = getComputedStyle(document.documentElement)
    const accent = styles.getPropertyValue('--accent').trim() || '#38bdf8'
    const colors = [accent, '#f59e0b', '#ec4899', '#22c55e', '#8b5cf6', '#38bdf8']

    const particles: Particle[] = Array.from({ length: PARTICLES }, () => {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.6
      const speed = 8 + Math.random() * 10
      return {
        x: width / 2,
        y: height * 0.55,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 6 + Math.random() * 6,
        rot: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 0.4,
        color: colors[Math.floor(Math.random() * colors.length)],
      }
    })

    let frame = 0
    const startedAt = performance.now()

    const tick = (now: number) => {
      const elapsed = now - startedAt
      ctx.clearRect(0, 0, width, height)
      const fade = elapsed > CONFETTI_MS - 600 ? Math.max(0, (CONFETTI_MS - elapsed) / 600) : 1

      for (const p of particles) {
        p.vy += 0.28
        p.vx *= 0.99
        p.x += p.vx
        p.y += p.vy
        p.rot += p.vr
        ctx.save()
        ctx.globalAlpha = fade
        ctx.translate(p.x, p.y)
        ctx.rotate(p.rot)
        ctx.fillStyle = p.color
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2)
        ctx.restore()
      }

      if (elapsed < CONFETTI_MS) {
        frame = requestAnimationFrame(tick)
      } else {
        ctx.clearRect(0, 0, width, height)
      }
    }

    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [])

  return <canvas ref={canvasRef} className="confetti-canvas" aria-hidden="true" />
}

function CompletionOverlay({ info, onStartNext, onDismiss }: Props) {
  const reducedMotion =
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const startRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    startRef.current?.focus()
    const timeoutId = window.setTimeout(onDismiss, AUTO_DISMISS_MS)
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onDismiss()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.clearTimeout(timeoutId)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [onDismiss])

  return (
    <div className="completion-overlay" onClick={onDismiss} role="presentation">
      {!reducedMotion && <ConfettiCanvas />}
      <div
        className="completion-card"
        role="alertdialog"
        aria-live="assertive"
        aria-label={info.title}
        onClick={(event) => event.stopPropagation()}
      >
        <h2 className="completion-title">{info.title}</h2>
        <p className="completion-subline">{info.subline}</p>
        <div className="completion-actions">
          <button ref={startRef} className="primary" type="button" onClick={onStartNext}>
            {info.nextLabel}
          </button>
          <button className="ghost" type="button" onClick={onDismiss}>
            Dismiss
          </button>
        </div>
      </div>
    </div>
  )
}

export default CompletionOverlay
