const test = require('node:test');
const assert = require('node:assert/strict');
const { prepareJob, sceneCapabilities, extensionSource } = require('./videoPayload');

const model = {
  id: 'alibaba/happywan',
  input_modalities: [{ type: 'image' }, { type: 'video' }],
  supported_frame_images: ['first_frame', 'last_frame'],
  supported_tasks: ['generate', 'extend'],
  generate_audio: true
};
const assets = {
  a: { name: 'dog.png', data_url: 'data:image/png;base64,YQ==' },
  b: { name: 'room.png', data_url: 'data:image/png;base64,Yg==' }
};
const source = { model: model.id, status: 'completed', openrouter_job_id: 'remote',
  result: { unsigned_urls: ['https://example.org/output.mp4'] } };
const store = { getAsset: id => assets[id], getJob: id => id === 'local' ? source : null };
const base = { model: model.id, prompt: 'A puppy plays.', mode: 'text', duration: '15' };
const refs = { ...base, mode: 'references', references: [
  { id: 'b', role: 'Scene' }, { id: 'a', role: 'Character' }
] };
const extension = { ...base, mode: 'extend', sourceJobId: 'local', aspectRatio: '9:16' };
const prepare = body => prepareJob(body, model, store);

test('image and frame support alone do not imply reference support', () => {
  assert.equal(sceneCapabilities(model).referenceLimit, 50);
  assert.equal(sceneCapabilities({ ...model, id: 'runway/gen-4.5' }).referenceLimit, 0);
  assert.equal(sceneCapabilities({ ...model, input_modalities: [{type:'text'}] }).referenceLimit, 0);
  assert.throws(() => prepareJob({...refs, model:'other'}, {...model,id:'other'}, store), {status:400});
});

test('roles follow upload order, remain local metadata and are added to the prompt once on retry', () => {
  const { request, payload } = prepare(refs);
  assert.deepEqual(request.input_references, ['b', 'a'].map(id => ({
    type: 'image_url', image_url: { url: assets[id].data_url }
  })));
  assert.match(request.prompt, /Image 1.*Scene.*Image 2.*Character/s);
  assert.equal(request.frame_images, undefined);
  assert.equal(request.references, undefined);
  assert.equal(payload.prompt, base.prompt);
  assert.equal(payload.references[0].name, 'room.png');
  assert.ok(!JSON.stringify(payload).includes('base64'));
  assert.deepEqual(prepare({...payload,mode:'references'}).request, request);
});

test('reject missing, excessive, malformed or mixed guides before submission', () => {
  for (const body of [
    {...refs,references:[]}, {...refs,references:[{id:'missing',role:'Scene'}]},
    {...refs,references:[{id:'a',role:'invalid'}]}, {...refs,references:Array(51).fill(refs.references[0])},
    {...refs,frameImages:[{assetId:'a',frameType:'first_frame'}]},
    {...refs,frame_images:[{}]}, {...refs,mode:'image'}, {...refs,mode:'text'},
    {...extension,references:refs.references}, {...base,input_references:[{}]}
  ]) assert.throws(() => prepare(body), { status:400 });
});

test('fixed frames remain separate and can be reused from local IDs', () => {
  const frames = [{assetId:'a',frameType:'first_frame'}, {assetId:'b',frameType:'last_frame'}];
  const {request,payload} = prepare({...base,mode:'start_end',frameImages:frames});
  assert.equal(request.input_references,undefined);
  assert.equal(request.frame_images[1].image_url.url,assets.b.data_url);
  assert.equal(payload.frameImages[0].name, 'dog.png');
  assert.deepEqual(prepare({...payload,mode:'start_end'}).request,request);
  assert.deepEqual(prepare({...base,mode:'start_end',frame_images:request.frame_images}).request,request);
  assert.deepEqual(prepare(base).request,{model:model.id,prompt:base.prompt,duration:15});
});

test('extend with a completed same-model source, using only its provider URL', () => {
  const {request,payload} = prepare(extension);
  assert.deepEqual(request,{ model:model.id,prompt:base.prompt,duration:15,task:'extend',
    input_references:[{type:'video_url',video_url:{url:source.result.unsigned_urls[0]}}] });
  assert.equal(payload.sourceJobId,'local');
  assert.deepEqual(prepare({...payload,mode:'extend'}).request,request);
  assert.throws(()=>prepare({...extension,sourceJobId:'unknown'}),{status:400});
  assert.throws(()=>prepareJob(extension,{...model,supported_tasks:null},store),{status:400});
  for (const bad of [{status:'failed'},{model:'other'},{result:{...source.result,expires_at:1}}]) {
    assert.equal(extensionSource({...source,...bad},model.id),null);
  }
});

test('Gemini Omni uses the stored remote job ID and never a client-supplied one', () => {
  const id='google/gemini-omni-1.2-flash';
  const {request}=prepareJob({...extension,model:id,previous_job_id:'wrong'}, {...model,id},
    {...store,getJob:()=>({...source, model:id})});
  assert.equal(request.previous_job_id,'remote');
  assert.equal(request.input_references,undefined);
});

test('HappyWan allows exactly 25,000 characters and rejects excess before submission', () => {
  assert.deepEqual(sceneCapabilities(model).promptLimit, { max: 25000 });
  const prompt = '🎬'.repeat(24999) + '!';
  assert.equal(prepare({ ...base, prompt }).request.prompt, prompt);
  assert.throws(() => prepare({ ...base, prompt: prompt + 'x' }), { status: 400, message: /25,000/ });
  assert.throws(() => prepareJob({ ...base, prompt: prompt + 'x' }, undefined, store), { status: 400 });
});

