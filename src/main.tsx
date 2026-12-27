import React from 'react';
import ReactDOM from 'react-dom/client';
import {
  Download,
  Film,
  GalleryHorizontal,
  Image,
  KeyRound,
  LayoutGrid,
  Lock,
  LockOpen,
  Play,
  RefreshCcw,
  Search,
  Settings,
  SplitSquareHorizontal,
  Upload,
  Wand2
} from 'lucide-react';
import {
  ContinueScene, ExtensionPreview, ReferenceImages, continuationModes, finalFrame, reusableImages,
  type Asset, type Reference, type SceneJob, type SceneModel, type SceneMode, type SceneOptions
} from './Scenes';
import { JobPrompt } from './JobPrompt';
import { promptLength, type PromptLimit } from '../shared/promptLength.mjs';
import { seedancePricing } from '../shared/seedancePricing.mjs';
import { MAX_SEED, randomSeed, validSeed } from '../shared/seed.mjs';
import { AudioReferences } from './AudioReferences';
import { audioError, referencePrompt, type AudioReference } from '../shared/audioReferences.mjs';
import './styles.css';

type Tab = 'generate' | 'jobs' | 'gallery' | 'models' | 'settings';

type VideoModel = SceneModel & {
  promptLimit?: PromptLimit;
  id: string;
  name?: string;
  description?: string;
  supported_sizes?: string[];
  supported_resolutions?: string[];
  supported_aspect_ratios?: string[];
  supported_durations?: number[];
  generate_audio?: boolean;
  seed?: boolean;
  pricing?: Record<string, unknown>;
  pricing_skus?: Record<string, unknown>;
  allowed_passthrough_parameters?: string[];
  synced_at?: string;
};

type Job = SceneJob & {
  batchId?: string | null;
  batchIndex?: number | null;
  openrouterJobId?: string;
  status: string;
  mode: string;
  payload: Record<string, unknown>;
  result?: Record<string, unknown> | null;
  error?: string | null;
  localVideoPath?: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt?: string | null;
  contentUrl?: string | null;
};

type SettingsState = {
  apiKey: string;
  outputDir: string;
  pollIntervalSeconds: number;
  timeoutMinutes: number;
  requireExpensiveConfirmation: boolean;
  hasApiKey: boolean;
};

type CostEstimate = {
  cost?: number;
  minCost?: number;
  minTokens?: number;
  sku?: string;
  unitPrice?: number;
  multiplier?: number;
  confidence: 'high' | 'medium' | 'unknown';
  reason: string;
  pricingEntries: Array<[string, string]>;
};

type BatchCostEstimate = {
  totalCost?: number;
  minTotalCost?: number;
  totalJobs: number;
  perVideoCost?: number;
  unknownCount: number;
  hasSettingAdjustments: boolean;
  rows: Array<{
    modelId: string;
    videos: number;
    effectiveDuration: string;
    effectiveResolution: string;
    effectiveAspectRatio: string;
    effectiveSize: string;
    durationAdjusted: boolean;
    resolutionAdjusted: boolean;
    aspectRatioAdjusted: boolean;
    sizeAdjusted: boolean;
    estimate: CostEstimate;
  }>;
};

type GenerateForm = {
  mode: 'text' | 'start_end' | SceneMode;
  references: Reference[];
  audioReferences: AudioReference[];
  sourceJobId?: string;
  model: string;
  batchMode: boolean;
  batchModels: string[];
  videosPerModel: number;
  prompt: string;
  duration: string;
  resolution: string;
  aspectRatio: string;
  size: string;
  generateAudio: boolean;
  seed: string;
  seedLocked: boolean;
  firstFrame?: Asset;
  lastFrame?: Asset;
};

const api = {
  async request<T>(url: string, options: RequestInit = {}): Promise<T> {
    const response = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {})
      }
    });
    const text = await response.text();
    const body = text ? JSON.parse(text) : null;
    if (!response.ok) throw new Error(body?.error || `Request failed: ${response.status}`);
    return body as T;
  }
};

function createDefaultGenerateForm(defaultModel = '', seed = String(randomSeed())): GenerateForm {
  return {
    mode: 'text',
    references: [],
    audioReferences: [],
    model: defaultModel,
    batchMode: false,
    batchModels: defaultModel ? [defaultModel] : [],
    videosPerModel: 1,
    prompt: '',
    duration: '',
    resolution: '',
    aspectRatio: '',
    size: '',
    generateAudio: false,
    seed,
    seedLocked: false
  };
}

