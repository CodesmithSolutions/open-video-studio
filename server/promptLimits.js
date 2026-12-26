// OpenRouter's catalog doesn't include prompt limits. Keep these separate from
// the cached provider data so existing models also get updates without a sync.
// https://www.alibabacloud.com/help/en/model-studio/happywan-video-generation-api-reference
// https://www.alibabacloud.com/help/en/model-studio/wan3-video-generation-api-reference/
// https://www.alibabacloud.com/help/en/model-studio/happyhorse-text-to-video-api-reference
// https://docs.dev.runwayml.com/api/
const limits = new Map([
  ['alibaba/happywan', { max: 25000 }],
  ['alibaba/happywan-prime', { max: 25000 }],
  ['alibaba/wan-3.0', { max: 20000 }],
  ['alibaba/wan-3.0-prime', { max: 20000 }],
  ['alibaba/happyhorse-1.0', { max: 5000, unit: 'double-han' }],
  ['alibaba/happyhorse-1.1', { max: 5000, unit: 'double-han' }],
  ['runway/gen-4.5', { max: 1000, unit: 'utf16' }]
]);

function promptLimit(id) {
  return limits.get(id);
}

module.exports = { promptLimit };
