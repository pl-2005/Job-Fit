import { useEffect, useRef, useState } from 'react'
import { CaretDownOutlined, CaretRightOutlined, LoadingOutlined } from '@ant-design/icons'
import { Flex, Tag, Tooltip, Typography } from 'antd'
import { capabilityDescriptions, capabilityNames, pendingCapabilities, verifiableCapabilities,
  type Capability, type Check } from './models'
import './capability-tags.css'

const holdDelay = 600

function stateOf(check?: Check) {
  return check?.state === 'passed' ? 'passed' : check?.state === 'failed' ? 'failed' : 'untested'
}

/** 展示模型的能力结果；传入 onTest 时补全未测试项，并允许长按单独测试。 */
export function CheckTags({ checks, onTest, testing, disabled }: {
  checks: Check[]; onTest?: (kind: Capability) => Promise<void>; testing?: Capability[]; disabled?: boolean
}) {
  if (!onTest) {
    if (!checks.length) return <Typography.Text type="secondary">待验证能力</Typography.Text>
    return <Flex gap={4} wrap>
      {checks.map(check => <Tag key={check.kind} color={check.state === 'passed' ? 'success'
        : check.state === 'failed' ? 'error' : 'default'}>{capabilityNames[check.kind]}</Tag>)}
    </Flex>
  }
  return <Flex gap={4} wrap>
    {verifiableCapabilities.map(kind => <CapabilityTag key={kind} kind={kind}
      check={checks.find(check => check.kind === kind)} onTest={onTest} disabled={disabled}
      busy={testing?.includes(kind)} />)}
  </Flex>
}

/** 「全部能力」汇总标签：单击展开或收起能力标签，长按测试未通过或未测试的项。 */
export function CapabilityToggle({ checks, expanded, disabled, onToggle, onTest }: {
  checks: Check[]; expanded: boolean; disabled?: boolean
  onToggle: () => void; onTest: (kinds: Capability[]) => Promise<void>
}) {
  const pending = pendingCapabilities(checks)
  return <HoldTag label="全部能力"
    icon={expanded ? <CaretDownOutlined /> : <CaretRightOutlined />}
    tip={'单击展开/收起' + (pending.length ? '；长按测试待测能力' : '')}
    ariaLabel={'全部能力：' + (expanded ? '收起' : '展开') + '能力标签'
      + (pending.length ? '，长按测试待测能力' : '')}
    ariaExpanded={expanded} disabled={disabled || !pending.length}
    onActivate={onToggle} onHold={() => onTest(pending)} />
}

/** 未通过或未测试的能力长按 0.6 秒后发起单项验证，按住时标签内填充进度。 */
function CapabilityTag({ kind, check, onTest, busy, disabled }: {
  kind: Capability; check?: Check; onTest: (kind: Capability) => Promise<void>
  busy?: boolean; disabled?: boolean
}) {
  const state = stateOf(check)
  const hint = state === 'passed' ? '已通过' : state === 'failed'
    ? '未通过，长按重测' : '未测试，长按测试'
  const testable = state !== 'passed' && !disabled
  return <HoldTag label={capabilityNames[kind]}
    color={state === 'passed' ? 'success' : state === 'failed' ? 'error' : 'default'}
    tip={capabilityDescriptions[kind] + '。' + hint}
    ariaLabel={capabilityNames[kind] + '：' + hint}
    disabled={!testable} busy={busy} onHold={testable ? () => onTest(kind) : undefined} />
}

/** 同时支持单击激活与长按执行的标签，长按满 1 秒时放弃随后的单击。 */
function HoldTag({ label, icon, tip, color, ariaLabel, ariaExpanded, disabled, busy, onHold, onActivate }: {
  label: React.ReactNode; icon?: React.ReactNode; tip?: string; color?: string
  ariaLabel: string; ariaExpanded?: boolean; disabled?: boolean; busy?: boolean
  onHold?: () => Promise<void>; onActivate?: () => void
}) {
  const [holding,setHolding] = useState(false)
  const [testing,setTesting] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const longPressed = useRef(false)
  useEffect(() => () => clearTimeout(timer.current),[])
  const running = testing || !!busy
  const testable = !!onHold && !disabled && !running
  const clickable = !!onActivate || testable
  function cancel() {
    clearTimeout(timer.current)
    timer.current = undefined
    setHolding(false)
  }
  function hold() {
    longPressed.current = false
    if (!testable || timer.current) return
    setHolding(true)
    timer.current = setTimeout(() => {
      timer.current = undefined
      longPressed.current = true
      setHolding(false)
      setTesting(true)
      onHold!().catch(() => {}).finally(() => setTesting(false))
    },holdDelay)
  }
  const tag = <Tag color={color} className={'capability-tag' + (clickable ? ' is-clickable' : '')}
    tabIndex={clickable ? 0 : undefined} aria-label={running ? ariaLabel + '，测试中' : ariaLabel}
    aria-expanded={ariaExpanded} icon={running ? <LoadingOutlined spin /> : icon}
    onClick={() => {
      if (longPressed.current) { longPressed.current = false; return }
      onActivate?.()
    }}
    onPointerDown={hold} onPointerUp={cancel} onPointerLeave={cancel} onPointerCancel={cancel}
    onKeyDown={event => {
      if (event.key === 'Enter' && onActivate) {
        event.preventDefault()
        if (!event.repeat) onActivate()
      } else if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); hold() }
    }}
    onKeyUp={event => { if (event.key === ' ' || event.key === 'Enter') cancel() }}
    onContextMenu={event => { if (testable) event.preventDefault() }}>
    {holding && <span className="capability-tag-progress" aria-hidden="true" />}
    {label}
  </Tag>
  return tip ? <Tooltip placement="bottom" title={running ? '测试中…' : tip}>{tag}</Tooltip> : tag
}