function App() {
  const [continuing, setContinuing] = React.useState<Job | null>(null);
  const [tab, setTab] = React.useState<Tab>('generate');
  const [settings, setSettings] = React.useState<SettingsState | null>(null);
  const [models, setModels] = React.useState<VideoModel[]>([]);
  const [jobs, setJobs] = React.useState<Job[]>([]);
  const [selectedCompare, setSelectedCompare] = React.useState<string[]>([]);
  const [message, setMessage] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [form, setForm] = React.useState<GenerateForm>(() => createDefaultGenerateForm());

  const selectedModel = React.useMemo(
    () => models.find((model) => model.id === form.model),
    [models, form.model]
  );

  const continuationModel = continuing && models.find(item => item.id === continuing.model);
  const completedJobs = jobs.filter((job) => job.status === 'completed');

  React.useEffect(() => {
    void loadInitial();
  }, []);

  React.useEffect(() => {
    setForm((current) => sanitizeFormForCapabilities(current, models));
  }, [models, form.model]);

  React.useEffect(() => {
    const interval = window.setInterval(() => {
      if (!jobs.some((job) => activeStatus(job.status))) return;
      void pollActiveJobs(false);
    }, Math.max(10, settings?.pollIntervalSeconds || 15) * 1000);

    return () => window.clearInterval(interval);
  }, [jobs, settings?.pollIntervalSeconds]);

  async function loadInitial() {
    await Promise.all([loadSettings(), loadModels(), loadJobs()]);
  }

  async function loadSettings() {
    const next = await api.request<SettingsState>('/api/settings');
    setSettings(next);
  }

  async function loadModels() {
    const result = await api.request<{ data: VideoModel[] }>('/api/models/video');
    setModels(result.data);
    if (!form.model && result.data.length > 0) {
      setForm((current) => ({ ...current, model: result.data[0].id, batchModels: current.batchModels.length ? current.batchModels : [result.data[0].id] }));
    }
  }

  async function loadJobs() {
    const result = await api.request<{ data: Job[] }>('/api/jobs');
    setJobs(result.data);
  }

  async function syncModels() {
    setBusy(true);
    setMessage('Syncing models from OpenRouter...');
    try {
      const result = await api.request<{ data: VideoModel[] }>('/api/models/sync', { method: 'POST' });
      setModels(result.data);
      if (!form.model && result.data.length > 0) setForm((current) => ({ ...current, model: result.data[0].id, batchModels: current.batchModels.length ? current.batchModels : [result.data[0].id] }));
      setMessage(`Synced ${result.data.length} video models.`);
    } catch (error) {
      setMessage(getError(error));
    } finally {
      setBusy(false);
    }
  }

  function advanceSeed() {
    if (form.seedLocked) return;
    const next = String(randomSeed(Number(form.seed)));
    setForm(current => !current.seedLocked && current.seed === form.seed ? { ...current, seed: next } : current);
  }

  async function submitJob() {
    setBusy(true);
    setMessage(form.batchMode ? 'Submitting batch...' : 'Submitting video job...');
    try {
      const inputs = {
        frameImages: buildFrameImages(form),
        references: form.mode === 'references' ? form.references : [],
        audioReferences: form.mode === 'references' ? form.audioReferences : [],
        sourceJobId: form.mode === 'extend' ? form.sourceJobId : undefined
      };

      if (form.batchMode) {
        const selectedModels = form.batchModels.filter(Boolean).slice(0, 3);
        if (selectedModels.length === 0) throw new Error('Select at least one model for the batch.');
        const incompatibleModel = selectedModels.find((modelId) => {
          const model = models.find((item) => item.id === modelId);
          return !modelSupportsMode(model, form.mode);
        });
        if (incompatibleModel) throw new Error(`${incompatibleModel} does not support the selected generation mode.`);
        const batchEstimate = estimateBatchCost(models, form, selectedModels);
        const result = await api.request<{ batch: { id: string }; data: Job[] }>('/api/batches', {
          method: 'POST',
          body: JSON.stringify({
            mode: form.mode,
            models: selectedModels,
            videosPerModel: form.videosPerModel,
            prompt: form.prompt,
            duration: form.duration,
            resolution: form.resolution,
            aspectRatio: form.aspectRatio,
            size: form.size,
            generateAudio: form.generateAudio || (form.mode === 'references' && form.audioReferences.length > 0),
            seed: form.seed,
            seedLocked: form.seedLocked,
            ...inputs,
            modelSettings: Object.fromEntries(batchEstimate.rows.map((row) => [row.modelId, {
              duration: row.effectiveDuration,
              resolution: row.effectiveResolution,
              aspectRatio: row.effectiveAspectRatio,
              size: row.effectiveSize
            }])),
            estimatedCost: batchEstimate.totalCost
          })
        });
        if (result.data.some(job => job.status !== 'failed' && job.payload.seed != null)) advanceSeed();
        setJobs((current) => [...result.data, ...current]);
        setTab('jobs');
        setMessage(`Batch ${result.batch.id} submitted with ${result.data.length} jobs.`);
        window.setTimeout(() => void pollActiveJobs(false), 2500);
        return;
      }

      const job = await api.request<Job>('/api/jobs', {
        method: 'POST',
        body: JSON.stringify({
          mode: form.mode,
          model: form.model,
          prompt: form.prompt,
          duration: form.duration,
          resolution: form.resolution,
          aspectRatio: form.aspectRatio,
          size: form.size,
          generateAudio: form.generateAudio || (form.mode === 'references' && form.audioReferences.length > 0),
          seed: form.seed,
          ...inputs
        })
      });
      if (job.status !== 'failed' && job.payload.seed != null) advanceSeed();
      setJobs((current) => [job, ...current]);
      setTab('jobs');
      setMessage(`Job ${job.status}: ${job.id}`);
      window.setTimeout(() => void pollActiveJobs(false), 2500);
    } catch (error) {
      setMessage(getError(error));
    } finally {
      setBusy(false);
    }
  }

  async function uploadImages(files: File[], kind: 'firstFrame' | 'lastFrame' | 'reference') {
    setBusy(true);
    setMessage('Uploading images…');
    try {
      const assets: Asset[] = [];
      for (const file of files) assets.push(await uploadImage(file, kind));
      setForm(current => kind === 'reference'
        ? { ...current, references: [...current.references, ...assets.map(asset => ({ ...asset, role: 'Other' }))] }
        : { ...current, [kind]: assets[0] });
      setMessage('');
    } catch (error) {
      setMessage(getError(error));
    } finally {
      setBusy(false);
    }
  }

  async function pollJob(id: string, announce = true) {
    try {
      const job = await api.request<Job>(`/api/jobs/${id}/poll`, { method: 'POST' });
      setJobs((current) => current.map((item) => (item.id === id ? job : item)));
      if (announce) setMessage(`Job ${job.id} is ${job.status}.`);
    } catch (error) {
      if (announce) setMessage(getError(error));
    }
  }

  async function pollActiveJobs(announce = true) {
    try {
      const result = await api.request<{ data: Job[] }>('/api/jobs/poll-active', { method: 'POST' });
      setJobs(result.data);
      if (announce) setMessage('Active jobs refreshed.');
    } catch (error) {
      if (announce) setMessage(getError(error));
    }
  }

  async function downloadJob(id: string) {
    setMessage('Downloading completed video...');
    try {
      const job = await api.request<Job>(`/api/jobs/${id}/download`, { method: 'POST', body: JSON.stringify({ index: 0 }) });
      setJobs((current) => current.map((item) => (item.id === id ? job : item)));
      setMessage(`Saved to ${job.localVideoPath}`);
    } catch (error) {
      setMessage(getError(error));
    }
  }

  function clearGenerateForm() {
    setForm(sanitizeFormForCapabilities(createDefaultGenerateForm(models[0]?.id), models));
    setMessage('Generate form cleared.');
  }

  function duplicateJob(job: Job, lockSeed = false) {
    setForm({ ...formFromJob(job), seedLocked: lockSeed || form.seedLocked });
    setTab('generate');
    setMessage(lockSeed ? 'Loaded previous settings and locked the saved seed.' : 'Loaded previous job settings into Generate.');
    window.scrollTo(0, 0);
  }

  async function createScene(job: Job, { mode, keepSettings, keepReferences, keepAudio }: SceneOptions) {
    const settings = keepSettings ? formFromJob(job) : createDefaultGenerateForm(job.model);
    const references = keepReferences ? reusableImages(job) : [];
    const next: GenerateForm = {
      ...settings, mode,
      seed: String(job.payload.seed ?? settings.seed),
      seedLocked: form.seedLocked,
      firstFrame: undefined, lastFrame: undefined,
      references,
      audioReferences: keepAudio ? restoreAudio(job, references) : [],
      sourceJobId: mode === 'extend' ? job.id : undefined,
      prompt: ''
    };
    if (mode !== 'extend') {
      const frame = await uploadImage(await finalFrame(job.id), mode === 'image' ? 'firstFrame' : 'reference');
      if (mode === 'image') next.firstFrame = frame;
      else {
        next.references.push({ ...frame, role: 'Continuity' });
        next.prompt = `Continue from Image ${next.references.length}. `;
      }
    }
    setForm(sanitizeFormForCapabilities(next, models));
    setTab('generate');
    setContinuing(null);
    setMessage('Next scene ready. Describe what happens next and review the settings before generating.');
    window.scrollTo(0, 0);
  }

  function toggleCompare(id: string) {
    setSelectedCompare((current) => {
      if (current.includes(id)) return current.filter((item) => item !== id);
      if (current.length >= 4) return current;
      return [...current, id];
    });
  }

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <Film size={24} />
          <div>
            <strong>Open Video Studio</strong>
            <span>Local video generation</span>
          </div>
        </div>
        <nav>
          <TabButton icon={<Wand2 size={18} />} active={tab === 'generate'} onClick={() => setTab('generate')}>Generate</TabButton>
          <TabButton icon={<Play size={18} />} active={tab === 'jobs'} onClick={() => setTab('jobs')}>Jobs</TabButton>
          <TabButton icon={<GalleryHorizontal size={18} />} active={tab === 'gallery'} onClick={() => setTab('gallery')}>Gallery</TabButton>
          <TabButton icon={<LayoutGrid size={18} />} active={tab === 'models'} onClick={() => setTab('models')}>Models</TabButton>
          <TabButton icon={<Settings size={18} />} active={tab === 'settings'} onClick={() => setTab('settings')}>Settings</TabButton>
        </nav>
        <div className="sidebar-status">
          <span className={settings?.hasApiKey ? 'dot ok' : 'dot'} />
          {settings?.hasApiKey ? 'API key saved' : 'API key missing'}
        </div>
      </aside>

      <main className="content">
        <header className="topbar">
          <div>
            <h1>{titleForTab(tab)}</h1>
            <p>{subtitleForTab(tab)}</p>
          </div>
          <button className="secondary" onClick={loadInitial} title="Refresh local data">
            <RefreshCcw size={17} />
            Refresh
          </button>
        </header>

        {message && <div className="message">{message}</div>}

        {tab === 'generate' && (
          <GenerateView
            form={form}
            setForm={setForm}
            models={models}
            selectedModel={selectedModel}
            busy={busy}
            onSubmit={submitJob}
            onClear={clearGenerateForm}
            onSyncModels={syncModels}
            onUploadFrame={(file, frame) => uploadImages([file], frame)}
            onUploadReferences={files => uploadImages(files, 'reference')}
            notify={setMessage}
          />
        )}

        {tab === 'jobs' && (
          <JobsView
            jobs={jobs}
            selectedCompare={selectedCompare}
            onPoll={pollJob}
            onPollActive={pollActiveJobs}
            onDownload={downloadJob}
            models={models}
            onContinue={setContinuing}
            onDuplicate={duplicateJob}
            onToggleCompare={toggleCompare}
          />
        )}

        {tab === 'gallery' && (
          <GalleryView
            jobs={completedJobs}
            selectedCompare={selectedCompare}
            onDownload={downloadJob}
            models={models}
            onContinue={setContinuing}
            onDuplicate={duplicateJob}
            onToggleCompare={toggleCompare}
          />
        )}

        {tab === 'models' && (
          <ModelsView models={models} busy={busy} onSyncModels={syncModels} />
        )}

        {tab === 'settings' && settings && (
          <SettingsView settings={settings} setSettings={setSettings} setMessage={setMessage} />
        )}

        {continuing && continuationModel && (
          <ContinueScene job={continuing} model={continuationModel}
            onClose={() => setContinuing(null)} onCreate={options => createScene(continuing, options)} />
        )}

        {selectedCompare.length >= 2 && (
          <CompareTray jobs={jobs.filter((job) => selectedCompare.includes(job.id))} onClose={() => setSelectedCompare([])} />
        )}
      </main>
    </div>
  );
}

