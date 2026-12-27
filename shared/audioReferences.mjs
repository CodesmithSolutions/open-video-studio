// Alibaba Model Studio HappyWan / Wan 3.0 and BytePlus Seedance reference modes.
// Keep the upload order within each media type independent.
export function audioLimits(id) {
  if (/^alibaba\/happywan(-prime)?$/.test(id)) return { count: 10, min: 2, total: 45 };
  if (/^alibaba\/wan-3\.0(-prime)?$/.test(id)) return { count: 5, min: 1, total: 15 };
  if (/^bytedance\/seedance-2\.0(-fast|-mini)?$/.test(id)) return { count: 3, min: 2, total: 15, imageRequired: true };
  if (/^bytedance\/seedance-2\.[56](-flash)?$/.test(id)) return { count: id.endsWith('-flash') ? 5 : 10, min: 2, total: 30 };
}

export function validAudioUrl(link) {
  if (typeof link !== 'string' || !/^https:\/\//i.test(link) || /[\s\\]/.test(link)) return false;
  try {
    const url = new URL(link);
    const host = url.hostname.replace(/\.$/, '');
    // Require a public hostname. Never proxy user-supplied links through the server.
    return !url.username && !url.password && host.includes('.') &&
      !/(^|\.)(localhost|local|internal)$|^(0|10|127|169\.254|192\.168|172\.(1[6-9]|2\d|3[01]))\./i.test(host);
  } catch {
    return false;
  }
}

export const purposes = ['Character voice', 'Narration', 'Ambience', 'Sound effects', 'Music', 'Rhythm'];

export function audioError(clips, images, limits) {
  if (!clips.length) return '';
  if (!limits) return 'Choose models that support audio references or remove the audio.';
  if (clips.length > limits.count) return `Use at most ${limits.count} audio references.`;
  if (limits.imageRequired && !images.length) return 'Add a reference image to use audio with this model.';
  let total = 0;
  for (const [i, clip] of clips.entries()) {
    const label = `Audio ${i + 1}`;
    if (!validAudioUrl(clip?.url)) return `${label} needs a direct HTTPS link.`;
    if (!purposes.includes(clip.purpose)) return `Choose a purpose for ${label}.`;
    if (typeof clip.character !== 'string' || clip.character.length > 80 || /[\r\n]/.test(clip.character)) return 'Use a short character name.';
    if (clip.imageId && !images.some(image => image?.id === clip.imageId)) return `Choose an available image for ${label}.`;
    if (!Number.isFinite(clip.seconds)) return `Check the link for ${label} before generating.`;
    if (clip.seconds < limits.min || clip.seconds > limits.total) return `${label} must be ${limits.min}–${limits.total} seconds long.`;
    total += clip.seconds;
  }
  return total > limits.total ? `Combined audio must be at most ${limits.total} seconds.` : '';
}

export function referencePrompt(model, prompt, images, clips) {
  const lines = [];
  if (images.length) lines.push('Reference images: ' + images.map((image, i) => `Image ${i + 1} (${image.role})`).join(', ') + '.');
  const tag = (type, number) => model.startsWith('alibaba/happywan') ? `@${type}${number}`
    : model.startsWith('bytedance/') ? `@${type} ${number}` : `${type} ${number}`;
  clips.forEach((clip, i) => {
    const audio = tag('Audio', i + 1);
    const index = images.findIndex(image => image.id === clip.imageId);
    const speaker = [clip.character.trim(), index >= 0 ? tag('Image', index + 1) : ''].filter(Boolean).join(' ') || 'the speaker';
    if (clip.purpose === 'Character voice' || clip.purpose === 'Narration') {
      lines.push(`Use ${audio} as the ${clip.purpose === 'Narration' ? 'narration' : 'voice'} reference for ${speaker}. Match the vocal timbre and delivery without repeating the sample dialogue.`);
    } else {
      lines.push(`Use ${audio} as a reference for ${clip.purpose.toLowerCase()}.`);
    }
  });
  return lines.length ? prompt + '\n\n' + lines.join('\n') : prompt;
}
