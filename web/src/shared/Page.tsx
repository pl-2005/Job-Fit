import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Button, ConfigProvider, Result, Skeleton, Typography, theme } from 'antd'
import './page.css'

export function PageHeader({ title, back, children }: {
  title: string; back?: { href: string; label: string }; children?: ReactNode
}) {
  const { token } = theme.useToken()
  const marker = useRef<HTMLDivElement>(null)
  const header = useRef<HTMLElement>(null)
  const [compact, setCompact] = useState(false)

  useEffect(() => {
    const target = marker.current!
    const inset = parseFloat(getComputedStyle(header.current!).top)
    // The marker stays in the document flow while the header sticks and animates.
    const observer = new IntersectionObserver(([entry]) => {
      setCompact(entry.boundingClientRect.bottom < inset)
    }, { rootMargin: `-${inset}px 0px 0px` })
    observer.observe(target)
    return () => observer.disconnect()
  }, [])

  return <>
    <div className="page-header-marker" ref={marker} aria-hidden="true" />
    <header className="page-header" ref={header} data-compact={compact} style={{
      '--page-header-bg': token.colorBgLayout,
      '--page-header-border': token.colorBorderSecondary,
      '--page-header-motion': token.motionDurationMid,
    } as CSSProperties}>
      <div className="page-header-row">
        <Typography.Title className="page-header-title">{title}</Typography.Title>
        {(children || back) && <ConfigProvider componentSize="large">
          {children}
          {back && <Button href={back.href}>{back.label}</Button>}
        </ConfigProvider>}
      </div>
    </header>
  </>
}

export function Loading({ queries }: { queries: {error: Error | null; refetch: () => unknown}[] }) {
  const failed = queries.filter(q => q.error)
  return failed.length ? <Result status="warning" title="无法加载数据" subTitle={failed[0].error?.message}
    extra={<Button onClick={() => failed.forEach(q => q.refetch())}>重试</Button>} /> : <Skeleton active />
}