function promptUsage(form: GenerateForm, models: VideoModel[]) {
  const submitted = (id: string) => form.mode === 'references'
    ? referencePrompt(id, form.prompt, form.references, form.audioReferences) : form.prompt;
  const count = promptLength(submitted(models[0]?.id || ''));
  const known = models.flatMap(({ id, promptLimit }) => {
    if (!promptLimit) return [];
    const { max, unit } = promptLimit;
    const used = promptLength(submitted(id), unit);
    return [{ id, max, used, unit, ratio: used / max }];
  });
  // Different providers can measure the same prompt in different units.
  const [strictest] = known.sort((a, b) => b.ratio - a.ratio || a.max - b.max);
  const format = (value: number) => value.toLocaleString('en-US');
  if (!strictest) return { text: `${format(count)} characters`, over: false, warning: false };
  const { id, max, used, unit, ratio } = strictest;
  const over = used > max;
  const warning = ratio >= 0.9;
  const units = unit === 'double-han' ? 'units (Han characters count twice)'
    : unit === 'utf16' ? 'UTF-16 units' : 'characters';
  const text = [
    models.length > 1 && id,
    known.length < models.length && 'Some limits unknown',
    unit && used !== count && `${format(count)} characters`,
    `${format(used)} / ${format(max)} ${units}`,
    over ? `${format(used - max)} over limit` : warning && `${format(max - used)} remaining`
  ].filter(Boolean).join(' · ');
  return { text, over, warning };
}

function GenerateView({
  form,
  setForm,
  models,
  selectedModel,
  busy,
  onSubmit,
  onClear,
  onSyncModels,
  onUploadReferences,
  notify,
  onUploadFrame
}: {
  form: GenerateForm;
  setForm: React.Dispatch<React.SetStateAction<GenerateForm>>;
  models: VideoModel[];
  selectedModel?: VideoModel;
  busy: boolean;
  onSubmit: () => void;
  onClear: () => void;
  onSyncModels: () => void;
  onUploadReferences: (files: File[]) => void;
  notify: (message: string) => void;
  onUploadFrame: (file: File, frame: 'firstFrame' | 'lastFrame') => void;
}) {
  const frameTypes = selectedModel?.supported_frame_images || [];
  const supportsFirst = frameTypes.includes('first_frame');
  const supportsLast = frameTypes.includes('last_frame');
  const selectedBatchModels = form.batchModels.filter(Boolean).slice(0, 3);
  const isExtension = form.mode === 'extend';
  const batch = models.filter(model => selectedBatchModels.includes(model.id));
  const targets = form.batchMode ? batch : selectedModel ? [selectedModel] : [];
  const supportsSeed = targets.some(model => model.seed);
  const invalidSeed = supportsSeed && !validSeed(form.seed);
  const usage = promptUsage(form, targets);
  const audio = form.mode === 'references' ? form.audioReferences : [];
  const limits = targets.flatMap(model => model.audioLimits ? [model.audioLimits] : []);
  const audioLimit = limits.length && limits.length === targets.length ? {
    count: Math.min(...limits.map(l => l.count)),
    min: Math.max(...limits.map(l => l.min)),
    total: Math.min(...limits.map(l => l.total)),
    imageRequired: limits.some(l => l.imageRequired)
  } : undefined;
  const audioIssue = audioError(audio, form.references, audioLimit);
  const limit = targets.length ? Math.min(...targets.map(model => model.referenceLimit || 0)) : 0;
  const incompatible = targets.find(model => !modelSupportsMode(model, form.mode));
  const canReference = !!selectedModel?.referenceLimit && (limit > 0 || form.mode === 'references');
  const missingMedia = (form.mode === 'image' && !form.firstFrame)
    || (form.mode === 'start_end' && (!form.firstFrame || !form.lastFrame))
    || (form.mode === 'references' && !form.references.length && !audio.length);
  const tooMany = form.mode === 'references' && form.references.length > limit;
  const capabilityModels = selectedModel ? [selectedModel] : [];
  const durations = intersectModelValues(capabilityModels, 'supported_durations').map(String);
  const resolutions = intersectModelValues(capabilityModels, 'supported_resolutions');
  const aspects = intersectModelValues(capabilityModels, 'supported_aspect_ratios');
  const sizes = filterSizesForSettings(intersectModelValues(capabilityModels, 'supported_sizes'), form.aspectRatio, form.resolution);
  const estimate = estimateVideoCost(selectedModel, form);
  const batchEstimate = estimateBatchCost(models, form, selectedBatchModels);

  return (
    <section className="workspace">
      <div className="panel generate-panel">
        <div className="panel-toolbar">
          <h2>Prompt</h2>
          <button className="secondary" onClick={onClear} disabled={busy}>
            Clear
          </button>
        </div>

        <label>
          Model
          <select value={form.model} disabled={busy || isExtension} onChange={event => {
            const id = event.target.value;
            const model = models.find(item => item.id === id);
            const mode = modelSupportsMode(model, form.mode) ? form.mode : 'text';
            if (mode !== form.mode) notify('This model does not support the selected mode. Switched to Text. Your images are still in the previous mode.');
            setForm(current => ({ ...current, model: id, mode, batchModels: current.batchMode ? current.batchModels : [id] }));
          }}>
            <option value="">Select a model</option>
            {models.map((model) => <option key={model.id} value={model.id}>{model.id}</option>)}
          </select>
        </label>

        {isExtension && form.sourceJobId ? (
          <ExtensionPreview id={form.sourceJobId} />
        ) : (
          <div className="mode-tabs" role="group" aria-label="Generation mode">
            <button aria-pressed={form.mode === 'text'} onClick={() => setForm(current => ({ ...current, mode: 'text' }))}>Text</button>
            {supportsFirst && <button aria-pressed={form.mode === 'image'} onClick={() => setForm(current => ({ ...current, mode: 'image' }))}>First frame</button>}
            {supportsFirst && supportsLast && <button aria-pressed={form.mode === 'start_end'} onClick={() => setForm(current => ({ ...current, mode: 'start_end' }))}>Start + End</button>}
            {canReference && <button aria-pressed={form.mode === 'references'} onClick={() => setForm(current => ({ ...current, mode: 'references' }))}>References</button>}
          </div>
        )}

        {models.length === 0 && (
          <button className="secondary" onClick={onSyncModels} disabled={busy}>
            <RefreshCcw size={17} />
            Sync Video Models
          </button>
        )}

        {!isExtension && <div className="batch-box">
          <label className="toggle">
            <input
              type="checkbox"
              checked={form.batchMode}
              onChange={(event) => setForm((current) => ({
                ...current,
                batchMode: event.target.checked,
                batchModels: current.batchModels.length ? current.batchModels : current.model ? [current.model] : []
              }))}
            />
            Batch across multiple models
          </label>

          {form.batchMode && (
            <>
              <div className="batch-toolbar">
                <strong>{selectedBatchModels.length}/3 models</strong>
                <label>
                  Videos per model
                  <input
                    type="number"
                    min="1"
                    max="3"
                    value={form.videosPerModel}
                    onChange={(event) => setForm((current) => ({ ...current, videosPerModel: clampNumber(Number(event.target.value), 1, 3) }))}
                  />
                </label>
              </div>
              <div className="batch-model-list">
                {models.map((model) => {
                  const checked = form.batchModels.includes(model.id);
                  const compatible = modelSupportsMode(model, form.mode);
                  const disabled = !checked && (!compatible || selectedBatchModels.length >= 3);
                  return (
                    <label className={`batch-model-row ${disabled ? 'disabled' : ''}`} key={model.id}>
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={disabled}
                        onChange={(event) => setForm((current) => {
                          const nextModels = event.target.checked
                            ? [...current.batchModels, model.id].slice(0, 3)
                            : current.batchModels.filter((id) => id !== model.id);
                          return {
                            ...current,
                            batchModels: nextModels,
                            model: current.model || nextModels[0] || ''
                          };
                        })}
                      />
                      <span>{model.id}{compatible ? '' : ' - unsupported mode'}</span>
                    </label>
                  );
                })}
              </div>
            </>
          )}
        </div>}

        {incompatible && <div className="error">{incompatible.id} cannot use this mode. Change the selection before generating.</div>}
        {form.mode === 'references' && !!selectedModel?.referenceLimit && (
          <ReferenceImages images={form.references} limit={limit} disabled={busy}
            onChange={references => {
              if (references.length < form.references.length) notify('Image numbers may have changed. Check your prompt before generating.');
              setForm(current => ({
                ...current, references,
                audioReferences: current.audioReferences.map(clip =>
                  clip.imageId && !references.some(image => image.id === clip.imageId)
                    ? { ...clip, imageId: undefined } : clip)
              }));
            }}
            onUpload={files => {
              if (files.length + form.references.length > limit) return notify(`Select up to ${limit} reference images for these models.`);
              onUploadReferences(files);
            }}
          />
        )}
        {form.mode === 'references' && (audioLimit || audio.length > 0) && (
          <AudioReferences clips={audio} images={form.references} limits={audioLimit} disabled={busy}
            onChange={audioReferences => {
              if (audioReferences.length < audio.length) notify('Audio numbers may have changed. Check your prompt.');
              setForm(current => ({ ...current, audioReferences }));
            }} />
        )}
        {audioIssue && <p className="cost-warning" role="status">{audioIssue}</p>}
        {audio.length > 0 && (
          <details className="audio-guidance">
            <summary>Instructions added to your prompt</summary>
            {targets.map(model => <div key={model.id}>
              {targets.length > 1 && <strong>{model.id}</strong>}
              <p>{referencePrompt(model.id, '', form.references, audio).trim()}</p>
            </div>)}
          </details>
        )}
        {tooMany && !incompatible && <div className="error">Remove images to fit the limit of {limit}.</div>}

        <label>
          Prompt
          <textarea
            aria-describedby="prompt-count"
            aria-invalid={usage.over}
            rows={8}
            value={form.prompt}
            onChange={(event) => setForm((current) => ({ ...current, prompt: event.target.value }))}
            placeholder="A cinematic shot of a golden retriever running across a beach at sunset."
          />
          <span id="prompt-count" role="status" className={usage.over ? 'over' : usage.warning ? 'near' : ''}>
            {usage.text}
          </span>
        </label>

        {(form.mode === 'image' || form.mode === 'start_end') && (
          <div className="frame-grid">
            <FrameUpload
              label="First frame"
              disabled={busy}
              asset={form.firstFrame}
              onChange={(file) => onUploadFrame(file, 'firstFrame')}
            />
            {form.mode === 'start_end' && (
              <FrameUpload
                label="Last frame"
                disabled={busy}
                asset={form.lastFrame}
                onChange={(file) => onUploadFrame(file, 'lastFrame')}
              />
            )}
          </div>
        )}
      </div>

      <div className="panel controls-panel">
        <h2>Controls</h2>
        <div className="field-grid">
          <SmartInput label="Duration" value={form.duration} options={durations} onChange={(value) => setForm((current) => ({ ...current, duration: value }))} />
          <SmartInput label="Resolution" value={form.resolution} options={resolutions} onChange={(value) => setForm((current) => ({ ...current, resolution: value, size: sizeMatchesSettings(current.size, current.aspectRatio, value) ? current.size : '' }))} />
          {!isExtension && (<>
            <SmartInput label="Aspect" value={form.aspectRatio} options={aspects} onChange={(value) => setForm((current) => ({ ...current, aspectRatio: value, size: sizeMatchesSettings(current.size, value, current.resolution) ? current.size : '' }))} />
            <SmartInput label="Size" value={form.size} options={sizes} onChange={(value) => setForm((current) => ({ ...current, size: value }))} />
          </>)}
        </div>
        {form.batchMode && (
          <p className="control-note">Batch estimates show each model's effective settings when a selected value is not supported by every model.</p>
        )}

        <div className="seed-control">
          <label htmlFor="generation-seed">Seed</label>
          <div className="seed-inputs">
            <input id="generation-seed" inputMode="numeric" value={form.seed}
              disabled={busy || !supportsSeed} aria-invalid={invalidSeed} aria-describedby="seed-help"
              onChange={event => setForm({ ...form, seed: event.target.value })} />
            <button className="secondary" disabled={busy || !supportsSeed}
              title="Generate a new seed" aria-label="Generate a new seed"
              onClick={() => setForm({ ...form, seed: String(randomSeed(Number(form.seed))) })}>
              <RefreshCcw size={16} />
            </button>
            <button className="secondary" disabled={busy || !supportsSeed}
              aria-label="Lock seed" aria-pressed={form.seedLocked}
              title={form.seedLocked ? 'Unlock seed' : 'Lock seed'}
              onClick={() => setForm({ ...form, seedLocked: !form.seedLocked })}>
              {form.seedLocked ? <Lock size={16} /> : <LockOpen size={16} />}
              {form.seedLocked ? 'Locked' : 'Lock'}
            </button>
          </div>
          <p id="seed-help" className="control-note">
            {invalidSeed ? `Enter a whole number from 0 to ${MAX_SEED.toLocaleString()}.`
              : !supportsSeed ? 'Choose a model with seed support to use this seed.'
              : form.seedLocked ? 'Keeps this seed for every take.'
              : form.batchMode ? 'First take per model uses this seed. Additional takes get new seeds.'
              : 'A new seed is generated after submission.'}
            {supportsSeed && targets.some(model => !model.seed) && ' Models without seed support skip it.'}
          </p>
        </div>

        <label className="toggle">
          <input
            type="checkbox"
            checked={!!audio.length || form.generateAudio}
            disabled={!!audio.length || !selectedModel?.generate_audio}
            onChange={(event) => setForm((current) => ({ ...current, generateAudio: event.target.checked }))}
          />
          Generate audio
        </label>

        <ModelCapability model={selectedModel} />

        {form.batchMode
          ? <BatchCostEstimatePanel estimate={batchEstimate} />
          : <CostEstimatePanel estimate={estimate} duration={form.duration} />}

        {(isExtension || form.mode === 'references') && <p className="note">Input media charges may apply in addition to this estimate.</p>}
        <button className="primary submit" onClick={onSubmit} disabled={busy || !!incompatible || tooMany || !!audioIssue || usage.over || invalidSeed || missingMedia || !form.prompt.trim() || (!form.batchMode && !form.model) || (form.batchMode && selectedBatchModels.length === 0)}>
          <Wand2 size={18} />
          {form.batchMode ? `Generate ${batchEstimate.totalJobs} Videos` : 'Generate Video'}
        </button>
      </div>
    </section>
  );
}

