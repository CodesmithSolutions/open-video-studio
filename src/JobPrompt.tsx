import React from 'react';
import Markdown from 'react-markdown';

const PromptText = React.memo(function PromptText({ prompt }: { prompt: string }) {
  return (
    <div className="prompt-text">
      <Markdown components={{
        // Keep pasted prompts self-contained and avoid focusable links in clipped text.
        img: ({ alt }) => <span>{alt}</span>,
        a: ({ children }) => <span>{children}</span>
      }}>{prompt}</Markdown>
    </div>
  );
});

export function JobPrompt({ prompt }: { prompt: string }) {
  const preview = React.useRef<HTMLDivElement>(null);
  const dialog = React.useRef<HTMLDialogElement>(null);
  const [truncated, setTruncated] = React.useState(false);
  const [open, setOpen] = React.useState(false);

  React.useLayoutEffect(() => {
    const box = preview.current!;
    const measure = () => setTruncated(box.scrollHeight > box.clientHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    observer.observe(box.firstElementChild!);
    return () => observer.disconnect();
  }, [prompt]);

  React.useLayoutEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);

  return (
    <div className="job-prompt">
      <div className="prompt-header">
        <strong>Prompt</strong>
        {truncated && (
          <button aria-haspopup="dialog" onClick={() => setOpen(true)}>View full prompt</button>
        )}
      </div>
      <div className="prompt-preview" ref={preview}>
        <PromptText prompt={prompt} />
      </div>
      {open && (
        <dialog className="prompt-dialog" aria-label="Full prompt" ref={dialog} onClose={() => setOpen(false)}>
          <div className="compare-header">
            <h2>Prompt</h2>
            <button className="secondary" onClick={() => dialog.current?.close()}>Close</button>
          </div>
          <PromptText prompt={prompt} />
        </dialog>
      )}
    </div>
  );
}
