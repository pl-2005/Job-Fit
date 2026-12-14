import { Button, Flex, Input } from 'antd'
import type { Draft } from './agent/model'

type Part = Draft['body']['sections'][number]

export function SectionFields({rows,change}:{rows:Part[];change:(rows:Part[])=>void}) {
  function update(i:number,part:Partial<Part>) {
    change(rows.map((s,index)=>index===i ? {...s,...part} : s))
  }
  function move(i:number,to:number) {
    const list = rows.slice()
    list.splice(to,0,...list.splice(i,1))
    change(list)
  }
  return <>
    {rows.map((s,i)=><Flex vertical gap="small" key={s.id}>
      <Flex gap="small">
        <Input aria-label={'第 '+(i+1)+' 段标题'} value={s.title ?? ''} placeholder="标题（可选）" maxLength={160}
          onChange={e=>update(i,{title:e.target.value || null})} />
        <Button disabled={!i} onClick={()=>move(i,i-1)}>上移</Button>
        <Button disabled={i===rows.length-1} onClick={()=>move(i,i+1)}>下移</Button>
        <Button danger disabled={rows.length===1} onClick={()=>change(rows.filter(p=>p!==s))}>删除</Button>
      </Flex>
      <Input.TextArea aria-label={'第 '+(i+1)+' 段正文'} value={s.text} maxLength={30000}
        autoSize={{minRows:3,maxRows:12}} onChange={e=>update(i,{text:e.target.value})} />
    </Flex>)}
    <Button disabled={rows.length>=100} type="dashed" onClick={()=>change([...rows,{
      id:crypto.randomUUID(),title:null,text:'',
    }])}>添加段落</Button>
  </>
}
