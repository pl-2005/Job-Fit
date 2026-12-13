import { createServer } from 'node:http'
import { inflateSync } from 'node:zlib'

// Read the capability challenge from PNG pixels rather than accepting a static OCR response.
function digits(encoded) {
  const png = Buffer.from(encoded, 'base64')
  const pixels = inflateSync(png.subarray(41,41+png.readUInt32BE(33)))
  const glyphs = ['75557','26227','71747','71717','55711','74717','74757','71111','75757','75717']
  return Array.from({length:4},(_,n) => {
    let glyph = ''
    for (let y=1;y<=5;y++) {
      let bits = 0
      for (let x=1;x<=3;x++) {
        bits = 2*bits + Number(pixels[273*16*y+1+16*(x+4*n)]===0)
      }
      glyph += bits
    }
    return glyphs.indexOf(glyph)
  }).join('')
}

export function fixtureProvider() {
  let flaky = 0
  return createServer(async (req,res) => {
    const anthropic = req.headers['x-api-key'] === 'fixture' && req.headers['anthropic-version']==='2023-06-01'
    const openai = req.headers.authorization === 'Bearer fixture'
    if (!openai && !anthropic) { res.writeHead(401).end(); return }
    res.setHeader('Content-Type','application/json')
    // Fail the first request so capability probes must retry.
    if (req.url.startsWith('/flaky/')) {
      flaky += 1
      if (flaky === 1) { res.writeHead(503).end('{"error":"fixture"}'); return }
      req.url = req.url.slice('/flaky'.length)
    }
    if (req.url === '/empty/models') return res.end('{"data":[]}')
    if (req.url === '/aliases/models') return res.end('{"models":["custom","custom",{"id":"small","max_input_tokens":-1}]}')
    if (req.url.startsWith('/cycle/models')) return res.end('{"data":[{"id":"a"}],"has_more":true,"last_id":"a"}')
    if (req.url === '/bad/models') return res.end('{"error":"fixture"}')
    if (req.url === '/models') return res.end(JSON.stringify({
      data:[{id:'test',display_name:'Test',max_input_tokens:8192,private:'fixture'},
        {id:'test'}, null, {id:''}, {id:'vision',name:'Vision'}, {id:'fixture'}],
      has_more:anthropic, last_id:'vision'
    }))
    if (req.url === '/models?after_id=vision' && anthropic)
      return res.end('{"data":[{"id":"next"}],"has_more":false}')
    if ((req.url === '/messages') !== anthropic) { res.writeHead(400).end(); return }
    let body = ''
    for await (const chunk of req) body += chunk
    const data = JSON.parse(body)
    const prompt = data.instructions ?? data.system ?? data.messages[0].content
    const content = data.input ?? data.messages.at(-1).content
    let text = '{"ok":true}'
    if (prompt.includes('JOBFIT_OK')) text = 'JOBFIT_OK'
    else if (Array.isArray(content)) {
      const image = content[0].content?.[0] ?? content[0]
      const bytes = image.source?.data ?? (image.image_url?.url ?? image.image_url).split(',')[1]
      text = prompt.includes('四位数字') ? digits(bytes) : '技能：Java'
    } else if (prompt.includes('candidates')) {
      const [{ref}] = JSON.parse(content)
      text = JSON.stringify({candidates:[{kind:'skill',data:{label:'Java'},refs:[ref]}]})
    }
    const fn = {name:'jobfit_check',arguments:text}
    if (req.url === '/responses') res.end(JSON.stringify({output:data.tools
      ? [{type:'function_call',...fn}] : [{content:[{type:'output_text',text}]}]}))
    else if (req.url === '/messages') res.end(JSON.stringify({content:data.tools
      ? [{type:'tool_use',name:fn.name,input:JSON.parse(text)}] : [{type:'text',text}]}))
    else if (req.url === '/chat/completions') res.end(JSON.stringify({choices:[{message:data.tools
      ? {tool_calls:[{function:fn}]} : {content:text}}]}))
    else res.writeHead(404).end()
  })
}
