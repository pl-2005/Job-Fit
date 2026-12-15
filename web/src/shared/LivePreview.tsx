import { useLayoutEffect, useRef } from 'react'
import { Card, Flex, Typography } from 'antd'
import type { LiveItem } from './useTask'

export function LivePreview({items,label,newestFirst=false}:{items?:LiveItem[];label:string;newestFirst?:boolean}) {
  const body=useRef<HTMLDivElement>(null)
  const follow=useRef(true)
  useLayoutEffect(()=>{
    const el=body.current
    if (el && follow.current && !newestFirst) el.scrollTop=el.scrollHeight
  },[items,newestFirst])
  if (!items?.length) return null
  return <Card size="small" title={label+' · 生成中'}>
    <div ref={body} style={{maxHeight:'36dvh',overflow:'auto'}} onScroll={event=>{
      const el=event.currentTarget
      follow.current=el.scrollHeight-el.clientHeight-el.scrollTop<36
    }}>
      <Flex vertical gap="small" style={{overflowWrap:'anywhere'}}>
        {items.map((item,index)=><Flex vertical gap={2} key={index}>
          {item.title && <Typography.Text strong>{item.title}</Typography.Text>}
          {item.text && <Typography.Text style={{whiteSpace:'pre-wrap'}}>{item.text}</Typography.Text>}
        </Flex>)}
      </Flex>
    </div>
  </Card>
}
