const { sanitizeBodyForModel } = require('./modelSettings');

const { audioLimits, audioError, referencePrompt } = require('../shared/audioReferences.mjs');
const { randomSeed, validSeed, MAX_SEED } = require('../shared/seed.mjs');
const { promptLimit } = require('./promptLimits');
const { promptLength } = require('../shared/promptLength.mjs');

// The catalog's image role describes fixed frames, not independent references.
// Only enable models with documented reference-to-video support. Limits are
// conservative where different provider endpoints support different counts.
const referenceLimits = new Map([
  ['alibaba/happywan', 50], ['alibaba/happywan-prime', 50],
  ['alibaba/happyhorse-1.0', 9], ['alibaba/happyhorse-1.1', 9],
  ['alibaba/wan-3.0', 9], ['alibaba/wan-3.0-prime', 9],
  ['bytedance/seedance-2.0', 9], ['bytedance/seedance-2.0-fast', 9],
  ['bytedance/seedance-2.0-mini', 9],
  ['bytedance/seedance-2.5', 50], ['bytedance/seedance-2.5-flash', 50],
  ['bytedance/seedance-2.6', 50], ['bytedance/seedance-2.6-flash', 50],
  ['google/veo-3.1', 3],
  ['google/gemini-omni-1.1-flash', 3], ['google/gemini-omni-1.2-flash', 3],
  ['meta/muse-video-2', 20],
  ['x-ai/grok-imagine-video', 7], ['x-ai/grok-imagine-video-1.5', 7]
]);
const roles = ['Character', 'Scene', 'Style', 'Object', 'Continuity', 'Other'];

function sceneCapabilities(model) {
  const accepts = type => model?.input_modalities?.some(input => (input.type || input) === type);
  return {
    promptLimit: promptLimit(model?.id),
    audioLimits: accepts('audio') && model.generate_audio ? audioLimits(model.id) : undefined,
    referenceLimit: accepts('image') && (!model.supported_tasks || model.supported_tasks.includes('generate'))
      ? referenceLimits.get(model.id) ?? 0 : 0,
    canExtend: !!(accepts('video') && model.supported_tasks?.includes('extend'))
  };
}

function extensionSource(job, modelId) {
  if (!job || job.model !== modelId || job.status !== 'completed') return null;
  if (modelId.startsWith('google/gemini-omni-') && job.openrouter_job_id) {
    return { previous_job_id: job.openrouter_job_id };
  }
  // Only Gemini Omni accepts video data URLs. Use the provider's existing
  // public link for other models, never a local file path or an API key.
  const result = job.result;
  if (result?.expires_at && Number(result.expires_at) * 1000 <= Date.now()) return null;
  const url = result?.unsigned_urls?.[0];
  if (typeof url !== 'string' || !url.startsWith('https://')) return null;
  return { input_references: [{ type: 'video_url', video_url: { url } }] };
}

function invalid(message) {
  throw Object.assign(new Error(message), { status: 400 });
}

