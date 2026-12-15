import { useEffect, useRef, useState } from 'react'
import { Drawer } from 'antd'
import cat from '../assets/cat.png'
import { SessionPanel } from '../resumes/chat/SessionPanel'
import './global-chat.css'

const target='00000000-0000-0000-0000-000000000000'
const positionKey='jobfit.chat.button-position'
type Point={x:number;y:number}

function readPosition():Point {
  try {
    const saved=JSON.parse(localStorage.getItem(positionKey) || 'null') as {x?:unknown;y?:unknown} | null
    if (typeof saved?.x==='number' && typeof saved?.y==='number') return {x:saved.x,y:saved.y}
  } catch { /* Use the default position. */ }
  return {x:window.innerWidth-164,y:window.innerHeight-92}
}

export function GlobalChat() {
  const [open,setOpen]=useState(false)
  const [position,setPosition]=useState(readPosition)
  const [dragging,setDragging]=useState(false)
  const button=useRef<HTMLDivElement>(null)
  const positionRef=useRef(position)
  const buttonSize=useRef({width:132,height:48})
  const activePointerId=useRef<number | undefined>(undefined)
  const dragOrigin=useRef({pointerX:0,pointerY:0,buttonX:0,buttonY:0})
  const dragged=useRef(false)
  const frame=useRef(0)
  const pendingPosition=useRef<Point | null>(null)

  function measureButton() {
    if (!button.current) return
    buttonSize.current={width:button.current.offsetWidth,height:button.current.offsetHeight}
  }
  function moveTo(next:Point) {
    positionRef.current=next
    setPosition(next)
  }
  function scheduleMove(next:Point) {
    positionRef.current=next
    pendingPosition.current=next
    if (frame.current) return
    frame.current=requestAnimationFrame(()=>{
      frame.current=0
      if (pendingPosition.current) setPosition(pendingPosition.current)
    })
  }
  function cancelScheduledMove() {
    if (frame.current) {
      cancelAnimationFrame(frame.current)
      frame.current=0
    }
    pendingPosition.current=null
  }
  function flushScheduledMove() {
    if (frame.current) {
      cancelAnimationFrame(frame.current)
      frame.current=0
    }
    if (pendingPosition.current) {
      setPosition(pendingPosition.current)
      pendingPosition.current=null
    }
  }
  function clampPosition(point:Point):Point {
    const {width,height}=buttonSize.current
    return {
      x:Math.max(12,Math.min(point.x,window.innerWidth-width-12)),
      y:Math.max(12,Math.min(point.y,window.innerHeight-height-12)),
    }
  }
  function savePosition() {
    try { localStorage.setItem(positionKey,JSON.stringify(positionRef.current)) } catch { /* Position persistence is optional. */ }
  }
  useEffect(()=>{
    measureButton()
    if (button.current) moveTo(clampPosition(positionRef.current))
    const resize=()=>{measureButton();if (button.current) moveTo(clampPosition(positionRef.current))}
    window.addEventListener('resize',resize)
    return ()=>{
      window.removeEventListener('resize',resize)
      cancelScheduledMove()
    }
  },[])

  function startDrag(event:React.PointerEvent<HTMLDivElement>) {
    if (event.button!==0 && event.pointerType==='mouse') return
    activePointerId.current=event.pointerId
    setDragging(true)
    dragged.current=false
    dragOrigin.current={pointerX:event.clientX,pointerY:event.clientY,buttonX:positionRef.current.x,buttonY:positionRef.current.y}
    measureButton()
    button.current?.setPointerCapture(event.pointerId)
  }
  function drag(event:React.PointerEvent<HTMLDivElement>) {
    if (activePointerId.current!==event.pointerId) return
    const dx=event.clientX-dragOrigin.current.pointerX
    const dy=event.clientY-dragOrigin.current.pointerY
    if (Math.hypot(dx,dy)>4) dragged.current=true
    scheduleMove(clampPosition({x:dragOrigin.current.buttonX+dx,y:dragOrigin.current.buttonY+dy}))
  }
  function endDrag(event:React.PointerEvent<HTMLDivElement>) {
    if (activePointerId.current!==event.pointerId) return
    activePointerId.current=undefined
    setDragging(false)
    flushScheduledMove()
    if (button.current?.hasPointerCapture(event.pointerId)) button.current.releasePointerCapture(event.pointerId)
    savePosition()
    if (!dragged.current) setOpen(true)
  }
  function cancelDrag(event:React.PointerEvent<HTMLDivElement>) {
    if (activePointerId.current!==event.pointerId) return
    activePointerId.current=undefined
    setDragging(false)
    cancelScheduledMove()
    moveTo(clampPosition(positionRef.current))
    savePosition()
  }

  return <>
    {!open && <div ref={button} className={'chat-fab'+(dragging?' is-dragging':'')}
      style={{left:position.x+'px',top:position.y+'px'}}
      role="button" tabIndex={0} aria-label="打开全局对话，可拖动" aria-haspopup="dialog"
      onPointerDown={startDrag} onPointerMove={drag} onPointerUp={endDrag}
      onPointerCancel={cancelDrag} onLostPointerCapture={cancelDrag}
      onKeyDown={e=>{
        if (e.key==='Enter' || e.key===' ') {
          e.preventDefault()
          setOpen(true)
        }
      }}>
      <div className="chat-fab-logo">
        <img className="chat-fab-icon" src={cat} alt="" draggable={false} />
      </div>
      <div className="chat-fab-text">
        <span>全局对话</span>
      </div>
    </div>}
    <Drawer title="全局对话" placement="right" size="min(960px, 100vw)" open={open}
      onClose={()=>setOpen(false)} className="global-chat" styles={{body:{padding:12}}}>
      <SessionPanel targetKind="global" languageId={target} resumeId="global" sidebar />
    </Drawer>
  </>
}
