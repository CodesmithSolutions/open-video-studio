import test from 'node:test';
import assert from 'node:assert/strict';
import { seedancePricing } from './seedancePricing.mjs';

const model = {
  supported_resolutions: ['720p', '1080p', '4K'],
  supported_sizes: ['1280x720', '3840x2160', '1920x1080', '2160x2160', '960x960', '1080x1080'],
  supported_durations: [-1, 4, 10, 30]
};
const rates = {
  video_tokens: 0.0000117, video_tokens_without_audio: 0.0000117,
  video_tokens_1080p: 0.0000128, video_tokens_4k: 0.0000052,
  video_tokens_1080p_with_video_input: 0.0000077
};
function estimate(options) {
  return seedancePricing(model, {
    duration: '10', resolution: '1080p', aspectRatio: '16:9', mode: 'text', ...options
  }, rates);
}

test('resolution-specific rates take priority over generic silent pricing', () => {
  assert.equal(estimate().multiplier, 486000);
  assert.equal(estimate().cost.toFixed(4), '6.2208');
  assert.equal(estimate({ resolution: '720p', generateAudio: true }).cost.toFixed(4), '2.5272');
  assert.equal(estimate({ resolution: '4K' }).cost.toFixed(4), '10.1088');
});

test('image references and first frames are not video inputs', () => {
  assert.equal(estimate({ mode: 'references', aspectRatio: '9:16' }).cost, estimate().cost);
  assert.equal(estimate({ mode: 'image', resolution: '720p', aspectRatio: '1:1' }).multiplier, 216000);
});

test('automatic duration spans supported lengths and uncertain inputs stay unpriced', () => {
  const auto = estimate({ duration: '-1' });
  assert.equal(auto.minCost, estimate({ duration: '4' }).cost);
  assert.equal(auto.cost, estimate({ duration: '30' }).cost);
  assert.equal(estimate({ mode: 'extend' }).cost, undefined);
  assert.equal(estimate({ size: '1280x720' }).cost, undefined);
});
