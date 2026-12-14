import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { theme } from 'antd'
import './sticky-panel.css'

export function StickyPanel({ className, children, minWidth = 768 }: {
  className: string; children: ReactNode; minWidth?: number
}) {
  const { token } = theme.useToken()
  const [stuck, setStuck] = useState(false)
  const markerRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const media = matchMedia(`(min-width: ${minWidth}px)`)
    let observer: IntersectionObserver | undefined
    // 标记离开页头下边缘时卡片开始吸顶，用同一阈值切换融合样式。
    const observe = () => {
      observer?.disconnect()
      observer = undefined
      setStuck(false)
      const marker = markerRef.current
      const rail = panelRef.current
      if (!media.matches || !marker || !rail) return
      const inset = parseFloat(getComputedStyle(rail).top)
      if (!Number.isFinite(inset)) return
      observer = new IntersectionObserver(([entry]) => {
        setStuck(entry.boundingClientRect.bottom <= inset)
      }, { rootMargin: `-${inset}px 0px 0px` })
      observer.observe(marker)
    }
    observe()
    media.addEventListener('change', observe)
    return () => {
      media.removeEventListener('change', observe)
      observer?.disconnect()
    }
  }, [minWidth])
  return <>
    <div className="sticky-panel-marker" ref={markerRef} aria-hidden="true" />
    <div ref={panelRef} className={`sticky-panel ${className}${stuck ? ' is-stuck' : ''}`}
      style={{ '--panel-bg': token.colorBgLayout } as CSSProperties}>
      {children}
    </div>
  </>
}
