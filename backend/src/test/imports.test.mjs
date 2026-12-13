import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { testServer } from './server.mjs'
import { configure } from './settings.mjs'
import { readFileSync } from 'node:fs'

test('review is isolated, versioned, atomic and traceable', async t => {
  const base = await testServer(t)
  const session = await fetch(base + '/session')
  const cookie = session.headers.get('set-cookie').split(';')[0]
  const { csrfToken } = await session.json()
  async function call(path, body, status = 200, method = body ? 'POST' : 'GET') {
    const headers = { cookie, 'X-CSRF-Token': csrfToken, 'Idempotency-Key': randomUUID() }
    if (body && !(body instanceof FormData)) {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(body)
    }
    const response = await fetch(base + path, { method, headers, body })
    const text = await response.text()
    assert.equal(response.status,status,path+' '+text.slice(0,300))
    return text && JSON.parse(text)
  }
  const initial = await call('/imports',{ pastedText: '技能：Java、SQL\n项目：订单系统' },201)
  const path = '/imports/' + initial.id
  const units = initial.sources[0].units
  const review = await call(path+'/local',{ expectedVersion:1, unitIds:units.map(u=>u.id) })
  const {items} = await call(path+'/candidates')
  assert.equal(items.length,3)
  assert.equal((await call('/profile/items')).items.length,0)
  const skill = items.find(i=>i.extracted.label==='SQL')
  const edited = await call(path+'/candidates/'+skill.id,{ expectedVersion:1, corrected:{label:'PostgreSQL'} },200,'PATCH')
  assert.equal(edited.extracted.label,'SQL')
  assert.equal((await call('/import-text-revisions/'+skill.sources[0].textRevisionId)).text,units[0].text)
  const choices = items.map(c=>({candidateId:c.id,expectedVersion:1,decision:'add'}))
  const apply = { expectedVersion:review.version, choices }
  await call(path+'/apply',apply,409)
  assert.equal((await call('/profile/items')).items.length,0)
  choices.find(c=>c.candidateId===skill.id).expectedVersion=2
  assert.equal((await call(path+'/apply',apply)).state,'done')
  assert.equal((await call('/profile/items')).items.length,3)
  const other = await call('/imports',{pastedText:'技能：Java'},201)
  const root = '/imports/'+other.id
  const unit = other.sources[0].units[0]
  await call(root+'/local',{expectedVersion:1,unitIds:[unit.id]})
  const conflict = (await call(root+'/candidates')).items[0]
  assert.equal(conflict.oldValue.label,'Java')
  await call(root+'/apply',{expectedVersion:2,choices:[{candidateId:conflict.id,expectedVersion:1,
    expectedConflictRevisionId:conflict.conflictRevisionId,decision:'supplement',
    fieldPaths:['detail'],corrected:{label:'Java',detail:'Spring'}}]})
  assert.ok((await call('/profile/items')).items.some(i=>i.data.detail==='Spring' && i.revisionNo===2))
  const draft = await call('/imports',{pastedText:'技能：C'},201)
  const draftPath = '/imports/'+draft.id
  const u = draft.sources[0].units[0]
  await call(draftPath+'/local',{expectedVersion:1,unitIds:[u.id]})
  await call(draftPath+'/units/'+u.id,{expectedVersion:1,action:'correct',text:'技能：C++'},200,'PATCH')
  assert.equal((await call(draftPath+'/candidates')).items[0].disposition,'invalidated')
  await call(draftPath+'/discard',{expectedVersion:3},204)

  let switchRoute
  async function online(batch,purpose,protocol) {
    const request = {purpose,batchId:batch.id,unitIds:[batch.sources[0].units[0].id]}
    const task = await call('/tasks',request,202)
    const url = '/confirmations/'+task.pendingConfirmationIds[0]
    const preview = await call(url)
    assert.equal(preview.materials[0].id,request.unitIds[0])
    assert.equal(preview.route.protocol,protocol)
    // Anonymous internal requests reach the task checks. A preview alone authorizes no material.
    const callback = new URL('/internal/v1/business/executions/' + task.id + '/',base)
    const query = '?confirmationId=' + preview.id
    const material = new URL('materials/' + request.unitIds[0] + query,callback)
    const permission = new URL('send-authorization' + query + '&inputHash=' + preview.inputHash,callback)
    assert.equal((await fetch(material)).status,404)
    assert.equal((await fetch(permission)).status,404)
    const decision = {expectedVersion:1,action:'confirm',inputHash:preview.inputHash}
    await call(url+'/decision',{...decision,inputHash:'0'.repeat(64)},409)
    await call(url+'/decision',decision,202)
    for (let i=0;i<50;i++) {
      await new Promise(resolve=>setTimeout(resolve,400))
      const state = await call('/tasks/'+task.id)
      if (state.state==='completed') {
        assert.equal((await fetch(material)).status,404)
        const replay = await fetch(base+'/tasks/'+task.id+'/events?after=1',{headers:{cookie},signal:AbortSignal.timeout(6000)})
        assert.match(await replay.text(),/"state":"completed"/)
        return
      }
      assert.ok(['queued','running'].includes(state.state),JSON.stringify(state))
    }
    assert.fail('agent timeout')
  }
  if (process.env.JOBFIT_TEST_AGENT === '1') {
    assert.equal((await fetch(base+'/settings/models')).status,401)
    switchRoute = await configure(call,t.providerEndpoint)
    const stale = await call('/imports',{pastedText:'技能：Java'},201)
    const before = await call('/tasks',{purpose:'import_extract',batchId:stale.id,
      unitIds:[stale.sources[0].units[0].id]},202)
    const url = '/confirmations/'+before.pendingConfirmationIds[0]
    const old = await call(url)
    assert.equal(old.route.protocol,'openai_chat_completions')
    const direct = await call('/imports',{pastedText:'技能：Java'},201)
    await online(direct,'import_extract','openai_chat_completions')
    await switchRoute()
    await call(url+'/decision',{expectedVersion:1,action:'confirm',inputHash:old.inputHash},409)
    const changed = await call('/imports',{pastedText:'技能：SQL'},201)
    const selected = changed.sources[0].units[0]
    const pending = await call('/tasks',{purpose:'import_extract',batchId:changed.id,unitIds:[selected.id]},202)
    const confirm = '/confirmations/'+pending.pendingConfirmationIds[0]
    const preview = await call(confirm)
    await call('/imports/'+changed.id+'/units/'+selected.id,
      {expectedVersion:1,action:'correct',text:'技能：SQL Server'},200,'PATCH')
    await call(confirm+'/decision',{expectedVersion:1,inputHash:preview.inputHash,action:'confirm'},409)
    const b = await call('/imports',{pastedText:'技能：Java'},201)
    await online(b,'import_extract','openai_responses')
    assert.equal((await call('/imports/'+b.id+'/candidates')).items[0].extracted.label,'Java')
    await switchRoute(1,1)
    await online(await call('/imports',{pastedText:'技能：Java'},201),'import_extract','anthropic_messages')
  }
  if (process.env.JOBFIT_TEST_MINIO !== '1') return
  async function upload(name, bytes, purpose) {
    const form = new FormData()
    form.append('file',new Blob([bytes]),name)
    form.append('purpose',purpose)
    return call('/files',form,201)
  }
  const md = await upload('note.md','技能：Spring','import')
  const batch = await call('/imports',{fileIds:[md.id]},201)
  assert.equal(batch.sources[0].units[0].text,'技能：Spring')
  if (process.env.JOBFIT_TEST_OFFICE === '1') {
    const fileIds = []
    for (const ext of ['docx','xls','xlsx','ppt','pptx','pdf']) {
      const bytes = readFileSync(new URL('../../target/fixtures/data.'+ext,import.meta.url))
      fileIds.push((await upload('test.'+ext,bytes,'import')).id)
    }
    fileIds.push((await upload('bad.docx','broken','import')).id)
    const data = await call('/imports',{fileIds,pastedText:'技能：Java'},201)
    assert.deepEqual(data.sources.map(s=>s.units[0].state),
      ['ready','ready','ready','ready','ready','needs_ocr','failed','ready'])
    assert.equal(data.sources[0].units[1].text,'SQL')
    assert.equal(data.sources[1].units[0].locator.sheet,'Skills')
    assert.equal(data.sources[3].units[0].locator.slide,1)
    const retry = await call('/tasks',{purpose:'import_parse',batchId:data.id,unitIds:[data.sources[6].units[0].id]},202)
    const events = await fetch(base+'/tasks/'+retry.id+'/events',{headers:{cookie},signal:AbortSignal.timeout(12000)})
    assert.match(await events.text(),/"state":"failed"/)
    assert.equal((await call('/imports/'+data.id)).sources[0].units[0].text,'Java')
    if (process.env.JOBFIT_TEST_AGENT === '1') {
      await online({...data,sources:[data.sources[5]]},'ocr','anthropic_messages')
      assert.equal((await call('/imports/'+data.id)).sources[5].units[0].text,'技能：Java')
      for (const [index,protocol] of [[0,'openai_responses'],[2,'openai_chat_completions']]) {
        await switchRoute(1,index)
        const bytes = readFileSync(new URL('../../target/fixtures/data.pdf',import.meta.url))
        const file = await upload('ocr.pdf',bytes,'import')
        const scan = await call('/imports',{fileIds:[file.id]},201)
        await online(scan,'ocr',protocol)
        assert.equal((await call('/imports/'+scan.id)).sources[0].units[0].text,'技能：Java')
      }
    }
  }
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
  const file = await upload('image.png',png,'photo')
  const photo = await call('/profile/photos',{fileId:file.id,label:'证件照'},201)
  await call('/profile/photos',{fileId:md.id,label:'用途不符'},400)
  const content = await fetch(base+'/files/'+file.id+'/content',{headers:{cookie}})
  assert.deepEqual(Buffer.from(await content.arrayBuffer()),png)
  const profile = await call('/profile')
  const updated = await call('/profile',{expectedVersion:profile.version,avatarPhotoId:photo.id},200,'PATCH')
  assert.equal(updated.avatarPhotoId,photo.id)
  const defaults = await call('/profile',{expectedVersion:updated.version,displayDefaults:updated.displayDefaults},200,'PATCH')
  assert.equal(defaults.avatarPhotoId,photo.id)
  const cleared = await call('/profile',{expectedVersion:defaults.version,avatarPhotoId:null},200,'PATCH')
  assert.equal(cleared.avatarPhotoId,null)
  await call('/profile',{expectedVersion:cleared.version,avatarPhotoId:photo.id},200,'PATCH')
  await call('/profile/photos/'+photo.id+'/archive',undefined,204,'POST')
  assert.equal((await call('/profile')).avatarPhotoId,null)
  assert.equal((await call('/profile/photos')).items.length,0)
})
