import { randomUUID } from 'node:crypto'
import { fixtureProvider } from './provider.mjs'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'

export async function testAgent(t, settings, backendPort) {
  const { DB_HOST='127.0.0.1', DB_PORT='5432', AGENT_DB='jobfit_agent', AGENT_USER='jobfit_agent', AGENT_PASSWORD } = settings
  if (!/^\w+$/.test(AGENT_DB) || !/^\w+$/.test(AGENT_USER)) throw Error('Use a local Agent database')
  const schema = 'jobfit_agent_test_' + randomUUID().replaceAll('-','')
  const sql = statement => execFileSync('psql',['-Xw','-h',DB_HOST,'-p',DB_PORT,'-d',AGENT_DB,'-U',AGENT_USER,
    '-v','ON_ERROR_STOP=1','-c',statement],{env:{...process.env,PGPASSWORD:AGENT_PASSWORD}})
  sql('create schema '+schema)
  const provider = fixtureProvider().listen(0,'127.0.0.1')
  await once(provider,'listening')
  const endpoint = 'http://127.0.0.1:'+provider.address().port
  t.providerEndpoint = endpoint
  const port = 40000 + Math.floor(Math.random()*8000)
  const agentUrl = 'http://127.0.0.1:'+port
  const agent = spawn(process.platform==='win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python',
    ['-c', [
      'import uvicorn, tempfile, pathlib, sys',
      'from model_settings import vault',
      'vault.KEY_FILE=pathlib.Path(tempfile.gettempdir()) / (sys.argv[2]+".key")',
      'uvicorn.run("main:app",host="127.0.0.1",port=int(sys.argv[1]))',
    ].join(';'),String(port),schema],{
      cwd:new URL('../../../agent/',import.meta.url),windowsHide:true,stdio:'inherit',
      env:{...process.env,DB_HOST,DB_PORT,AGENT_USER,AGENT_DB,AGENT_PASSWORD,
        BUSINESS_URL:'http://127.0.0.1:'+backendPort,PGOPTIONS:'-c search_path='+schema} })
  t.after(async () => {
    if (agent.exitCode===null) {
      const exit = once(agent,'exit')
      agent.kill()
      await exit
    }
    provider.close()
    sql('drop schema '+schema+' cascade')
  })
  for (let n=0;n<80;n++) {
    if (agent.exitCode!==null) throw Error('Agent exited')
    if ((await fetch(agentUrl+'/health').catch(()=>null))?.ok) return { AGENT_URL: agentUrl }
    await delay(250)
  }
  throw Error('Test agent failed')
}