function JobsView({
  jobs,
  selectedCompare,
  onPoll,
  onPollActive,
  onDownload,
  models,
  onContinue,
  onDuplicate,
  onToggleCompare
}: {
  jobs: Job[];
  selectedCompare: string[];
  onPoll: (id: string) => void;
  onPollActive: () => void;
  onDownload: (id: string) => void;
  models: VideoModel[];
  onContinue: (job: Job) => void;
  onDuplicate: (job: Job, lockSeed?: boolean) => void;
  onToggleCompare: (id: string) => void;
}) {
  return (
    <>
      <div className="toolbar">
        <button className="primary" onClick={onPollActive}>
          <RefreshCcw size={17} />
          Poll Active Jobs
        </button>
      </div>
      <section className="job-list">
        {jobs.map((job) => (
          <JobCard
            key={job.id}
            job={job}
            selected={selectedCompare.includes(job.id)}
            onPoll={onPoll}
            onDownload={onDownload}
            models={models}
            onContinue={onContinue}
            onDuplicate={onDuplicate}
            onToggleCompare={onToggleCompare}
          />
        ))}
        {jobs.length === 0 && <EmptyState icon={<Play size={28} />} title="No jobs yet" text="Submit a generation to start tracking jobs." />}
      </section>
    </>
  );
}

function GalleryView({
  jobs,
  selectedCompare,
  onDownload,
  models,
  onContinue,
  onDuplicate,
  onToggleCompare
}: {
  jobs: Job[];
  selectedCompare: string[];
  onDownload: (id: string) => void;
  models: VideoModel[];
  onContinue: (job: Job) => void;
  onDuplicate: (job: Job, lockSeed?: boolean) => void;
  onToggleCompare: (id: string) => void;
}) {
  return (
    <section className="gallery-grid">
      {jobs.map((job) => (
        <JobCard
          key={job.id}
          job={job}
          selected={selectedCompare.includes(job.id)}
          compact
          onPoll={() => undefined}
          onDownload={onDownload}
          models={models}
          onContinue={onContinue}
          onDuplicate={onDuplicate}
          onToggleCompare={onToggleCompare}
        />
      ))}
      {jobs.length === 0 && <EmptyState icon={<GalleryHorizontal size={28} />} title="No completed videos" text="Completed jobs will appear here." />}
    </section>
  );
}

