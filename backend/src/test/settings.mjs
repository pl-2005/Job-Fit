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
    const result = await call('/settings/providers/check',{providerId,...details})
    assert.equal(result.ok,true)
    assert.deepEqual(result.models,[
      {id:'test',label:'Test',maxInputTokens:8192},{id:'vision',label:'Vision',maxInputTokens:null},
      ...(protocol==='anthropic_messages' ? [{id:'next',label:'next',maxInputTokens:null}] : []),
    ])
    const model = {providerId, label:result.models[0].label, upstreamModelId:result.models[0].id}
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
  const check = details => call('/settings/providers/check',{providerId:providers[0].id,...details})
  assert.equal((await check({})).models.length,2)
  assert.deepEqual(await check({endpoint:endpoint+'/empty',apiKey:'fixture'}),{ok:true,models:[],error:null})
  // The provider answers 503 once; the probe retries instead of reporting a failure.
  const retried = await call(path+'/check',{
    model:{providerId:providers[0].id,label:'Test',upstreamModelId:'test'},
    provider:{...providers[0],endpoint:endpoint+'/flaky'},capabilities:['text']})
  assert.deepEqual(retried.checks.map(c=>c.state),['passed'])
  const aliases = await check({endpoint:endpoint+'/aliases',apiKey:'fixture'})
  assert.deepEqual(aliases.models, ['custom','small'].map(id=>({id,label:id,maxInputTokens:null})))
  for (const details of [{apiKey:'wrong'}, {endpoint:endpoint+'/bad',apiKey:'fixture'},
    {endpoint:endpoint+'/cycle',apiKey:'fixture'}]) {
    const failure = await check(details)
    assert.equal(failure.ok,false)
    assert.deepEqual(failure.models,[])
    assert.ok(!JSON.stringify(failure).includes('fixture'))
  }
  await call('/settings/providers/check',{providerId:providers[0].id,endpoint:endpoint+'/another'},422)
  await call(path,{...cleaned,bindings:[{purpose:'interview_media',modelId:models[0].id}]},422,'PUT')
  assert.equal((await call(path)).activeRevision,1)
  // Re-checking one capability keeps the other active results without retesting them.
  const increment = await call(path+'/check',{
    model:{providerId:providers[0].id,label:'Test',upstreamModelId:'test'},
    provider:providers[0],capabilities:['text']})
  const merged = await call(path,{...cleaned, models:cleaned.models.map(m => m.id === models[0].id
    ? {...m, validationIds:[increment.validationId]} : m)},200,'PUT')
  assert.equal(merged.models.find(m=>m.id===models[0].id).capabilities.length,4)
  cleaned.expectedActiveRevision = merged.activeRevision
  return async (text=0,vision=1) => {
    const bindings = [
      {purpose:'default_text', modelId:models[text].id},
      {purpose:'default_multimodal', modelId:models[vision].id},
    ]
    const revised = await call(path,{...cleaned,bindings},200,'PUT')
    assert.equal(revised.activeRevision,++cleaned.expectedActiveRevision)
  }
}
