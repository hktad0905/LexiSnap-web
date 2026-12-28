import React, { useEffect } from "react";
import { BookmarkCheck, Volume2, X } from "lucide-react";
import { CustomTranslationEditor } from "./CustomTranslationEditor";
import { speakEnglish } from "../lib/tts";
import { formatDifficultyZh, type SuggestedVocab } from "../types/models";

export interface WebLookupState {
  queriedWord: string;
  isLoading: boolean;
  result?: SuggestedVocab;
  error?: string;
  isAlreadySaved?: boolean;
  isFromCache?: boolean;
}

interface WordLookupDrawerProps {
  state: WebLookupState | null;
  addButtonLabel: string;
  onAddWord: (vocab: SuggestedVocab) => void;
  onApplyCustomMeaning?: (
    updatedVocab: SuggestedVocab,
    previousMeaningZh: string
  ) => Promise<void> | void;
  onClose: () => void;
}

export const WordLookupDrawer: React.FC<WordLookupDrawerProps> = ({
  state,
  addButtonLabel,
  onAddWord,
  onApplyCustomMeaning,
  onClose,
}) => {
  useEffect(() => {
    if (!state) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [state, onClose]);

  if (!state) return null;

  const displayWord = state.result?.word || state.queriedWord;

  return (
    <>
      <div className="lookup-backdrop" onClick={onClose} />
      <div className="lookup-drawer" role="dialog" aria-label="單字語境解釋">
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
          <div style={{ minWidth: 0 }}>
            <div className="badge-row">
              <strong style={{ fontSize: "1.25rem" }}>{displayWord}</strong>
              {state.result?.cefrLevel && (
                <span className="badge badge-cefr">{formatDifficultyZh(state.result.cefrLevel)}</span>
              )}
              {state.isAlreadySaved && <span className="badge badge-mastered">已收錄</span>}
              {!state.isAlreadySaved && state.isFromCache && !state.isLoading && (
                <span className="badge badge-new">已快取</span>
              )}
            </div>
            {(state.result?.phonetic || state.result?.partOfSpeech) && (
              <div style={{ fontSize: "0.86rem", color: "var(--text-muted)", marginTop: 2 }}>
                {[state.result.phonetic, state.result.partOfSpeech].filter(Boolean).join(" ・ ")}
              </div>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <button
              type="button"
              className="icon-btn"
              title="朗讀英文發音"
              onClick={() => speakEnglish(displayWord)}
            >
              <Volume2 size={18} />
            </button>
            <button type="button" className="icon-btn" title="關閉" onClick={onClose}>
              <X size={18} />
            </button>
          </div>
        </div>

        <hr style={{ border: 0, borderTop: "1px solid var(--border)", margin: 0 }} />

        {state.isLoading ? (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: 10,
              padding: "28px 0",
              color: "var(--text-muted)",
            }}
          >
            <div className="spinner" />
            <span>正在查詢「{state.queriedWord}」的語境釋義...</span>
          </div>
        ) : state.error ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: "8px 0" }}>
            <p style={{ margin: 0, color: "var(--text-muted)" }}>{state.error}</p>
            <button type="button" className="btn btn-outline" onClick={onClose}>
              關閉
            </button>
          </div>
        ) : state.result ? (
          <>
            <div className="lookup-scroll">
              <div style={{ fontSize: "1.05rem", fontWeight: 700, color: "var(--primary)" }}>
                {state.result.meaningZh}
              </div>
              {onApplyCustomMeaning && (
                <CustomTranslationEditor
                  englishTerm={displayWord}
                  currentMeaningZh={state.result.meaningZh}
                  contextSentence={state.result.contextSentence}
                  subjectCategory="ENGLISH"
                  onApply={(finalMeaningZh) =>
                    onApplyCustomMeaning(
                      { ...state.result!, meaningZh: finalMeaningZh },
                      state.result!.meaningZh
                    )
                  }
                />
              )}
              {state.result.nuanceNote && (
                <p style={{ margin: 0, fontSize: "0.92rem" }}>{state.result.nuanceNote}</p>
              )}
              {state.result.contextSentence && (
                <div
                  style={{
                    background: "var(--surface-variant)",
                    borderRadius: 12,
                    padding: "10px 12px",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <span style={{ fontSize: "0.92rem" }}>{state.result.contextSentence}</span>
                    <button
                      type="button"
                      className="icon-btn"
                      title="朗讀原句"
                      onClick={() => speakEnglish(state.result!.contextSentence)}
                    >
                      <Volume2 size={16} />
                    </button>
                  </div>
                  {state.result.contextTranslationZh && (
                    <div style={{ fontSize: "0.84rem", color: "var(--text-muted)", marginTop: 4 }}>
                      {state.result.contextTranslationZh}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div style={{ display: "flex", gap: 10, marginTop: 4 }}>
              {state.isAlreadySaved ? (
                <button type="button" className="btn btn-outline" style={{ flex: 1 }} onClick={onClose}>
                  <BookmarkCheck size={16} />
                  已在您的單字清單中
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ flex: 1 }}
                    onClick={() => onAddWord(state.result!)}
                  >
                    {addButtonLabel}
                  </button>
                  <button type="button" className="btn btn-outline" onClick={onClose}>
                    關閉
                  </button>
                </>
              )}
            </div>
          </>
        ) : null}
      </div>
    </>
  );
};