function ModelsView({ models, busy, onSyncModels }: { models: VideoModel[]; busy: boolean; onSyncModels: () => void }) {
  const [query, setQuery] = React.useState('');
  const [filter, setFilter] = React.useState('all');
  const visible = models.filter((model) => {
    const haystack = `${model.id} ${model.name || ''}`.toLowerCase();
    if (!haystack.includes(query.toLowerCase())) return false;
    if (filter === 'image') return (model.supported_frame_images || []).includes('first_frame');
    if (filter === 'start_end') {
      const frames = model.supported_frame_images || [];
      return frames.includes('first_frame') && frames.includes('last_frame');
    }
    if (filter === 'references') return !!model.referenceLimit;
    if (filter === 'audio-input') return !!model.audioLimits;
    if (filter === 'audio') return Boolean(model.generate_audio);
    if (filter === 'vertical') return (model.supported_aspect_ratios || []).includes('9:16');
    return true;
  });

  return (
    <section>
      <div className="toolbar">
        <div className="search">
          <Search size={16} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search models" />
        </div>
        <select value={filter} onChange={(event) => setFilter(event.target.value)}>
          <option value="all">All</option>
          <option value="image">Image-to-video</option>
          <option value="start_end">Start + end</option>
          <option value="references">Reference images</option>
          <option value="audio">Audio output</option>
          <option value="audio-input">Audio references</option>
          <option value="vertical">9:16</option>
        </select>
        <button className="primary" onClick={onSyncModels} disabled={busy}>
          <RefreshCcw size={17} />
          Sync
        </button>
      </div>

      <div className="model-grid">
        {visible.map((model) => (
          <article className="model-card" key={model.id}>
            <h2>{model.name || model.id}</h2>
            <code>{model.id}</code>
            <ModelCapability model={model} catalog />
            {!!model.supported_sizes?.length && (
              <details className="model-sizes">
                <summary>Frame sizes ({model.supported_sizes.length})</summary>
                <div className="capabilities">
                  {model.supported_sizes.map(size => <span key={size}>{size}</span>)}
                </div>
              </details>
            )}
          </article>
        ))}
      </div>
      {visible.length === 0 && <EmptyState icon={<LayoutGrid size={28} />} title="No models" text="Sync models after saving your OpenRouter API key." />}
    </section>
  );
}

function SettingsView({
  settings,
  setSettings,
  setMessage
}: {
  settings: SettingsState;
  setSettings: React.Dispatch<React.SetStateAction<SettingsState | null>>;
  setMessage: (message: string) => void;
}) {
  const [local, setLocal] = React.useState(settings);

  async function save() {
    try {
      const updated = await api.request<SettingsState>('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify(local)
      });
      setSettings(updated);
      setMessage('Settings saved.');
    } catch (error) {
      setMessage(getError(error));
    }
  }

  async function testKey() {
    try {
      const result = await api.request<{ ok: boolean; count: number }>('/api/settings/test', {
        method: 'POST',
        body: JSON.stringify({ apiKey: local.apiKey })
      });
      setMessage(`OpenRouter key works. Found ${result.count} video models.`);
    } catch (error) {
      setMessage(getError(error));
    }
  }

  return (
    <section className="settings-grid">
      <div className="panel">
        <h2>OpenRouter</h2>
        <label>
          API key
          <input
            type="password"
            value={local.apiKey}
            onChange={(event) => setLocal((current) => ({ ...current, apiKey: event.target.value }))}
            placeholder="sk-or-v1-..."
          />
        </label>
        <div className="actions">
          <button className="primary" onClick={save}>
            <KeyRound size={17} />
            Save
          </button>
          <button className="secondary" onClick={testKey}>
            <RefreshCcw size={17} />
            Test
          </button>
          <button className="secondary" onClick={() => setLocal((current) => ({ ...current, apiKey: '' }))}>
            Clear
          </button>
        </div>
      </div>

      <div className="panel">
        <h2>Local Files</h2>
        <label>
          Output directory
          <input value={local.outputDir} onChange={(event) => setLocal((current) => ({ ...current, outputDir: event.target.value }))} />
        </label>
        <div className="field-grid">
          <label>
            Poll interval
            <input
              type="number"
              min="10"
              value={local.pollIntervalSeconds}
              onChange={(event) => setLocal((current) => ({ ...current, pollIntervalSeconds: Number(event.target.value) }))}
            />
          </label>
          <label>
            Timeout
            <input
              type="number"
              min="5"
              value={local.timeoutMinutes}
              onChange={(event) => setLocal((current) => ({ ...current, timeoutMinutes: Number(event.target.value) }))}
            />
          </label>
        </div>
        <label className="toggle">
          <input
            type="checkbox"
            checked={local.requireExpensiveConfirmation}
            onChange={(event) => setLocal((current) => ({ ...current, requireExpensiveConfirmation: event.target.checked }))}
          />
          Confirm expensive generations
        </label>
        <p className="note">This app is designed for local use. Do not host it publicly with your API key saved.</p>
      </div>
    </section>
  );
}

function JobCard({
  job,
  selected,
  compact = false,
  onPoll,
  onDownload,
  models,
  onContinue,
  onDuplicate,
  onToggleCompare
}: {
  job: Job;
  selected: boolean;
  compact?: boolean;
  onPoll: (id: string) => void;
  onDownload: (id: string) => void;
  models: VideoModel[];
  onContinue: (job: Job) => void;
  onDuplicate: (job: Job, lockSeed?: boolean) => void;
  onToggleCompare: (id: string) => void;
}) {
  const model = models.find(item => item.id === job.model);
  const seed = typeof job.payload.seed === 'number' ? job.payload.seed : undefined;
  return (
    <article className={`job-card ${compact ? 'compact' : ''}`}>
      <div className="video-frame">
        {job.contentUrl ? (
          <video src={job.contentUrl} controls />
        ) : (
          <div className="video-placeholder">
            <Film size={28} />
            <span>{job.status}</span>
          </div>
        )}
      </div>
      <div className="job-body">
        <div className="job-title">
          <div>
            <strong>{job.model}</strong>
            <span>{job.batchId ? `Batch ${job.batchId} / #${job.batchIndex}` : new Date(job.createdAt).toLocaleString()}</span>
          </div>
          <StatusBadge status={job.status} />
        </div>
        <JobPrompt prompt={job.prompt} />
        {(model?.seed || seed !== undefined) && (
          <div className="metadata-row job-seed">
            <span>Seed <strong>{seed ?? 'Not recorded'}</strong></span>
            {seed !== undefined && (
              <button className="secondary" title="Load settings and lock this seed"
                onClick={() => onDuplicate(job, true)}><Lock size={14} />Reuse seed</button>
            )}
          </div>
        )}
        {!!job.payload.audioReferences?.length && <p className="note">
          {job.payload.audioReferences.map((clip, i) => `Audio ${i + 1} · ${clip.character || clip.purpose}`).join(' / ')}
        </p>}
        {!!job.payload.references?.length && <div className="job-references">
          {job.payload.references.map((ref, i) => (
            <span key={ref.id}><img loading="lazy" src={`/api/assets/${ref.id}/content`} alt={ref.name} />{i + 1} · {ref.role}</span>
          ))}
        </div>}
        {typeof job.result?.usage === 'object' && job.result?.usage && (
          <div className="metadata-row">
            <span>Actual cost</span>
            <strong>{formatCost((job.result.usage as { cost?: number }).cost)}</strong>
          </div>
        )}
        {job.error && <div className="error">{job.error}</div>}
        {job.localVideoPath && <code className="path">{job.localVideoPath}</code>}
        <div className="actions">
          {!['completed', 'failed', 'draft'].includes(job.status) && (
            <button className="secondary" onClick={() => onPoll(job.id)} title="Poll job">
              <RefreshCcw size={16} />
              Poll
            </button>
          )}
          {job.status === 'completed' && (
            <button className="secondary" onClick={() => onDownload(job.id)} title="Download video">
              <Download size={16} />
              Save
            </button>
          )}
          {job.status === 'completed' && (
            <button className={selected ? 'primary' : 'secondary'} onClick={() => onToggleCompare(job.id)} title="Compare video">
              <SplitSquareHorizontal size={16} />
              Compare
            </button>
          )}
          {job.status === 'completed' && continuationModes(job, model).length > 0 && (
            <button className="secondary" onClick={() => onContinue(job)}><Film size={16} />Continue Scene</button>
          )}
          <button className="secondary" onClick={() => onDuplicate(job)} title="Duplicate settings">
            <Wand2 size={16} />
            Use
          </button>
        </div>
      </div>
    </article>
  );
}

function CompareTray({ jobs, onClose }: { jobs: Job[]; onClose: () => void }) {
  return (
    <section className="compare-tray">
      <div className="compare-header">
        <strong>Compare</strong>
        <button className="secondary" onClick={onClose}>Close</button>
      </div>
      <div className="compare-grid" style={{ gridTemplateColumns: `repeat(${jobs.length}, minmax(220px, 1fr))` }}>
        {jobs.map((job) => (
          <div className="compare-item" key={job.id}>
            {job.contentUrl ? <video src={job.contentUrl} controls /> : <div className="video-placeholder">No local file</div>}
            <strong>{job.model}</strong>
            <JobPrompt prompt={job.prompt} />
          </div>
        ))}
      </div>
    </section>
  );
}

