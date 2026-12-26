function sanitizeBodyForModel(body, model) {
  if (!model) return body;

  const mode = body.mode;
  const frames = model.supported_frame_images || [];
  if ((mode === 'image' || mode === 'start_end') && !frames.includes('first_frame')) {
    throw Object.assign(new Error(`${model.id} does not support first-frame image generation.`), { status: 400 });
  }
  if (mode === 'start_end' && !frames.includes('last_frame')) {
    throw Object.assign(new Error(`${model.id} does not support last-frame image generation.`), { status: 400 });
  }

  const next = { ...body };
  next.duration = getEffectiveModelValue(model.supported_durations, next.duration);
  next.resolution = getEffectiveModelValue(model.supported_resolutions, next.resolution);
  next.aspectRatio = getEffectiveModelValue(model.supported_aspect_ratios, next.aspectRatio || next.aspect_ratio);
  next.size = getEffectiveSize(model.supported_sizes, next.size, next.aspectRatio, next.resolution);

  if (!model.generate_audio) {
    next.generateAudio = false;
    next.generate_audio = false;
  }

  if (!model.seed) {
    delete next.seed;
  }

  return next;
}

function getEffectiveModelValue(supportedValues, requestedValue) {
  const supported = (supportedValues ?? []).map(String);
  if (supported.length === 0) return requestedValue || undefined;
  if (!requestedValue) return supported[0];
  const requested = String(requestedValue);
  const exact = supported.find((value) => value.toLowerCase() === requested.toLowerCase());
  if (exact) return exact;

  const requestedNumber = Number.parseFloat(requested);
  if (Number.isFinite(requestedNumber)) {
    return supported.reduce((best, current) => {
      return Math.abs(Number.parseFloat(current) - requestedNumber) < Math.abs(Number.parseFloat(best) - requestedNumber)
        ? current
        : best;
    }, supported[0]);
  }

  return supported[0];
}

function getEffectiveSize(supportedSizes, requestedSize, aspectRatio, resolution) {
  if (!requestedSize) return undefined;

  const supported = (supportedSizes ?? []).map(String).filter((size) => sizeMatchesSettings(size, aspectRatio, resolution));
  const requested = String(requestedSize);
  const exact = supported.find((size) => size.toLowerCase() === requested.toLowerCase());
  if (exact) return exact;

  if (supported.length === 0) {
    return sizeMatchesSettings(requested, aspectRatio, resolution) ? requested : undefined;
  }

  const requestedPixels = sizePixels(requested);
  return supported.reduce((best, current) => {
    return Math.abs(sizePixels(current) - requestedPixels) < Math.abs(sizePixels(best) - requestedPixels) ? current : best;
  }, supported[0]);
}

function sizeMatchesSettings(size, aspectRatio, resolution) {
  return sizeMatchesAspect(size, aspectRatio) && sizeMatchesResolution(size, resolution);
}

function sizeMatchesAspect(size, aspectRatio) {
  if (!size || !aspectRatio) return true;
  const parsedSize = parseSize(size);
  const parsedAspect = parseAspectRatio(aspectRatio);
  if (!parsedSize || !parsedAspect) return true;
  return parsedSize.width * parsedAspect.height === parsedSize.height * parsedAspect.width;
}

function sizeMatchesResolution(size, resolution) {
  if (!size || !resolution) return true;
  const parsedSize = parseSize(size);
  const pixels = parseResolutionPixels(resolution);
  if (!parsedSize || !pixels) return true;
  return Math.min(parsedSize.width, parsedSize.height) === pixels;
}

function parseSize(size) {
  const match = String(size).toLowerCase().match(/^(\d+)x(\d+)$/);
  return match ? { width: Number(match[1]), height: Number(match[2]) } : null;
}

function parseAspectRatio(aspectRatio) {
  const match = String(aspectRatio).match(/^(\d+):(\d+)$/);
  return match ? { width: Number(match[1]), height: Number(match[2]) } : null;
}

function parseResolutionPixels(resolution) {
  const normalized = String(resolution).toLowerCase();
  if (normalized === '4k') return 2160;
  const match = normalized.match(/^(\d+)p$/);
  return match ? Number(match[1]) : null;
}

function sizePixels(size) {
  const parsed = parseSize(size);
  return parsed ? parsed.width * parsed.height : 0;
}

module.exports = { sanitizeBodyForModel };
