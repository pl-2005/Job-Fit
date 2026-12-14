import { useCallback, useEffect, useLayoutEffect, useRef, useState, type UIEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button, Empty, Flex, Modal, Tag, Typography } from 'antd'
import { CheckCircleOutlined, ExclamationCircleOutlined } from '@ant-design/icons'
import { read } from '../../shared/api'
import { Loading } from '../../shared/Page'
import { sections, title, type Item } from '../../profile/model'
import { categories, type Analysis } from './model'

type Proof = Analysis['requirements'][number]['evidence'][number]

function Fact({proof,close}:{proof:Proof;close:()=>void}) {
  const fact = useQuery({queryKey:['fact-revision',proof.revisionId],
    queryFn:()=>read<Item>('/profile/items/'+proof.itemId+'/revisions/'+proof.revisionId)})
  const item = fact.data
  return <Modal open zIndex={1100} title="证据原文" onCancel={close} footer={null}>
    {item ? <Flex vertical gap="small">
      <Typography.Text type="secondary">{sections[item.kind][0]} · 第 {item.revisionNo} 版</Typography.Text>
      <Typography.Text strong>{title(item.data)}</Typography.Text>
      <Typography.Text>{[item.data.organization,item.data.startMonth,item.data.endMonth].filter(Boolean).join(' · ')}</Typography.Text>
      {item.data.detail}
      {item.data.facts?.map((line,i)=><div key={i}>{line}</div>)}
    </Flex>:<Loading queries={[fact]} />}
  </Modal>
}

function serial(index: number) {
  return String(index + 1).padStart(2, '0')
}

// 取自 Color Hunt 热门亮色系的候选色，进入页面时随机抽取 10 种并打乱顺序。
const BRIGHT_COLORS = [
  '#FF6B6B', '#FFD93D', '#6BCB77', '#4D96FF', '#FF9F43',
  '#A66CFF', '#00C2FF', '#FF7CA3', '#4ECDC4', '#F7B801',
  '#38BDF8', '#F472B6', '#FB923C', '#A3E635', '#2DD4BF',
  '#C084FC', '#FACC15', '#22D3EE', '#FB7185', '#34D399',
]

function pickPalette() {
  const pool = [...BRIGHT_COLORS]
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  return pool.slice(0, 10)
}

// 将一侧内容坐标按对应块的边界线性映射到另一侧，保证跨块时位置连续。
function mapContentY(sourceItems: (HTMLDivElement|null)[], targetItems: (HTMLDivElement|null)[], y: number) {
  let previousSource: number | null = null
  let previousTarget: number | null = null
  for (let i = 0; i < sourceItems.length; i++) {
    const source = sourceItems[i]
    const target = targetItems[i]
    if (!source || !target) continue
    const sourceTop = source.offsetTop
    const sourceBottom = sourceTop + source.offsetHeight
    const targetTop = target.offsetTop
    const targetBottom = targetTop + target.offsetHeight
    if (y < sourceTop) {
      const offset = previousSource !== null && previousTarget !== null
        ? previousTarget - previousSource
        : targetTop - sourceTop
      return y + offset
    }
    if (y <= sourceBottom) {
      const span = sourceBottom - sourceTop
      const ratio = span > 0 ? (y - sourceTop) / span : 0
      return targetTop + ratio * (targetBottom - targetTop)
    }
    previousSource = sourceBottom
    previousTarget = targetBottom
  }
  if (previousSource !== null && previousTarget !== null) {
    return y + (previousTarget - previousSource)
  }
  return y
}