function FrameUpload({ label, disabled, asset, onChange }: { disabled: boolean; label: string; asset?: Asset; onChange: (file: File) => void }) {
  return (
    <label className="frame-upload">
      <input
        type="file" disabled={disabled}
        accept="image/png,image/jpeg,image/webp"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void onChange(file);
        }}
      />
      {asset ? <img src={`/api/assets/${asset.id}/content`} alt={asset.name} /> : <Upload size={22} />}
      <strong>{label}</strong>
      <span>{asset?.name || 'Upload PNG, JPEG, or WebP'}</span>
    </label>
  );
}

function SmartInput({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (value: string) => void }) {
  return (
    <label>
      {label}
      {options.length > 0 ? (
        <select value={value} onChange={(event) => onChange(event.target.value)}>
          <option value="">Auto</option>
          {options.map((option) => <option key={option} value={option}>{label === 'Duration' && option === '-1' ? 'Automatic length' : option}</option>)}
        </select>
      ) : (
        <input value={value} onChange={(event) => onChange(event.target.value)} placeholder="Auto" />
      )}
    </label>
  );
}

function durationRanges(durations: number[]) {
  const sorted = [...new Set(durations)].sort((a, b) => a - b);
  const labels: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const start = sorted[i];
    if (start === -1) {
      labels.push('Auto length');
      continue;
    }
    while (sorted[i + 1] === sorted[i] + 1) i++;
    labels.push(start === sorted[i] ? `${start}s` : `${start}–${sorted[i]}s`);
  }
  return labels;
}

function ModelCapability({ model, catalog = false }: { model?: VideoModel; catalog?: boolean }) {
  if (!model) return <div className="capabilities">Select a model to see capabilities.</div>;
  const chips = [
    ...(catalog ? durationRanges(model.supported_durations || [])
      : (model.supported_durations || []).map(duration => duration === -1 ? 'Automatic length' : `${duration}s`)),
    ...(model.supported_resolutions || []),
    ...(catalog ? [] : model.supported_sizes || []),
    ...(model.supported_aspect_ratios || []),
    ...(model.supported_frame_images || []).map(frame => catalog ? frame.replaceAll('_', ' ') : frame),
    model.referenceLimit ? 'references' : '',
    model.audioLimits ? 'audio refs' : '',
    model.canExtend ? 'extend' : '',
    model.generate_audio ? 'audio' : '',
    model.seed ? 'seed' : ''
  ].filter(Boolean);

  return (
    <div className="capabilities">
      {chips.length > 0 ? chips.map((chip) => <span key={chip}>{chip}</span>) : <span>{catalog ? 'Dynamic' : 'dynamic metadata'}</span>}
    </div>
  );
}

