import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import type { ReactNode } from 'react'

type Props = {
  title: string
  onClose: () => void
  children: ReactNode
}

export default function FullscreenOverlay({ title, onClose, children }: Props) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [onClose])

  const overlay = (
    <>
      <div className="ba-back" onClick={onClose} />
      <section className="ba-modal" role="dialog" aria-label={title} style={{ width: 'min(1200px, calc(100vw - 32px))', maxHeight: 'calc(100vh - 32px)' }}>
        <header className="ba-head">
          <h2 style={{ flex: 1 }}>{title}</h2>
          <button type="button" className="ba-x" onClick={onClose} aria-label="Close">
            &times;
          </button>
        </header>
        <div className="ba-body">{children}</div>
      </section>
    </>
  )

  // Portaled to the themed `.as-root` (not rendered in place) so it sits above the header and nav
  // rail and still picks up the light/dark theme variables.
  const root = document.querySelector('.as-root') ?? document.body
  return createPortal(overlay, root)
}
