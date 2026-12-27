# Open Video Studio

A local-first studio for generating and comparing AI videos through OpenRouter video models.

## What Works

- Save an OpenRouter API key locally.
- Sync video model metadata from OpenRouter.
- Generate text-to-video jobs.
- Generate first-frame and start/end-frame jobs when the selected model supports them.
- Guide a shot with numbered character, scene, style and object references.
- Continue completed videos from their final frame or extend a remote video on supported models.
- Persist jobs, prompts, payloads, model settings, and statuses in SQLite.
- Poll async jobs and save completed videos to a local output directory.
- Browse jobs, gallery items, and compare 2-4 completed local videos.
- Submit controlled batches with up to 3 selected models and up to 3 videos per model.

## Run Locally

```bash
npm install
npm run build
npm start
```

Open:

```text
http://127.0.0.1:4317
```

For development with Vite and the local API:

```bash
npm run dev
```

Then open:

```text
http://127.0.0.1:5173
```

## Reference images and scene continuity

In **Generate**, select a model and choose **References**. Use **Add images** to select one or more PNG, JPEG or WebP files up to 18 MiB each. Assign roles and write a prompt such as “The puppy from Image 1 enters the room in Image 2.” The studio appends the numbered roles to your prompt. Check the numbering after removing an image. **Use** restores the images and settings of a saved reference job.

The **Models** page has a **Reference images** filter. OpenRouter's image input metadata can also describe fixed frames, so the studio checks a list of confirmed models in `server/videoPayload.js`. The studio keeps fixed frames and references in separate modes. The reference limit for a batch is the lowest limit among its models. Providers may impose additional restrictions or charge for media inputs.

From **Jobs** or **Gallery**, choose **Continue Scene** on a completed clip. Available options depend on the source model and video.

- **Use final frame as first frame** captures the last frame in the browser and fixes the opening shot.
- **Use final frame as reference** adds the last frame as a Continuity guide. You can keep the original character and scene images. Each continuation replaces previous Continuity guides.
- **Extend previous video** sends the original provider video link or job ID to the same model. A local copy can still supply frames after a remote link expires. Extension length and output format depend on the provider.

**Create Next Scene** opens a draft. Review the settings and prompt before clicking **Generate Video**. Save clips locally while the remote videos are available.

## Audio references

In **Models**, filter by **Audio references** to find compatible HappyWan, Wan 3.0 and Seedance models. In **Generate → References**, choose **Add audio**, paste a direct HTTPS link to an MP3 or WAV file, and click **Check link**. Preview the audio and assign a purpose. For dialogue, enter a character name and optionally associate a reference image. Write the new dialogue in your prompt. Expand **Instructions added to your prompt** to check the model-specific numbering. Image and audio numbering are independent.

The browser checks playback metadata and duration. A link that works only when signed in may still fail at the provider. The app passes links unchanged, including query parameters, and saves them in local job history. Treat signed links as sensitive and allow time for processing before they expire. Only use samples you have permission to share.

**Use** restores the links. For a new scene choose **Use final frame as reference** and leave **Carry over audio references** selected. Check the links again before generating. Remove or replace expired links. The app enables audio output while audio references are active. Batch limits use the strictest selected model.

## Video seeds

For models that support seeds, **Generate** shows the number that will be sent. Type a new seed or use the refresh button to randomize it. **Lock** keeps the number for subsequent submissions, including every take in a batch. Without a lock, each model uses the displayed seed for its first take and fresh seeds for additional takes.

**Jobs** and **Gallery** show the submitted seed. **Use** and **Continue Scene** restore it when available. **Reuse seed** loads the saved settings and locks the seed. Older jobs without a recorded seed start with a fresh one. Reusing a seed does not guarantee an identical video.

## Local Data

Runtime data is stored under `.ovstudio/`:

- `studio.sqlite` for settings, model cache, jobs, and assets
- `assets/` for uploaded images and captured frames. Removing a reference from a draft leaves the local file available for saved jobs.
- `outputs/` for downloaded videos unless changed in Settings

The app is designed for local use. Do not host it publicly with a saved API key.

## API Surface

The local backend exposes:

- `GET /api/settings`
- `PATCH /api/settings`
- `POST /api/settings/test`
- `GET /api/models/video`
- `POST /api/models/sync`
- `POST /api/assets/upload`
- `POST /api/jobs`
- `POST /api/batches`
- `GET /api/jobs`
- `GET /api/jobs/:id`
- `POST /api/jobs/:id/poll`
- `POST /api/jobs/:id/download`
- `POST /api/jobs/:id/retry`
- `POST /api/jobs/:id/duplicate`
- `DELETE /api/jobs/:id`
- `GET /api/gallery`

## Notes

Node 22's built-in SQLite module is used to avoid a native SQLite dependency. It may print an experimental warning depending on the installed Node build.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Security

See [SECURITY.md](SECURITY.md). This app stores API keys locally and should not be hosted publicly with a saved key.

## License

MIT. See [LICENSE](LICENSE).
