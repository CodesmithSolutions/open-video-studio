// https://docs.byteplus.com/en/docs/ModelArk/model-pricing
// A resolution is a tier, not necessarily the short edge (720p square is
// 960x960 on Seedance 2.6). Match each aspect's sizes to tiers in pixel order.
function outputSize(model, resolution, aspect) {
  const [w, h] = aspect.split(':').map(Number);
  const tiers = model.supported_resolutions.map(r => r.toLowerCase())
    .sort((a, b) => pixels(a) - pixels(b));
  // Some portrait entries are only listed in landscape. Transposing preserves
  // the token count. Allow codec rounding such as 992x432 for 21:9.
  const sizes = [...new Set(model.supported_sizes.map(size => {
    const [width, height] = size.toLowerCase().split('x').map(Number);
    return (w < h) === (width < height) ? size : `${height}x${width}`;
  }))].map(size => size.split('x').map(Number))
    .filter(([width, height]) => Math.abs(width * h / (height * w) - 1) < 0.02)
    .sort(([a], [b]) => a - b);
  if (sizes.length !== tiers.length) return;
  return sizes[tiers.indexOf(resolution)];
}

function pixels(tier) {
  return tier === '4k' ? 2160 : parseInt(tier, 10);
}

export function seedancePricing(model, form, rates) {
  if (form.mode === 'extend') {
    return { reason: 'Video input requires source duration and minimum billing data.' };
  }
  const resolution = form.resolution.toLowerCase();
  const size = outputSize(model, resolution, form.aspectRatio);
  if (!size || (form.size && form.size.toLowerCase() !== size.join('x'))) {
    return { reason: 'Choose a supported resolution and aspect ratio to estimate video tokens.' };
  }

  const tier = 'video_tokens_' + resolution;
  const candidates = form.generateAudio
    ? [tier, 'video_tokens']
    : [tier + '_without_audio', tier, 'video_tokens_without_audio', 'video_tokens'];
  const sku = candidates.find(key => Number.isFinite(rates[key]) && rates[key] >= 0);
  if (!sku) return { reason: 'No matching video token rate is available.' };

  const durations = form.duration === '-1'
    ? model.supported_durations.filter(seconds => seconds > 0)
    : [Number(form.duration)];
  if (!durations.length || !durations.every(s => s > 0 && model.supported_durations.includes(s))) {
    return { reason: 'Choose a supported duration to estimate video tokens.' };
  }

  const [width, height] = size;
  const fps = 24;
  const tokensPerSecond = width * height * fps / 1024;
  const min = Math.min(...durations);
  const max = Math.max(...durations);
  const unitPrice = rates[sku];
  const multiplier = tokensPerSecond * max;
  return {
    sku, unitPrice, multiplier, cost: multiplier * unitPrice,
    minCost: min < max ? tokensPerSecond * min * unitPrice : undefined,
    minTokens: min < max ? tokensPerSecond * min : undefined,
    reason: `${width} × ${height} at ${fps} fps for ${min < max ? min + '–' : ''}${max} seconds.`
  };
}
