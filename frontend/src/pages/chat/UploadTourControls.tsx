const tourSteps = [
  {
    title: "Accept the ZIP",
    explanation: "The upload endpoint hands the ZIP to the job queue and returns HTTP 202 while indexing runs in the background.",
    question: "How does the upload queue decide whether to reuse an existing indexing job?",
  },
  {
    title: "Build the index",
    explanation: "The worker checks the archive, extracts the text files, and builds searchable chunks in a private generation.",
    question: "What does the indexing worker do when an upload fails or it loses its lease?",
  },
  {
    title: "Make the upload searchable",
    explanation: "Publishing makes the staged generation active and marks the job ready in the same transaction. Search reads the active generation.",
    question: "How does search use the active generation after the index is published?",
  },
]

interface UploadTourControlsProps {
  index: number
  onSelect: (index: number) => void
  onAsk: (question: string) => void
}

export default function UploadTourControls({ index, onSelect, onAsk }: UploadTourControlsProps) {
  const step = tourSteps[index]

  return (
    <section className="upload-tour-controls" aria-label="Upload workflow tour">
      <div aria-live="polite">
        <h3>{index + 1} of {tourSteps.length} · {step.title}</h3>
        <p>{step.explanation}</p>
      </div>
      <div className="upload-tour-actions">
        <nav aria-label="Tour stops">
          <button type="button" className="ui-btn ui-btn-neutral ui-btn-sm" aria-disabled={index === 0} onClick={() => onSelect(index - 1)}>
            Back
          </button>
          <button type="button" className="ui-btn ui-btn-neutral ui-btn-sm" aria-disabled={index === tourSteps.length - 1} onClick={() => onSelect(index + 1)}>
            Next
          </button>
        </nav>
        <button type="button" className="ui-btn ui-btn-neutral ui-btn-sm" onClick={() => onAsk(step.question)}>
          Draft follow-up in Chat
        </button>
      </div>
    </section>
  )
}
