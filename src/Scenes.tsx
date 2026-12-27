import React from 'react';
import type { AudioReference, AudioLimits } from '../shared/audioReferences.mjs';
import { ArrowRight, Film, Upload, X } from 'lucide-react';

export type Asset = { id: string; name: string };
export type Reference = Asset & { role: string };
export type SceneMode = 'image' | 'references' | 'extend';
export type SceneOptions = { mode: SceneMode; keepSettings: boolean; keepReferences: boolean; keepAudio: boolean };
export type SceneJob = {
  id: string;
  model: string;
  prompt: string;
  extensionAvailable?: boolean;
  payload: {
    references?: Reference[];
    audioReferences?: AudioReference[];
    frameImages?: { assetId: string; name: string; frameType: string }[];
    sourceJobId?: string;
  };
};
export type SceneModel = {
  supported_frame_images?: string[];
  referenceLimit?: number;
  audioLimits?: AudioLimits;
  canExtend?: boolean;
};

export function continuationModes(job: SceneJob, model?: SceneModel) {
  const modes: SceneMode[] = [];
  if (model?.supported_frame_images?.includes('first_frame')) modes.push('image');
  if (model?.referenceLimit) modes.push('references');
  if (model?.canExtend && job.extensionAvailable) modes.push('extend');
  return modes;
}

const descriptions = {
  image: ['Use final frame as first frame', 'Start from the last visible moment of this clip.'],
  references: ['Use final frame as reference', 'Guide the next shot while allowing a different camera angle.'],
  extend: ['Extend previous video', 'Continue the motion using the original video on OpenRouter.']
};

// Replace the previous transition image on each cut. Keep reusable guides.
export function reusableImages(job: SceneJob) {
  return (job.payload.references || []).filter(ref => ref.role !== 'Continuity');
}

export function ContinueScene({ job, model, onClose, onCreate }: {
  job: SceneJob;
  model: SceneModel;
  onClose: () => void;
  onCreate: (options: SceneOptions) => Promise<void>;
}) {
  const dialog = React.useRef<HTMLDialogElement>(null);
  const modes = continuationModes(job, model);
  const guides = reusableImages(job);
  const hasAudio = !!job.payload.audioReferences?.length && !!model.audioLimits;
  const [keepAudio, setKeepAudio] = React.useState(true);
  const [mode, setMode] = React.useState<SceneMode>((guides.length || hasAudio) && modes.includes('references') ? 'references' : modes[0]);
  const [keepSettings, setKeepSettings] = React.useState(true);
  const [keepReferences, setKeepReferences] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  React.useEffect(() => {
    const current = dialog.current!;
    current.showModal();
    return () => current.close();
  }, []);
  async function create() {
    setBusy(true);
    try {
      await onCreate({ mode, keepSettings, keepAudio: mode === 'references' && keepAudio && hasAudio, keepReferences: mode === 'references' && keepReferences });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not prepare the next scene.');
      setBusy(false);
    }
  }
  return (
    <dialog className="scene-dialog" ref={dialog} aria-labelledby="scene-title" onCancel={e => {
      e.preventDefault();
      if (!busy) onClose();
    }}>
      <div className="scene-body">
        <div className="panel-toolbar">
          <h2 id="scene-title">Continue Scene</h2>
          <button className="secondary" onClick={onClose} disabled={busy} aria-label="Close"><X size={16} /></button>
        </div>
        <p className="note">{job.model} · {job.prompt.slice(0, 110)}</p>
        {modes.map(value => (
          <label key={value} className="scene-choice">
            <input type="radio" name="continuation" checked={mode === value} disabled={busy}
              onChange={() => { setMode(value); setError(''); }} />
            <span>{descriptions[value][0]}<small>{descriptions[value][1]}</small></span>
          </label>
        ))}
        {model.canExtend && !job.extensionAvailable && <p className="note">The remote video is unavailable for extension.</p>}
        <label className="toggle">
          <input type="checkbox" checked={keepSettings} disabled={busy} onChange={e => setKeepSettings(e.target.checked)} />
          Carry over generation settings
        </label>
        {mode === 'references' && guides.length > 0 && (
          <label className="toggle">
            <input type="checkbox" checked={keepReferences} disabled={busy} onChange={e => setKeepReferences(e.target.checked)} />
            Carry over reference images ({guides.length})
          </label>
        )}
        {hasAudio && mode === 'references' && (
          <label className="toggle">
            <input type="checkbox" checked={keepAudio} disabled={busy} onChange={e => setKeepAudio(e.target.checked)} />
            Carry over audio references ({job.payload.audioReferences?.length})
          </label>
        )}
        {hasAudio && mode !== 'references' && <p className="note">Choose “Use final frame as reference” to carry over audio.</p>}
        {error && <div className="error" role="alert">{error}</div>}
        <button className="primary submit" onClick={create} disabled={busy}>
          {busy ? 'Preparing scene…' : 'Create Next Scene'} <ArrowRight size={17} />
        </button>
        <p className="note">Opens an editable draft. Generation starts when you select Generate Video.</p>
      </div>
    </dialog>
  );
}

