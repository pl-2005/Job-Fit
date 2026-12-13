// Optional real MinIO integration. Never use an existing bucket or user credentials.
import { spawn, execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

export async function testStorage(t) {
  const dir = mkdtempSync(join(tmpdir(),'jobfit-minio-'))
  const port = 20000 + Math.floor(Math.random()*20000)
  const address = '127.0.0.1:' + port
  const user = randomUUID(), password = randomUUID()
  const child = spawn('minio',['server',dir,'--address',address],{ windowsHide:true, stdio:'ignore',
    env:{ ...process.env, MINIO_ROOT_USER:user,MINIO_ROOT_PASSWORD:password,MINIO_BROWSER:'off' } })
  t.after(async () => {
    if (child.exitCode===null) {
      const stopped = once(child,'exit')
      child.kill()
      await stopped
    }
  })
  for (let i=0;i<60;i++) {
    if (child.exitCode!==null) throw Error('Test MinIO exited')
    if ((await fetch('http://'+address+'/minio/health/ready').catch(()=>null))?.ok) {
      execFileSync('mc',['--config-dir',dir+'-client','mb','temporary/jobfit'],{
        env:{...process.env,MC_HOST_temporary:'http://'+user+':'+password+'@'+address}, windowsHide:true })
      return { MINIO_ENDPOINT:'http://'+address,MINIO_ACCESS_KEY:user,MINIO_SECRET_KEY:password,MINIO_BUCKET:'jobfit' }
    }
    await delay(250)
  }
  throw Error('MinIO unavailable')
}