function prepareJob(input, model, { getAsset, getJob }) {
  if (typeof input.prompt !== 'string' || !input.prompt.trim()) invalid('Prompt is required.');
  const limit = promptLimit(input.model);
  if (limit && promptLength(input.prompt, limit.unit) > limit.max) {
    invalid(`Prompt exceeds the ${limit.max.toLocaleString('en-US')} limit for ${input.model}.`);
  }
  const body = sanitizeBodyForModel(input, model);
  const { referenceLimit, canExtend, audioLimits: limits } = sceneCapabilities(model);
  const { mode, references = [], audioReferences = [], frameImages = [], frame_images = [] } = body;
  if (!Array.isArray(references) || !Array.isArray(frameImages) || !Array.isArray(frame_images)
      || body.input_references != null) invalid('Provide uploaded image IDs for references and frames.');
  if (!Array.isArray(audioReferences) || (mode !== 'references' && audioReferences.length)) invalid('Select References to send audio.');
  if (mode !== 'references' && references.length) invalid('Select References to send reference images.');
  if ((mode === 'references' || mode === 'extend') && (frameImages.length || frame_images.length)) {
    invalid('Fixed frames cannot be combined with this mode.');
  }
  function image(id) {
    const asset = typeof id === 'string' && getAsset(id);
    if (!asset) invalid(`Missing asset ${id}`);
    if (!/^data:image\/(png|jpeg|webp);base64,/i.test(asset.data_url)) invalid('Choose a PNG, JPEG or WebP image.');
    return asset;
  }

  let seed;
  if (model?.seed) {
    if (body.seed == null || body.seed === '') seed = randomSeed();
    else if (validSeed(body.seed)) seed = Number(body.seed);
    else invalid(`Seed must be a whole number between 0 and ${MAX_SEED}.`);
  }
  const payload = {
    model: body.model,
    prompt: body.prompt,
    duration: body.duration ? Number(body.duration) : undefined,
    resolution: body.resolution || undefined,
    aspect_ratio: body.aspectRatio || body.aspect_ratio || undefined,
    size: body.size || undefined,
    generate_audio: typeof body.generateAudio === 'boolean'
      ? body.generateAudio
      : typeof body.generate_audio === 'boolean'
        ? body.generate_audio
        : undefined,
    seed,
    provider: body.provider || undefined
  };

  Object.keys(payload).forEach((key) => {
    if (payload[key] === undefined || payload[key] === '') delete payload[key];
  });

  // Keep image bytes out of SQLite job history and polling responses.
  const request = { ...payload };
  if (mode === 'references') {
    if (!referenceLimit) invalid(`${body.model} does not support reference images in this studio.`);
    const error = audioError(audioReferences, references, limits);
    if (error) invalid(error);
    if ((!references.length && !audioReferences.length) || references.length > referenceLimit) invalid(`Choose 1–${referenceLimit} reference images for ${body.model}.`);
    request.input_references = [];
    payload.references = references.map(ref => {
      if (!roles.includes(ref?.role)) invalid('Choose a role for each reference image.');
      const asset = image(ref.id);
      request.input_references.push({ type: 'image_url', image_url: { url: asset.data_url } });
      return { id: ref.id, role: ref.role, name: asset.name };
    });
    if (audioReferences.length) {
      payload.generate_audio = request.generate_audio = true;
      payload.audioReferences = audioReferences.map(({ url, purpose, character, imageId, seconds }) => {
        request.input_references.push({ type: 'audio_url', audio_url: { url } });
        return { url, purpose, character, imageId, seconds };
      });
    }
    request.prompt = referencePrompt(body.model, body.prompt, payload.references, audioReferences);
    if (limit && promptLength(request.prompt, limit.unit) > limit.max) {
      invalid(`Prompt with reference instructions exceeds the ${limit.max.toLocaleString('en-US')} limit for ${input.model}.`);
    }
  } else if (mode === 'extend') {
    if (!canExtend) invalid('This model does not support video extension.');
    const source = typeof body.sourceJobId === 'string' && extensionSource(getJob(body.sourceJobId), body.model);
    if (!source) invalid('The original video is unavailable or expired. Continue from its saved final frame instead.');
    payload.sourceJobId = body.sourceJobId;
    Object.assign(request, source, { task: 'extend' });
    delete request.aspect_ratio;
    delete request.size;
  } else if (frame_images.length) {
    // Older saved jobs already contain OpenRouter frame data.
    payload.frame_images = request.frame_images = frame_images;
  } else if (frameImages.length) {
    request.frame_images = [];
    payload.frameImages = frameImages.map(frame => {
      const asset = image(frame?.assetId);
      request.frame_images.push({
        type: 'image_url', frame_type: frame.frameType, image_url: { url: asset.data_url }
      });
      return { assetId: frame.assetId, frameType: frame.frameType, name: asset.name };
    });
  }
  return { request, payload };
}

// Assign a fresh seed to additional unlocked takes without mutating the
// original prepared job or changing any reference media.
function batchTake(item, copy, locked) {
  if (!copy || locked || item.payload.seed == null) return item;
  const seed = randomSeed(item.payload.seed);
  return { ...item, payload: { ...item.payload, seed }, request: { ...item.request, seed } };
}

module.exports = { prepareJob, sceneCapabilities, extensionSource, batchTake };