function CostEstimatePanel({ estimate, duration }: { estimate: CostEstimate; duration: string }) {
  const tokens = estimate.sku?.startsWith('video_tokens');
  const hasCost = typeof estimate.cost === 'number';

  return (
    <div className={`cost-panel ${estimate.confidence}`}>
      <div className="cost-panel-header">
        <span>Estimated Cost</span>
        <strong>{hasCost ? formatEstimate(estimate.cost, estimate.minCost) : 'Unavailable'}</strong>
      </div>
      <p>{estimate.reason}</p>
      {hasCost && (
        <div className="cost-details">
          <span>SKU</span>
          <code>{estimate.sku}</code>
          <span>{tokens ? 'Per million tokens' : 'Unit price'}</span>
          <strong>{formatCost(tokens ? estimate.unitPrice! * 1_000_000 : estimate.unitPrice)}</strong>
          <span>{tokens ? 'Video tokens' : 'Billable units'}</span>
          <strong>{estimate.minTokens && `${formatNumber(estimate.minTokens)}–`}{formatNumber(estimate.multiplier)}{estimate.sku?.includes('second') ? ' sec' : ''}</strong>
        </div>
      )}
      {!duration && hasCost && estimate.sku?.includes('second') && (
        <p className="cost-warning">Choose a duration for a more precise estimate.</p>
      )}
      {estimate.pricingEntries.length > 0 && (
        <details>
          <summary>Pricing metadata</summary>
          <div className="pricing-list">
            {estimate.pricingEntries.map(([key, value]) => (
              <React.Fragment key={key}>
                <code>{key}</code>
                <span>{value}</span>
              </React.Fragment>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

function BatchCostEstimatePanel({ estimate }: { estimate: BatchCostEstimate }) {
  const hasTotal = typeof estimate.totalCost === 'number';

  return (
    <div className={`cost-panel ${estimate.unknownCount ? 'medium' : 'high'}`}>
      <div className="cost-panel-header">
        <span>Estimated Batch Cost</span>
        <strong>{hasTotal ? formatEstimate(estimate.totalCost, estimate.minTotalCost) : 'Partial'}</strong>
      </div>
      <p>
        {estimate.totalJobs} job{estimate.totalJobs === 1 ? '' : 's'} across {estimate.rows.length} model{estimate.rows.length === 1 ? '' : 's'}.
        {estimate.unknownCount ? ` ${estimate.unknownCount} model estimate${estimate.unknownCount === 1 ? ' is' : 's are'} unavailable.` : ''}
      </p>
      <div className="batch-cost-list">
        {estimate.rows.map((row) => (
          <React.Fragment key={row.modelId}>
            <code>{row.modelId}</code>
            <span>{row.videos} x {typeof row.estimate.cost === 'number' ? formatEstimate(row.estimate.cost, row.estimate.minCost) : 'unknown'}</span>
            <small>{formatEffectiveSettings(row)}</small>
            <small>{row.estimate.sku || row.estimate.reason}</small>
          </React.Fragment>
        ))}
      </div>
      {estimate.hasSettingAdjustments && (
        <p className="cost-warning">Some models cannot use the selected settings, so the closest supported settings shown above will be submitted for those models.</p>
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  return <span className={`status ${status}`}>{status}</span>;
}

function TabButton({ icon, active, onClick, children }: { icon: React.ReactNode; active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button className={active ? 'active' : ''} onClick={onClick}>
      {icon}
      {children}
    </button>
  );
}

function EmptyState({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return (
    <div className="empty-state">
      {icon}
      <strong>{title}</strong>
      <span>{text}</span>
    </div>
  );
}

function restoreAudio(job: Job, images: Reference[]) {
  return (job.payload.audioReferences || []).map(clip => ({
    ...clip, seconds: undefined,
    imageId: images.some(image => image.id === clip.imageId) ? clip.imageId : undefined
  }));
}

function formFromJob(job: Job): GenerateForm {
  const data = job.payload;
  function frame(type: string) {
    const item = data.frameImages?.find(frame => frame.frameType === type);
    return item && { id: item.assetId, name: item.name };
  }
  return {
    ...createDefaultGenerateForm(job.model, String(data.seed ?? randomSeed())),
    mode: normalizeMode(job.mode),
    prompt: job.prompt,
    duration: String(data.duration || ''),
    resolution: String(data.resolution || ''),
    aspectRatio: String(data.aspect_ratio || ''),
    size: String(data.size || ''),
    generateAudio: Boolean(data.generate_audio),
    references: data.references || [],
    audioReferences: restoreAudio(job, data.references || []),
    firstFrame: frame('first_frame'),
    lastFrame: frame('last_frame'),
    sourceJobId: data.sourceJobId
  };
}

async function uploadImage(file: File, kind: string): Promise<Asset> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Choose a PNG, JPEG or WebP image.');
  if (file.size > 18 * 1024 * 1024) throw new Error('Choose an image under 18 MB.');
  const dataUrl = await fileToDataUrl(file);
  return api.request<Asset>('/api/assets/upload', {
    method: 'POST',
    body: JSON.stringify({ kind, name: file.name, mimeType: file.type, dataUrl })
  });
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function buildFrameImages(form: GenerateForm) {
  const frameImages = [];
  if (form.mode === 'image' || form.mode === 'start_end') {
    if (!form.firstFrame) throw new Error('Upload a first frame image.');
    frameImages.push({ assetId: form.firstFrame.id, frameType: 'first_frame' });
  }
  if (form.mode === 'start_end') {
    if (!form.lastFrame) throw new Error('Upload a last frame image.');
    frameImages.push({ assetId: form.lastFrame.id, frameType: 'last_frame' });
  }
  return frameImages;
}

function getError(error: unknown) {
  return error instanceof Error ? error.message : 'Unexpected error';
}

function normalizeMode(mode: string): GenerateForm['mode'] {
  if (mode === 'references' || mode === 'extend') return mode;
  if (mode === 'image' || mode === 'image_to_video') return 'image';
  if (mode === 'start_end' || mode === 'start_end_frame') return 'start_end';
  return 'text';
}

function activeStatus(status: string) {
  return ['submitting', 'queued', 'processing', 'pending', 'in_progress'].includes(status);
}

function formatEstimate(cost: number | undefined, min?: number) {
  return min === undefined ? formatCost(cost) : `${formatCost(min)}–${formatCost(cost)}`;
}

function formatCost(cost: number | undefined) {
  if (typeof cost !== 'number') return 'unknown';
  return new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 4 }).format(cost);
}

function formatNumber(value: number | undefined) {
  if (typeof value !== 'number') return 'unknown';
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value);
}

function clampNumber(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function formatEffectiveSettings(row: BatchCostEstimate['rows'][number]) {
  const parts = [
    settingLabel('duration', row.effectiveDuration === '-1' ? 'Auto' : row.effectiveDuration ? `${row.effectiveDuration}s` : '', row.durationAdjusted),
    settingLabel('resolution', row.effectiveResolution, row.resolutionAdjusted),
    settingLabel('aspect', row.effectiveAspectRatio, row.aspectRatioAdjusted),
    settingLabel('size', row.effectiveSize, row.sizeAdjusted)
  ].filter(Boolean);
  return parts.join(' · ');
}

function settingLabel(label: string, value: string, adjusted: boolean) {
  if (!value) return '';
  return adjusted ? `${label}: uses ${value}` : `${label}: ${value}`;
}

function modelSupportsMode(model: VideoModel | undefined, mode: GenerateForm['mode']) {
  if (!model) return false;
  if (mode === 'references') return !!model.referenceLimit;
  if (mode === 'extend') return !!model.canExtend;
  if (mode === 'text') return true;
  const frames = model.supported_frame_images || [];
  if (mode === 'image') return frames.includes('first_frame');
  if (mode === 'start_end') return frames.includes('first_frame') && frames.includes('last_frame');
  return true;
}

function sanitizeFormForCapabilities(form: GenerateForm, models: VideoModel[]) {
  const selectedModels = form.batchMode
    ? form.batchModels.slice(0, 3).map((id) => models.find((model) => model.id === id)).filter(Boolean) as VideoModel[]
    : form.model
      ? models.filter((model) => model.id === form.model)
      : [];

  if (selectedModels.length === 0) return form;

  const durations = intersectModelValues(selectedModels, 'supported_durations').map(String);
  const resolutions = intersectModelValues(selectedModels, 'supported_resolutions');
  const aspects = intersectModelValues(selectedModels, 'supported_aspect_ratios');
  const sizes = filterSizesForSettings(intersectModelValues(selectedModels, 'supported_sizes'), form.aspectRatio, form.resolution);

  const next = {
    ...form,
    batchModels: form.batchModels.slice(0, 3)
  };

  if (durations.length && !durations.includes(next.duration)) next.duration = durations[0];
  if (resolutions.length && !resolutions.includes(next.resolution)) next.resolution = resolutions[0];
  if (sizes.length && next.size && !sizes.includes(next.size)) next.size = '';
  if (aspects.length && !aspects.includes(next.aspectRatio)) next.aspectRatio = aspects[0];
  if (next.size && !sizeMatchesSettings(next.size, next.aspectRatio, next.resolution)) next.size = '';
  if (!selectedModels.some((model) => model.generate_audio)) next.generateAudio = false;

  return shallowEqualForm(form, next) ? form : next;
}

function intersectModelValues(modelList: VideoModel[], key: 'supported_durations' | 'supported_resolutions' | 'supported_sizes' | 'supported_aspect_ratios') {
  if (modelList.length === 0) return [];
  const valueSets = modelList
    .map((model) => model[key] || [])
    .filter((values) => values.length > 0)
    .map((values) => new Set(values.map(String)));

  if (valueSets.length === 0) return [];

  const [firstSet, ...rest] = valueSets;
  return [...firstSet]
    .filter((value) => rest.every((set) => set.has(value)))
    .sort((a, b) => numericAwareSort(a, b));
}

function numericAwareSort(a: string, b: string) {
  const numericA = Number.parseFloat(a);
  const numericB = Number.parseFloat(b);
  if (Number.isFinite(numericA) && Number.isFinite(numericB) && numericA !== numericB) {
    return numericA - numericB;
  }
  return a.localeCompare(b);
}

function shallowEqualForm(a: GenerateForm, b: GenerateForm) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function estimateBatchCost(models: VideoModel[], form: GenerateForm, selectedModelIds: string[]): BatchCostEstimate {
  const videos = clampNumber(form.videosPerModel, 1, 3);
  const rows = selectedModelIds.slice(0, 3).map((modelId) => {
    const model = models.find((item) => item.id === modelId);
    const effectiveDuration = getEffectiveModelValue(model, 'supported_durations', form.duration);
    const effectiveResolution = getEffectiveModelValue(model, 'supported_resolutions', form.resolution);
    const effectiveAspectRatio = getEffectiveModelValue(model, 'supported_aspect_ratios', form.aspectRatio);
    const effectiveSize = getEffectiveSize(model, form.size, effectiveAspectRatio, effectiveResolution);
    const effectiveForm = {
      ...form,
      model: modelId,
      duration: effectiveDuration,
      resolution: effectiveResolution,
      aspectRatio: effectiveAspectRatio,
      size: effectiveSize
    };
    return {
      modelId,
      videos,
      effectiveDuration,
      effectiveResolution,
      effectiveAspectRatio,
      effectiveSize,
      durationAdjusted: valueAdjusted(form.duration, effectiveDuration),
      resolutionAdjusted: valueAdjusted(form.resolution, effectiveResolution),
      aspectRatioAdjusted: valueAdjusted(form.aspectRatio, effectiveAspectRatio),
      sizeAdjusted: valueAdjusted(form.size, effectiveSize),
      estimate: estimateVideoCost(model, effectiveForm)
    };
  });
  const knownRows = rows.filter((row) => typeof row.estimate.cost === 'number');
  const totalCost = knownRows.length === rows.length
    ? rows.reduce((total, row) => total + (row.estimate.cost || 0) * row.videos, 0)
    : undefined;

  return {
    totalCost,
    minTotalCost: totalCost !== undefined && rows.some(row => row.estimate.minCost !== undefined)
      ? rows.reduce((sum, row) => sum + (row.estimate.minCost ?? row.estimate.cost!) * row.videos, 0)
      : undefined,
    totalJobs: rows.length * videos,
    perVideoCost: knownRows.length === rows.length && rows.length > 0 ? totalCost! / (rows.length * videos) : undefined,
    unknownCount: rows.length - knownRows.length,
    hasSettingAdjustments: rows.some((row) => row.durationAdjusted || row.resolutionAdjusted || row.aspectRatioAdjusted || row.sizeAdjusted),
    rows
  };
}

function getEffectiveModelValue(model: VideoModel | undefined, key: 'supported_durations' | 'supported_resolutions' | 'supported_aspect_ratios' | 'supported_sizes', requestedValue: string) {
  const supported = (model?.[key] || []).map(String).sort(numericAwareSort);
  if (supported.length === 0) return requestedValue;
  if (requestedValue && supported.includes(requestedValue)) return requestedValue;
  const requestedNumber = Number.parseFloat(requestedValue);
  if (Number.isFinite(requestedNumber)) {
    return supported.reduce((best, current) => {
      return Math.abs(Number.parseFloat(current) - requestedNumber) < Math.abs(Number.parseFloat(best) - requestedNumber) ? current : best;
    }, supported[0]);
  }
  return supported[0];
}

function getEffectiveSize(model: VideoModel | undefined, requestedSize: string, aspectRatio: string, resolution: string) {
  const supported = filterSizesForSettings((model?.supported_sizes || []).map(String), aspectRatio, resolution).sort(numericAwareSort);
  if (!requestedSize) return '';
  if (supported.length === 0) return sizeMatchesSettings(requestedSize, aspectRatio, resolution) ? requestedSize : '';
  if (requestedSize && supported.includes(requestedSize)) return requestedSize;
  if (requestedSize && sizeMatchesSettings(requestedSize, aspectRatio, resolution)) {
    const requestedPixels = sizePixels(requestedSize);
    return supported.reduce((best, current) => {
      return Math.abs(sizePixels(current) - requestedPixels) < Math.abs(sizePixels(best) - requestedPixels) ? current : best;
    }, supported[0]);
  }
  return supported[0];
}

function valueAdjusted(requestedValue: string, effectiveValue: string) {
  return Boolean(requestedValue && effectiveValue && requestedValue !== effectiveValue);
}

function filterSizesForSettings(sizes: string[], aspectRatio: string, resolution: string) {
  return sizes.filter((size) => sizeMatchesSettings(size, aspectRatio, resolution));
}

function sizeMatchesSettings(size: string, aspectRatio: string, resolution: string) {
  return sizeMatchesAspect(size, aspectRatio) && sizeMatchesResolution(size, resolution);
}

function sizeMatchesAspect(size: string, aspectRatio: string) {
  if (!size || !aspectRatio) return true;
  const parsedSize = parseSize(size);
  const parsedAspect = parseAspectRatio(aspectRatio);
  if (!parsedSize || !parsedAspect) return true;
  return parsedSize.width * parsedAspect.height === parsedSize.height * parsedAspect.width;
}

function sizeMatchesResolution(size: string, resolution: string) {
  if (!size || !resolution) return true;
  const parsedSize = parseSize(size);
  const pixels = parseResolutionPixels(resolution);
  if (!parsedSize || !pixels) return true;
  return Math.min(parsedSize.width, parsedSize.height) === pixels;
}

function parseSize(size: string) {
  const match = size.toLowerCase().match(/^(\d+)x(\d+)$/);
  if (!match) return null;
  return { width: Number(match[1]), height: Number(match[2]) };
}

function parseAspectRatio(aspectRatio: string) {
  const match = aspectRatio.match(/^(\d+):(\d+)$/);
  if (!match) return null;
  return { width: Number(match[1]), height: Number(match[2]) };
}

function parseResolutionPixels(resolution: string) {
  const normalized = resolution.toLowerCase();
  if (normalized === '4k') return 2160;
  const match = normalized.match(/^(\d+)p$/);
  return match ? Number(match[1]) : null;
}

function sizePixels(size: string) {
  const parsed = parseSize(size);
  return parsed ? parsed.width * parsed.height : 0;
}

function estimateVideoCost(model: VideoModel | undefined, form: GenerateForm): CostEstimate {
  if (form.mode === 'references' && form.audioReferences.length && !form.generateAudio) {
    form = { ...form, generateAudio: true };
  }
  const pricing = normalizePricingEntries(model?.pricing_skus || model?.pricing);

  if (!model) {
    return {
      confidence: 'unknown',
      reason: 'Select a model to see an estimate.',
      pricingEntries: []
    };
  }

  if (pricing.length === 0) {
    return {
      confidence: 'unknown',
      reason: 'This model did not include pricing metadata in the synced model list.',
      pricingEntries: []
    };
  }

  const duration = parsePositiveNumber(form.duration) || firstSupportedDuration(model) || 1;
  const selectedResolution = form.resolution.toLowerCase();
  const selectedSize = form.size.toLowerCase();
  const numericPricing = pricing.map(([sku, value]) => [sku, Number(value)] as [string, number]);
  if (model.id.startsWith('bytedance/seedance-') && pricing.some(([sku]) => sku.startsWith('video_tokens'))) {
    const estimate = seedancePricing({
      supported_resolutions: model.supported_resolutions ?? [],
      supported_sizes: model.supported_sizes ?? [],
      supported_durations: model.supported_durations ?? []
    }, {
      ...form,
      // Empty controls use the catalog defaults in server/modelSettings.js.
      duration: form.duration || String(model.supported_durations?.[0] ?? ''),
      resolution: form.resolution || model.supported_resolutions?.[0] || '',
      aspectRatio: form.aspectRatio || model.supported_aspect_ratios?.[0] || ''
    }, Object.fromEntries(numericPricing));
    return { ...estimate, confidence: estimate.cost === undefined ? 'unknown' : 'medium', pricingEntries: pricing };
  }
  const sortedPricing = [...numericPricing].sort((a, b) => specificityScore(b[0], form, selectedResolution, selectedSize) - specificityScore(a[0], form, selectedResolution, selectedSize));
  const match = sortedPricing.find(([sku]) => isSupportedPricingSku(sku));

  if (!match) {
    return {
      confidence: 'unknown',
      reason: 'Pricing metadata is present, but the app does not recognize these billing units yet.',
      pricingEntries: pricing
    };
  }

  const [sku, unitPrice] = match;
  const normalizedSku = sku.toLowerCase();
  const chargesPerSecond = normalizedSku.includes('second') || normalizedSku.includes('duration_seconds');
  const multiplier = chargesPerSecond ? duration : 1;
  const cost = unitPrice * multiplier;
  const exactResolutionMatch = Boolean(selectedResolution && normalizedSku.includes(selectedResolution));
  const exactSizeMatch = Boolean(selectedSize && normalizedSku.includes(selectedSize));
  const modeMatch = skuMatchesMode(normalizedSku, form.mode);
  const audioMatch = skuMatchesAudio(normalizedSku, form.generateAudio);
  const unsupportedResolution = Boolean(selectedResolution && model.supported_resolutions?.length && !model.supported_resolutions.map((item) => item.toLowerCase()).includes(selectedResolution));

  return {
    cost,
    sku,
    unitPrice,
    multiplier,
    confidence: unsupportedResolution || !modeMatch || !audioMatch
      ? 'medium'
      : exactResolutionMatch || exactSizeMatch || !selectedResolution && !selectedSize
        ? 'high'
        : 'medium',
    reason: chargesPerSecond
      ? buildEstimateReason(unitPrice, multiplier, unsupportedResolution, selectedResolution)
      : `Estimated from a flat ${formatCost(unitPrice)} per video.`,
    pricingEntries: pricing
  };
}

function normalizePricingEntries(pricing: Record<string, unknown> | undefined): Array<[string, string]> {
  if (!pricing) return [];
  return Object.entries(pricing)
    .map(([key, value]) => [key, String(value)] as [string, string])
    .filter(([, value]) => Number.isFinite(Number(value)));
}

function parsePositiveNumber(value: string) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function firstSupportedDuration(model: VideoModel) {
  const durations = model.supported_durations || [];
  return durations.find((duration) => Number.isFinite(duration) && duration > 0);
}

function isSupportedPricingSku(sku: string) {
  const normalized = sku.toLowerCase();
  return normalized.includes('per-video-second')
    || normalized.includes('duration_seconds')
    || normalized === 'per-video'
    || normalized.includes('per-video');
}

function specificityScore(sku: string, form: GenerateForm, selectedResolution: string, selectedSize: string) {
  const normalized = sku.toLowerCase();
  let score = 0;
  if (selectedSize && normalized.includes(selectedSize)) score += 100;
  if (selectedResolution && normalized.includes(selectedResolution)) score += 90;
  if (skuMatchesAudio(normalized, form.generateAudio)) score += 80;
  if (skuMatchesMode(normalized, form.mode)) score += 40;
  if (normalized.includes('second') || normalized.includes('duration_seconds')) score += 10;
  if (normalized === 'per-video') score += 5;
  return score;
}

function skuMatchesAudio(normalizedSku: string, generateAudio: boolean) {
  if (generateAudio) return normalizedSku.includes('with_audio') || !normalizedSku.includes('without_audio');
  return normalizedSku.includes('without_audio') || !normalizedSku.includes('with_audio');
}

function skuMatchesMode(normalizedSku: string, mode: GenerateForm['mode']) {
  if (mode === 'text') return normalizedSku.includes('text_to_video') || !normalizedSku.includes('image_to_video');
  if (mode === 'image' || mode === 'start_end') return normalizedSku.includes('image_to_video') || !normalizedSku.includes('text_to_video');
  return true;
}

function buildEstimateReason(unitPrice: number, multiplier: number, unsupportedResolution: boolean, selectedResolution: string) {
  const base = `Estimated from ${formatCost(unitPrice)} per video second for ${formatNumber(multiplier)} second${multiplier === 1 ? '' : 's'}.`;
  if (!unsupportedResolution) return base;
  return `${base} ${selectedResolution} is not listed as a supported resolution for this model, so the closest general pricing SKU was used.`;
}

function titleForTab(tab: Tab) {
  return {
    generate: 'Generate',
    jobs: 'Jobs',
    gallery: 'Gallery',
    models: 'Models',
    settings: 'Settings'
  }[tab];
}

function subtitleForTab(tab: Tab) {
  return {
    generate: 'Create videos from prompts, frames or reference images.',
    jobs: 'Track async jobs, poll status, save outputs, and reuse settings.',
    gallery: 'Preview local outputs and compare completed generations.',
    models: 'Browse current OpenRouter video model capabilities.',
    settings: 'Store local settings for this machine.'
  }[tab];
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
