import { createContext, useContext, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

const SlotContext = createContext<{ node: HTMLElement | null; setNode: (node: HTMLElement | null) => void } | null>(null)

/** 让对话里的改稿操作渲染到简历草稿标题旁。 */
export function DraftActionProvider({ children }: { children: ReactNode }) {
  const [node, setNode] = useState<HTMLElement | null>(null)
  return <SlotContext.Provider value={{ node, setNode }}>{children}</SlotContext.Provider>
}

export function DraftActionSlot() {
  const slot = useContext(SlotContext)
  return <span ref={slot ? slot.setNode : undefined} />
}

export function DraftAction({ children, fallback }: { children: ReactNode; fallback?: ReactNode }) {
  const slot = useContext(SlotContext)
  if (!slot) return <>{fallback}</>
  return slot.node ? createPortal(children, slot.node) : null
}
