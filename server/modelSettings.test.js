const test = require('node:test');
const assert = require('node:assert/strict');
const { sanitizeBodyForModel } = require('./modelSettings');

const request = {
  model: 'alibaba/happywan',
  mode: 'text',
  duration: '15',
  resolution: '720p',
  aspectRatio: '9:16',
  size: '',
  generateAudio: true
};

test('Auto omits size when the model lists resolutions but has null sizes', () => {
  const result = sanitizeBodyForModel(request, {
    id: request.model,
    supported_durations: [2, 15, 45],
    supported_resolutions: ['480p', '720p', '1080p'],
    supported_aspect_ratios: ['16:9', '9:16'],
    supported_sizes: null,
    generate_audio: true
  });

  assert.deepEqual(result, { ...request, size: undefined });
});

test('null capability lists preserve requested settings and a compatible explicit size', () => {
  const body = { ...request, size: '720x1280' };
  const result = sanitizeBodyForModel(body, {
    id: request.model,
    supported_durations: null,
    supported_resolutions: null,
    supported_aspect_ratios: null,
    supported_sizes: null,
    generate_audio: true
  });

  assert.deepEqual(result, body);
});

test('explicit model limits still constrain duration and size', () => {
  const result = sanitizeBodyForModel({ ...request, size: '1280x720' }, {
    id: request.model,
    supported_durations: [5, 10],
    supported_sizes: ['1280x720', '720x1280', '1080x1920']
  });

  assert.equal(result.duration, '10');
  assert.equal(result.size, '720x1280');
});
