import { spawn, execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { once } from 'node:events'
import { parseEnv } from 'node:util'
import { createServer } from 'node:net'
import { testStorage } from './storage.mjs'
import { testAgent } from './agent.mjs'
import { setTimeout as delay } from 'node:timers/promises'

const root = new URL('../../../', import.meta.url)

export async function testServer(t) {
  const storage = process.env.JOBFIT_TEST_MINIO === '1' ? await testStorage(t) : {}
  const settings = { ...parseEnv(readFileSync(new URL('.env', root), 'utf8')), ...process.env }
  const { DB_HOST = '127.0.0.1', DB_PORT = '5432', BUSINESS_DB = 'jobfit_business',
    BUSINESS_USER = 'jobfit_business', BUSINESS_PASSWORD } = settings
  if (!['localhost', '127.0.0.1'].includes(DB_HOST) || !/^\d+$/.test(DB_PORT) ||
      !/^\w+$/.test(BUSINESS_DB) || !/^\w+$/.test(BUSINESS_USER)) throw Error('Use local PostgreSQL for tests')
  const schema = 'jobfit_test_' + randomUUID().replaceAll('-', '')
  const sql = statement => execFileSync('psql', ['-Xw', '-h', DB_HOST, '-p', DB_PORT, '-U', BUSINESS_USER,
    '-d', BUSINESS_DB, '-v', 'ON_ERROR_STOP=1', '-c', statement],
    { env: { ...process.env, PGPASSWORD: BUSINESS_PASSWORD } })

  const probe = createServer().listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const port = probe.address().port
  await new Promise(resolve => probe.close(resolve))
  const agent = process.env.JOBFIT_TEST_AGENT === '1' ? await testAgent(t,settings,port) : {}

  sql('create schema ' + schema)
  t.after(async () => {
    if (child?.pid && child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, 'exit')
      child.kill()
      await stopped
    }
    sql('drop schema ' + schema + ' cascade')
  })
  const url = 'jdbc:postgresql://' + DB_HOST + ':' + DB_PORT + '/' + BUSINESS_DB + '?currentSchema=' + schema
  const child = spawn('java', ['-jar', 'backend/target/jobfit.jar', '--server.address=127.0.0.1',
    '--server.port=' + port, '--spring.datasource.url=' + url, '--spring.flyway.schemas=' + schema,
    '--spring.jpa.properties.hibernate.default_schema=' + schema], {
    cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, ...storage, ...agent, SPRING_DATASOURCE_USERNAME: BUSINESS_USER, SPRING_DATASOURCE_PASSWORD: BUSINESS_PASSWORD },
  })
  let logs = ''
  child.stdout.on('data', chunk => {
    logs += chunk
    if (process.env.JOBFIT_TEST_DEBUG) process.stderr.write(chunk)
  })
  const base = 'http://127.0.0.1:' + port
  for (let i = 0; i < 120 && child.exitCode === null; i++) {
    const ready = await fetch(base + '/actuator/health').catch(() => null)
    if (ready?.ok) return base + '/api/v1'
    await delay(500)
  }
  throw Error('Test server failed to start. ' + logs.split('\n').filter(s => s.includes('Caused by:')).slice(-2).join('\n'))
}