test('provider units and unknown limits are respected', () => {
  const submit = (model, prompt) => prepareJob({ ...base, model, prompt }, { id: model }, store);
  assert.throws(() => submit('runway/gen-4.5', '🎬'.repeat(501)), { status: 400 });
  submit('alibaba/happyhorse-1.0', '山'.repeat(2500));
  assert.throws(() => submit('alibaba/happyhorse-1.0', '山'.repeat(2501)), { status: 400 });
  assert.throws(() => submit('alibaba/wan-3.0', 'a'.repeat(20001)), { status: 400 });
  submit('other', 'a'.repeat(35000));
});

test('supported jobs save the exact submitted seed and restore it on replay', () => {
  const seeded = { ...model, seed: true };
  for (const value of [undefined, '', '0', '123456', 2147483647]) {
    const { payload, request } = prepareJob({ ...base, seed: value }, seeded, store);
    assert.ok(Number.isInteger(payload.seed) && payload.seed >= 0 && payload.seed <= 2147483647);
    if (value != null && value !== '') assert.equal(payload.seed, Number(value));
    assert.equal(request.seed, payload.seed);
    assert.equal(prepareJob({ ...payload, mode: 'text' }, seeded, store).request.seed, request.seed);
  }
  for (const seed of ['-1', '12.5', 'abc', '2147483648']) {
    assert.throws(() => prepareJob({ ...base, seed }, seeded, store), { status: 400 });
  }
});

test('only extra unlocked batch takes rotate seeds and unsupported models omit seeds', () => {
  const { batchTake } = require('./videoPayload');
  const item = prepareJob({ ...base, seed: '0' }, { ...model, seed: true }, store);
  assert.equal(batchTake(item, 0, false).request.seed, 0);
  assert.equal(batchTake(item, 1, true).request.seed, 0);
  const next = batchTake(item, 1, false);
  assert.notEqual(next.request.seed, 0);
  assert.equal(next.payload.seed, next.request.seed);
  assert.equal(item.payload.seed, 0);
  const unsupported = batchTake(prepare({ ...base, seed: '12' }), 1, false);
  assert.ok(!('seed' in unsupported.request) && !('seed' in unsupported.payload));
});

const voiceModel = { ...model, input_modalities: ['image', 'audio'] };
const voice = { url: 'https://example.org/clip.wav?signature=ab%2Fcd&dl=0', purpose: 'Character voice', character: 'Ada', imageId: 'a', seconds: 5 };
const voiceJob = { ...refs, audioReferences: [voice, { ...voice, purpose: 'Ambience', imageId: undefined, character: '' }] };

test('number audio separately, preserve URLs, and regenerate guidance once on reuse', () => {
  const { request, payload } = prepareJob(voiceJob, voiceModel, store);
  assert.deepEqual(request.input_references.slice(2), [voice, voice].map(({ url }) => ({ type: 'audio_url', audio_url: { url } })));
  assert.match(request.prompt, /@Audio1.*Ada @Image2/);
  assert.match(request.prompt, /@Audio2.*ambience/);
  assert.equal(request.generate_audio, true);
  assert.equal(request.audioReferences, undefined);
  assert.equal(payload.prompt, refs.prompt);
  assert.equal(payload.audioReferences[0].url, voice.url);
  assert.deepEqual(prepareJob({ ...payload, mode: 'references' }, voiceModel, store).request, request);
  const swapped = prepareJob({ ...voiceJob, references: [...refs.references].reverse() }, voiceModel, store);
  assert.match(swapped.request.prompt, /Ada @Image1/);
});

test('validate audio links, associations, model limits and final prompt before billing', () => {
  const submit = (patch, m = voiceModel) => prepareJob({ ...voiceJob, ...patch, model: m.id }, m, store);
  for (const patch of [
    { url: 'file:///me.wav' }, { url: 'https://127.0.0.1/test' }, { url: 'http://example.org/a.wav' },
    { url: 'https://user:pass@example.org/a.wav' }, { imageId: 'gone' }, { seconds: 1 },
    { seconds: undefined }, { purpose: 'invalid' }
  ]) assert.throws(() => submit({ audioReferences: [{ ...voice, ...patch }] }), { status: 400 });
  assert.throws(() => submit({ audioReferences: Array(11).fill({ ...voice, seconds: 2 }) }), { status: 400 });
  assert.throws(() => submit({ audioReferences: Array(10).fill(voice) }), { status: 400 });
  assert.throws(() => submit({ prompt: 'x'.repeat(24999) }), { status: 400 });
  assert.throws(() => submit({}, model), { status: 400 });
  assert.throws(() => submit({ mode: 'text', references: [] }), { status: 400 });
  const onlyAudio = { references: [], audioReferences: [{ ...voice, imageId: undefined }] };
  assert.equal(submit(onlyAudio).request.input_references.length, 1);
  assert.match(submit(onlyAudio, { ...voiceModel, id: 'bytedance/seedance-2.6' }).request.prompt, /@Audio 1/);
  assert.throws(() => submit(onlyAudio, { ...voiceModel, id: 'bytedance/seedance-2.0' }), { status: 400 });
});