export function EvidencePanel({analysis}: {analysis:Analysis}) {
  const [revision,select] = useState<Proof>()
  const [hover,setHover] = useState<number>()
  const [palette] = useState(pickPalette)
  const leftPane = useRef<HTMLDivElement>(null)
  const rightPane = useRef<HTMLDivElement>(null)
  const gutter = useRef<HTMLDivElement>(null)
  const leftItems = useRef<(HTMLDivElement|null)[]>([])
  const rightItems = useRef<(HTMLDivElement|null)[]>([])
  const shapes = useRef<(SVGPolygonElement|null)[]>([])
  const lastScroll = useRef({left:0, right:0})
  const anim = useRef<{side:'left'|'right'; desired:number; frame:number} | null>(null)
  const measureFrame = useRef<number | undefined>(undefined)
  const requirements = analysis.requirements

  const measure = useCallback(() => {
    const left = leftPane.current
    const right = rightPane.current
    const body = gutter.current
    if (!left || !right || !body) return
    const width = body.clientWidth
    const height = body.clientHeight
    if (!width || !height) return
    const headerHeight = left.querySelector<HTMLElement>('.compare-pane-header')?.offsetHeight ?? 0
    requirements.forEach((_, index) => {
      const shape = shapes.current[index]
      const leftItem = leftItems.current[index]
      const rightItem = rightItems.current[index]
      if (!shape || !leftItem || !rightItem) return
      const lt = leftItem.offsetTop - left.scrollTop - headerHeight
      const lb = lt + leftItem.offsetHeight
      const rt = rightItem.offsetTop - right.scrollTop - headerHeight
      const rb = rt + rightItem.offsetHeight
      if ((lb <= 0 && rb <= 0) || (lt >= height && rt >= height)) {
        shape.style.display = 'none'
        return
      }
      shape.style.display = ''
      shape.setAttribute('points', `0,${lt} ${width},${rt} ${width},${rb} 0,${lb}`)
    })
  }, [requirements])

  const scheduleMeasure = useCallback(() => {
    if (measureFrame.current !== undefined) return
    measureFrame.current = requestAnimationFrame(() => {
      measureFrame.current = undefined
      measure()
    })
  }, [measure])

  useLayoutEffect(() => {
    measure()
    scheduleMeasure()
  }, [measure, scheduleMeasure])

  useEffect(() => {
    window.addEventListener('resize', scheduleMeasure)
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleMeasure) : undefined
    if (observer) {
      if (leftPane.current) observer.observe(leftPane.current)
      if (rightPane.current) observer.observe(rightPane.current)
      if (gutter.current) observer.observe(gutter.current)
    }
    void document.fonts?.ready.then(scheduleMeasure)
    return () => {
      window.removeEventListener('resize', scheduleMeasure)
      observer?.disconnect()
      if (measureFrame.current !== undefined) cancelAnimationFrame(measureFrame.current)
      if (anim.current) cancelAnimationFrame(anim.current.frame)
    }
  }, [scheduleMeasure])

  function stopAnim() {
    if (!anim.current) return
    cancelAnimationFrame(anim.current.frame)
    anim.current = null
  }

  function animateTo(side: 'left' | 'right', desired: number) {
    if (anim.current) {
      anim.current.desired = desired
      if (anim.current.side === side) return
      cancelAnimationFrame(anim.current.frame)
      anim.current = null
    }
    const step = () => {
      const current = anim.current
      if (!current) return
      const pane = current.side === 'left' ? leftPane.current : rightPane.current
      if (!pane) { anim.current = null; return }
      const max = Math.max(0, pane.scrollHeight - pane.clientHeight)
      const goal = Math.min(max, Math.max(0, current.desired))
      const diff = goal - pane.scrollTop
      if (Math.abs(diff) <= 0.5) {
        pane.scrollTop = goal
        lastScroll.current[current.side] = pane.scrollTop
        anim.current = null
        measure()
        return
      }
      // 缓动逼近目标位置，避免对侧突然跳跃。
      pane.scrollTop += diff * 0.22
      lastScroll.current[current.side] = pane.scrollTop
      measure()
      current.frame = requestAnimationFrame(step)
    }
    anim.current = { side, desired, frame: requestAnimationFrame(step) }
  }

  function handleScroll(side: 'left' | 'right', event: UIEvent<HTMLDivElement>) {
    const source = event.currentTarget
    const other = side === 'left' ? 'right' : 'left'
    const delta = source.scrollTop - lastScroll.current[side]
    lastScroll.current[side] = source.scrollTop
    // 程序赋值（另一侧缓动或同步）触发的滚动事件，不算用户滚动。
    if (Math.abs(delta) < 0.5) {
      measure()
      return
    }
    // 用户直接滚动当前侧时，停止对当前侧的缓动。
    if (anim.current?.side === side) stopAnim()
    const target = other === 'left' ? leftPane.current : rightPane.current
    if (target) {
      const sourceItems = side === 'left' ? leftItems.current : rightItems.current
      const targetItems = other === 'left' ? leftItems.current : rightItems.current
      const headerHeight = source.querySelector<HTMLElement>('.compare-pane-header')?.offsetHeight ?? 0
      // 向下滚动对齐当前视口底部的对应内容，向上滚动对齐当前视口顶部的对应内容。
      const edge = delta > 0
        ? source.scrollTop + source.clientHeight
        : source.scrollTop + headerHeight
      const mapped = mapContentY(sourceItems, targetItems, edge)
      const desired = mapped - (delta > 0 ? source.clientHeight : headerHeight)
      const shouldMove = delta > 0
        ? desired > target.scrollTop + 0.5
        : desired < target.scrollTop - 0.5
      if (shouldMove) {
        animateTo(other, desired)
      } else if (anim.current?.side === other) {
        stopAnim()
      }
    }
    // 滚动后立即重算连接块，使中央对照随内容同步移动。
    measure()
  }

  if (!requirements.length) {
    return <div className="compare-state">
      <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="未提取到明确要求，请核对 JD" />
    </div>
  }

  return <>
    <div className="compare-panes">
      <div className="compare-pane compare-pane-left" ref={leftPane}
        onScroll={event=>handleScroll('left',event)}>
        <div className="compare-pane-header">JD 分析 · 岗位要求</div>
        {requirements.map((row,index)=><div key={row.id}
          className={'compare-item compare-left'+(hover===index ? ' is-hovered' : '')}
          ref={el=>{ if (el) leftItems.current[index] = el }}
          onMouseEnter={()=>setHover(index)}
          onMouseLeave={()=>setHover(current=>current===index ? undefined : current)}>
          <div className="compare-cell-head">
            <span className="compare-index">{serial(index)}</span>
            <Tag>{categories[row.category]}</Tag>
            {row.needsReview && <Tag color="warning">请核实原文含义</Tag>}
            <Typography.Text type="secondary" className="compare-locator">
              JD 第 {row.locator.startOffset+1}–{row.locator.endOffset} 字
            </Typography.Text>
          </div>
          <Typography.Text strong className="compare-quote">{row.quote}</Typography.Text>
        </div>)}
      </div>
      <div className="compare-gutter" aria-hidden="true">
        <div className="compare-gutter-head" />
        <div className="compare-gutter-body" ref={gutter}>
          <svg className="compare-connectors">
            {requirements.map((row,index)=><polygon key={row.id}
              className={'compare-connector'+(hover===index ? ' is-hovered' : '')}
              style={{fill:palette[index % palette.length]}}
              ref={el=>{ if (el) shapes.current[index] = el }} />)}
          </svg>
        </div>
      </div>
      <div className="compare-pane compare-pane-right" ref={rightPane}
        onScroll={event=>handleScroll('right',event)}>
        <div className="compare-pane-header">证据匹配 · 个人资料</div>
        {requirements.map((row,index)=>{
          const matched = row.evidence.length>0
          return <div key={row.id}
            className={'compare-item compare-right'+(hover===index ? ' is-hovered' : '')}
            ref={el=>{ if (el) rightItems.current[index] = el }}
            onMouseEnter={()=>setHover(index)}
            onMouseLeave={()=>setHover(current=>current===index ? undefined : current)}>
            <div className="compare-cell-head">
              <span className="compare-index">{serial(index)}</span>
              {matched ? <Tag color="success" icon={<CheckCircleOutlined />}>已匹配</Tag>
                : row.gap ? <Tag color="warning" icon={<ExclamationCircleOutlined />}>存在缺口</Tag>
                : <Tag>尚未匹配</Tag>}
            </div>
            <Flex vertical gap="small">
              {row.evidence.map(e=><div key={e.revisionId} className="compare-evidence">
                <Typography.Text>{e.explanation}</Typography.Text>
                <Button type="link" size="small" onClick={()=>select(e)}>查看依据</Button>
              </div>)}
              {row.gap && <div className="compare-gap">
                <Typography.Text>{row.gap}</Typography.Text>
              </div>}
              {!matched && !row.gap && <Typography.Text type="secondary">尚未匹配资料</Typography.Text>}
            </Flex>
          </div>
        })}
      </div>
    </div>
    {revision && <Fact proof={revision} close={()=>select(undefined)} />}
  </>
}
