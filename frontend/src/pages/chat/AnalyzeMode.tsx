import React, { useId } from "react"
import { useSearchParams } from "react-router-dom"
import ExplainPanel from "../../components/ExplainPanel"
import DebugPanel from "../../components/DebugPanel"
import type { CitationClickHandler } from "../../components/citationUtils"
import { ANALYZE_SUB_MODES } from "./workspaceModes"
import type { AnalyzeSubMode } from "./types"

interface AnalyzeModeProps {
  projectId: string
  onCitationClick: CitationClickHandler
}

/**
 * Groups Explain and Debug under one Analyze tab. Both run fixed, single-model
 * pipelines on the AI service (no agent loop), so each is fast and predictable.
 * Debug stays description-first; Explain is file-first.
 */
const AnalyzeMode: React.FC<AnalyzeModeProps> = ({ projectId, onCitationClick }) => {
  const [params, setParams] = useSearchParams()
  const subMode: AnalyzeSubMode = params.get("tool") === "debug" ? "debug" : "explain"
  const setSubMode = (mode: AnalyzeSubMode) => {
    if (mode === subMode) return
    setParams(current => {
      if (mode === "explain") current.delete("tool")
      else current.set("tool", mode)
      return current
    })
  }
  const subModes = Object.keys(ANALYZE_SUB_MODES) as AnalyzeSubMode[]
  const tabsId = useId()

  return (
    <div className="analyze-mode">
      <div
        className="analyze-subnav"
        role="tablist"
        aria-label="Analyze modes"
        onKeyDown={event => {
          const current = subModes.indexOf(subMode)
          const next = {
            ArrowRight: (current + 1) % subModes.length,
            ArrowLeft: (current + subModes.length - 1) % subModes.length,
            Home: 0,
            End: subModes.length - 1,
          }[event.key]
          if (next === undefined) return
          event.preventDefault()
          setSubMode(subModes[next])
          event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()
        }}
      >
        {subModes.map(mode => (
          <button
            key={mode}
            id={`${tabsId}-${mode}`}
            type="button"
            role="tab"
            aria-selected={subMode === mode}
            aria-controls={`${tabsId}-panel-${mode}`}
            tabIndex={subMode === mode ? 0 : -1}
            className={`analyze-subtab ${subMode === mode ? "active" : ""}`}
            onClick={() => setSubMode(mode)}
            title={ANALYZE_SUB_MODES[mode].description}
          >
            <strong>{ANALYZE_SUB_MODES[mode].title}</strong>
            <span>{ANALYZE_SUB_MODES[mode].description}</span>
          </button>
        ))}
      </div>

      {subModes.map(mode => (
        <div
          key={mode}
          id={`${tabsId}-panel-${mode}`}
          className="analyze-body"
          role="tabpanel"
          aria-labelledby={`${tabsId}-${mode}`}
          hidden={mode !== subMode}
        >
          {mode === subMode && (
            <div className="view-enter">
              {mode === "explain"
                ? <ExplainPanel projectId={projectId} onCitationClick={onCitationClick} />
                : <DebugPanel projectId={projectId} onCitationClick={onCitationClick} />}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

export default AnalyzeMode
