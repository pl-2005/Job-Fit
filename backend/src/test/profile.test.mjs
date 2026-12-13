import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { testServer } from './server.mjs'

// Run against a disposable schema only. Refuse to write to an existing profile.
test('profile API, revision history, replay, isolation and archive', async t => {
  const base = await testServer(t)
  const session = await fetch(base + '/session')
  const cookie = session.headers.get('set-cookie').split(';')[0]
  const { csrfToken } = await session.json()
  assert.equal((await fetch(base + '/profile')).status, 401)

  async function request(path, status = 200, method = 'GET', body, key = randomUUID(), extra = {}) {
    const response = await fetch(base + '/profile' + path, {
      method, body: JSON.stringify(body),
      headers: { cookie, 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken,
        'Idempotency-Key': key, ...extra },
    })
    const result = response.status === 204 ? null : await response.json()
    assert.equal(response.status, status, JSON.stringify(result))
    return result
  }
  assert.deepEqual((await request('/items')).items, [])
  const skill = { kind: 'skill', schemaVersion: 1, data: { label: 'SQL' } }
  const create = (body, status = 201, key, extra) => request('/items', status, 'POST', body, key, extra)
  await create(skill, 403, undefined, { 'X-CSRF-Token': '' })
  await create(skill, 401, undefined, { Origin: 'https://example.org' })
  await create({ ...skill, kind: 'project', data: { title: 'Test', startMonth: '2026-01', endMonth: '2025-12' } }, 400)
  await create({ ...skill, data: { label: ' ' } }, 400)
  await create({ ...skill, extra: true }, 400)
  const key = randomUUID()
  const [item, replay] = await Promise.all([create(skill, 201, key), create(skill, 201, key)])
  assert.deepEqual(item, replay)
  await create({ ...skill, data: { label: 'Java' } }, 409, key)
  const path = '/items/' + item.id
  const edit = { expectedRevisionId: item.revisionId, schemaVersion: 1, data: { label: 'PostgreSQL' } }
  const next = await request(path, 200, 'PUT', edit)
  assert.equal(next.revisionNo, 2)
  assert.deepEqual(await create(skill, 201, key), item)
  assert.equal((await request(path, 409, 'PUT', edit)).details.revisionId, next.revisionId)
  await request(path + '/archive', 409, 'POST', { expectedRevisionId: item.revisionId })
  const id = randomUUID()
  const identity = { kind: 'identity', schemaVersion: 1,
    data: { nameZh: '测试', contacts: [{ id, label: '邮箱', value: 'test@example.org' }] } }
  const person = await create(identity)
  await create(identity, 409)
  const profile = await request('')
  assert.deepEqual(profile.displayDefaults.contactIds, [id])
  const patch = { expectedVersion: profile.version, displayDefaults: { ...profile.displayDefaults, contactIds: [] } }
  const updated = await request('', 200, 'PATCH', patch)
  assert.deepEqual(updated, await request(''))
  await request('', 409, 'PATCH', patch)
  const page = await request('/items?limit=1')
  assert.ok(page.nextCursor)
  assert.notEqual((await request('/items?cursor=' + page.nextCursor)).items[0].id, page.items[0].id)
  await request('/items?kind=skill&cursor=' + page.nextCursor, 400)
  assert.deepEqual((await request('/items?kind=skill')).items, [next])
  for (const row of [person, next]) {
    const archiveKey = randomUUID()
    for (let n = 0; n < 2; n++)
      await request('/items/' + row.id + '/archive', 204, 'POST', { expectedRevisionId: row.revisionId }, archiveKey)
  }
  await create(skill, 404, key)
  assert.deepEqual((await request('/items')).items, [])
})