export function ReferenceImages({ images, limit, disabled, onChange, onUpload }: {
  images: Reference[];
  limit: number;
  disabled: boolean;
  onChange: (images: Reference[]) => void;
  onUpload: (files: File[]) => void;
}) {
  const picker = React.useRef<HTMLInputElement>(null);
  return (
    <section className="references" aria-label="Reference images">
      <div className="panel-toolbar">
        <h2>Reference images</h2><span className="note">{images.length} / {limit} selected</span>
      </div>
      <div className="reference-grid">
        {images.map((image, i) => (
          <div key={image.id} className="reference-tile">
            <div className="reference-preview">
              <img src={`/api/assets/${image.id}/content`} alt={image.name} title={image.name} />
              <span>Image {i + 1}</span>
              <button aria-label={`Remove image ${i + 1}`} disabled={disabled} onClick={() => onChange(images.filter(item => item !== image))}>
                <X size={16} />
              </button>
            </div>
            <select aria-label={`Role for image ${i + 1}`} disabled={disabled} value={image.role}
              onChange={e => onChange(images.map(item => item === image ? { ...image, role: e.target.value } : item))}>
              {['Character', 'Scene', 'Style', 'Object', 'Continuity', 'Other'].map(role => <option key={role}>{role}</option>)}
            </select>
          </div>
        ))}
        <input hidden type="file" multiple ref={picker} accept="image/png,image/jpeg,image/webp" onChange={e => {
          const files = Array.from(e.target.files || []);
          e.target.value = '';
          if (files.length) onUpload(files);
        }} />
        {images.length < limit && (
          <button className="frame-upload" disabled={disabled} onClick={() => picker.current?.click()}>
            <Upload size={21} /> Add images <span>PNG, JPEG, WebP</span>
          </button>
        )}
      </div>
      <p className="note">Use Image 1, Image 2, etc. in your prompt. Roles are added to the prompt automatically. Continuity images are replaced when you continue a scene.</p>
    </section>
  );
}

export function ExtensionPreview({ id }: { id: string }) {
  return (
    <div className="references">
      <h2><Film size={16} /> Extend previous video</h2>
      <video src={`/api/jobs/${id}/preview`} controls preload="metadata" />
      <p className="note">Describe what happens after the last shot. Duration sets the added time. The source video determines the aspect ratio.</p>
    </div>
  );
}

// Decode the last displayed frame locally. Seeking just inside the duration
// avoids an empty frame at the end-of-stream boundary.
export async function finalFrame(id: string): Promise<File> {
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'auto';
  try {
    await new Promise<void>((resolve, reject) => {
      const fail = () => {
        window.clearTimeout(timer);
        reject(new Error('Could not read the last frame. Save the video locally and check that it plays in this browser.'));
      };
      const timer = window.setTimeout(fail, 45000);
      video.onerror = fail;
      video.onloadedmetadata = () => {
        if (!Number.isFinite(video.duration) || !video.videoWidth || !video.videoHeight) return fail();
        video.currentTime = Math.max(0, video.duration - 0.001);
      };
      video.onseeked = () => { window.clearTimeout(timer); resolve(); };
      video.src = `/api/jobs/${id}/preview?capture=1`;
    });
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This browser cannot capture video frames.');
    context.drawImage(video, 0, 0);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.98));
    if (!blob) throw new Error('Could not encode the last frame.');
    return new File([blob], 'final-frame.jpg', { type: 'image/jpeg' });
  } finally {
    video.removeAttribute('src');
    video.load();
  }
}
