import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChangeEvent, CompositionEvent } from 'react'

/**
 * 带防抖与组合输入保护的文本输入。
 *
 * 组合输入（如拼音）期间只更新输入框显示值，不提交新值，因此不会用半成品
 * 文本触发筛选或请求；组合结束后再等待 delay 毫秒提交最终文本。
 * 用于会实时触发动作的输入框；普通表单字段在保存时取值，保持即时更新。
 */
export function useDebouncedInput(delay = 300) {
  const [value, setValue] = useState('')
  const [query, setQuery] = useState('')
  const composing = useRef(false)
  const timer = useRef<number | undefined>(undefined)

  const stop = useCallback(() => {
    if (timer.current !== undefined) {
      window.clearTimeout(timer.current)
      timer.current = undefined
    }
  }, [])

  useEffect(() => stop, [stop])

  const commit = useCallback((next: string) => {
    stop()
    timer.current = window.setTimeout(() => {
      timer.current = undefined
      setQuery(next)
    }, delay)
  }, [delay, stop])

  const onChange = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const next = event.target.value
    setValue(next)
    if (!composing.current) commit(next)
  }, [commit])

  const onCompositionStart = useCallback(() => {
    composing.current = true
    stop()
  }, [stop])

  const onCompositionEnd = useCallback((event: CompositionEvent<HTMLInputElement>) => {
    composing.current = false
    const next = event.currentTarget.value
    setValue(next)
    commit(next)
  }, [commit])

  const reset = useCallback(() => {
    stop()
    composing.current = false
    setValue('')
    setQuery('')
  }, [stop])

  return { value, query, onChange, onCompositionStart, onCompositionEnd, reset }
}
