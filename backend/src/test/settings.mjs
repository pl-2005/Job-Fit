import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'

export async function configure(call, endpoint) {
  const path = '/settings/models'
  const blank = await call(path)
  assert.equal(blank.activeRevision,null)
  const providers = [], models = []
  for (const protocol of ['openai_responses','anthropic_messages','openai_chat_completions']) {
    const provider = {id:randomUUID(), name:protocol, protocol, endpoint, apiKey:'fixture'}
    const {id:providerId,...details} = provider
    assert.equal((await call('/settings/providers/check',{providerId,...details})).ok,true)
    const model = {providerId, label:'Test', upstreamModelId:'test'}
    const validation = await call(path+'/check',{model,provider,capabilities:['text','structured_output','ocr','tool_calling']})
    assert.deepEqual(validation.checks.map(c=>c.state),Array(4).fill('passed'))
    providers.push(provider)
    models.push({...model,id:randomUUID(),validationIds:[validation.validationId]})
  }
  const initial = {providers,models,expectedActiveRevision:null,bindings:[
    {purpose:'default_text',modelId:models[0].id},
    {purpose:'default_multimodal',modelId:models[1].id},
    {purpose:'import_extract',modelId:models[2].id},
  ]}
  const tampered = structuredClone(initial)
  tampered.models[0].upstreamModelId = 'different'
  await call(path,tampered,409,'PUT')
  const active = await call(path,initial,200,'PUT')
  assert.equal(active.activeRevision,1)
  assert.ok(!JSON.stringify(active).includes('fixture') && active.providers.every(p=>p.keyConfigured))
  await call(path,initial,409,'PUT')
  assert.deepEqual(await call(path),active)
  const cleaned = {
    expectedActiveRevision:1, bindings:initial.bindings,
    providers: providers.map(({apiKey,...p}) => p),
    models: models.map(({validationIds,...m}) => m),
  }
  await call('/settings/providers/check',{providerId:providers[0].id,endpoint:endpoint+'/another'},422)
  await call(path,{...cleaned,bindings:[{purpose:'interview_media',modelId:models[0].id}]},422,'PUT')
  assert.equal((await call(path)).activeRevision,1)
  return async (text=0,vision=1) => {
    const bindings = [
      {purpose:'default_text', modelId:models[text].id},
      {purpose:'default_multimodal', modelId:models[vision].id},
    ]
    const revised = await call(path,{...cleaned,bindings},200,'PUT')
    assert.equal(revised.activeRevision,++cleaned.expectedActiveRevision)
  }
}
