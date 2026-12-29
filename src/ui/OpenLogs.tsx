import { useEffect, useRef, useState } from 'react'

const COMMAND = 'npx github:noweieth/overburden'

interface Props {
  /** Whether the files that were just chosen had no log among them. */
  foundNone: boolean
  onFiles: (files: File[]) => void
  onClose: () => void
}

/** How to look at your own logs. */
export function OpenLogs({ foundNone, onFiles, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [copied, setCopied] = useState(false)
  useEffect(() => dialog.current!.showModal(), [])
  const pick = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])]
    if (files.length) onFiles(files)
  }
  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      onClick={(event) => event.target === dialog.current && dialog.current.close()}
      aria-labelledby="open-title"
    >
      <h2 id="open-title">Look at your own logs</h2>
      <h3>On your machine</h3>
      <p>Finds the logs of Claude Code and Codex by itself, and reads gigabytes in seconds.</p>
      <p className="command">
        <code>{COMMAND}</code>
        <button
          onClick={() => {
            void navigator.clipboard.writeText(COMMAND).then(() => setCopied(true))
          }}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </p>
      <h3>On this page</h3>
      <p>Your browser reads the files. Nothing is uploaded.</p>
      <p className="choices">
        <label className="button">
          Choose a folder
          <input
            type="file"
            onChange={pick}
            // React does not know this attribute, but every desktop browser does.
            {...{ webkitdirectory: '' }}
          />
        </label>
        <label className="button">
          Choose files
          <input type="file" multiple accept=".jsonl,.zst,.gz" onChange={pick} />
        </label>
      </p>
      {foundNone && (
        <p className="problem" role="alert">
          There was no log in there.
        </p>
      )}
      <p className="hint">
        Claude Code keeps its logs in <code>~/.claude/projects</code> and Codex in{' '}
        <code>~/.codex/sessions</code>. Both are hidden folders. On a Mac, Command + Shift + full stop shows
        them.
      </p>
      <button className="close" onClick={() => dialog.current!.close()}>
        Close
      </button>
    </dialog>
  )
}
