import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Button, ConfigProvider, Result, Skeleton, Tooltip, Typography, theme } from 'antd'
import { QuestionCircleOutlined } from '@ant-design/icons'
import './page.css'

export function PageHeader({ title, back, hint, children }: {
  title: string; back?: { href: string; label: string }; hint?: ReactNode; children?: ReactNode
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
      '--page-header-hint': token.colorTextTertiary,
      '--page-header-motion': token.motionDurationMid,
    } as CSSProperties}>
      <div className="page-header-row">
        <Typography.Title className={hint ? 'page-header-title page-header-title-hint' : 'page-header-title'}>
          {title}
          {hint && <Tooltip title={hint}>
            <QuestionCircleOutlined className="page-header-hint" tabIndex={0} aria-label="查看说明" />
          </Tooltip>}
        </Typography.Title>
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
