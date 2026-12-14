import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { contentUrl } from '../../shared/api'
import type { Preview } from './model'

// Keep the application's frame restrictions. Only a checked, local PDF blob is embedded.
export function usePreviewFile(file:Preview['file']|undefined) {
  const [url,setUrl]=useState<{id:string;href:string}>()
  const query=useQuery({
    queryKey:['preview-file',file?.id],enabled:!!file,staleTime:Infinity,gcTime:0,retry:false,
    queryFn:async({signal})=>{
      const response=await fetch(contentUrl(file!.id),{signal})
      if (!response.ok || response.headers.get('Content-Type')?.split(';')[0]!=='application/pdf')
        throw new Error('无法读取预览文件，请检查文件存储。')
      const bytes=await response.arrayBuffer()
      const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
      const hash=Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('')
      if (hash!==file!.sha256) throw new Error('预览文件校验失败，请重新生成。')
      return new Blob([bytes],{type:'application/pdf'})
    },
  })
  useEffect(()=>{
    if (!file || !query.data) return
    const href=URL.createObjectURL(query.data)
    setUrl({id:file.id,href})
    return ()=>URL.revokeObjectURL(href)
  },[file,query.data])
  return {href:url && url.id===file?.id ? url.href : undefined,query}
}
