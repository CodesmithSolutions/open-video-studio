import React from 'react';
import { Plus, X } from 'lucide-react';
import { purposes, validAudioUrl, type AudioLimits, type AudioReference } from '../shared/audioReferences.mjs';
import type { Reference } from './Scenes';

function Preview({ url, onDuration }: { url: string; onDuration: (seconds?: number) => void }) {
  const [status, setStatus] = React.useState<'idle' | 'checking' | 'ready' | 'error'>('idle');
  if (!validAudioUrl(url)) return null;
  if (status === 'idle' || status === 'error') return (
    <div className="audio-check">
      <button className="secondary" onClick={() => setStatus('checking')}>Check link</button>
      {status === 'error' && <span role="alert">Could not play this file. Check access, format and expiry.</span>}
    </div>
  );
  return (
    <div className="audio-check">
      <audio controls preload="metadata" src={url}
        onLoadedMetadata={event => {
          const seconds = event.currentTarget.duration;
          if (Number.isFinite(seconds) && seconds > 0) {
            setStatus('ready');
            onDuration(seconds);
          } else setStatus('error');
        }}
        onError={() => { setStatus('error'); onDuration(); }} />
      {status === 'checking' && <span>Checking audio…</span>}
    </div>
  );
}

export function AudioReferences({ clips, images, limits, disabled, onChange }: {
  clips: AudioReference[];
  images: Reference[];
  limits?: AudioLimits;
  disabled: boolean;
  onChange: (clips: AudioReference[]) => void;
}) {
  function edit(index: number, patch: Partial<AudioReference>) {
    onChange(clips.map((item, i) => i === index ? { ...item, ...patch } : item));
  }
  return (
    <section className="references" aria-label="Audio references">
      <div className="panel-toolbar">
        <h2>Audio references</h2>
        {limits && <button className="secondary" disabled={disabled || clips.length >= limits.count}
          onClick={() => onChange([...clips, { url: '', purpose: 'Character voice', character: '' }])}>
          <Plus size={16} />Add audio
        </button>}
      </div>
      {limits && <p className="note">Up to {limits.count} clips · {limits.min}s minimum each · {limits.total}s total. Use direct HTTPS links to MP3 or WAV files.</p>}
      {clips.length > 0 && <p className="note">Links are saved with the job and sent to the provider. Use files accessible without signing in. Checking a link contacts its host from your browser.</p>}
      {clips.map((clip, i) => (
        <div className="audio-reference" key={i}>
          <div className="panel-toolbar">
            <strong>Audio {i + 1}{clip.seconds != null && ` · ${clip.seconds.toFixed(1)}s`}</strong>
            <button className="secondary" aria-label={`Remove audio ${i + 1}`} disabled={disabled}
              onClick={() => onChange(clips.filter((_, index) => i !== index))}><X size={16} /></button>
          </div>
          <label>Audio URL
            <input type="url" placeholder="https://…" value={clip.url} disabled={disabled}
              onChange={e => edit(i, { url: e.target.value, seconds: undefined })} />
          </label>
          <Preview key={clip.url} url={clip.url} onDuration={seconds => edit(i, { seconds })} />
          <label>Purpose
            <select value={clip.purpose} disabled={disabled} onChange={e => {
              const purpose = e.target.value;
              edit(i, ['Character voice', 'Narration'].includes(purpose)
                ? { purpose } : { purpose, character: '', imageId: undefined });
            }}>
              {purposes.map(value => <option key={value}>{value}</option>)}
            </select>
          </label>
          {['Character voice', 'Narration'].includes(clip.purpose) && (
            <div className="field-grid">
              <label>Character name
                <input value={clip.character} maxLength={80} placeholder="e.g. Sorceress" disabled={disabled}
                  onChange={e => edit(i, { character: e.target.value })} />
              </label>
              <label>Reference image
                <select value={clip.imageId || ''} disabled={disabled} onChange={e => edit(i, { imageId: e.target.value })}>
                  <option value="">No image</option>
                  {images.map((image, index) => <option key={image.id} value={image.id}>Image {index + 1} · {image.name}</option>)}
                </select>
              </label>
            </div>
          )}
        </div>
      ))}
    </section>
  );
}
