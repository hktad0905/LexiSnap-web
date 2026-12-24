import React, { useEffect } from "react";
import { Volume2, X } from "lucide-react";
import { MathText } from "./MathText";
import { speakEnglish } from "../lib/tts";
import type { MathAcademicTerm } from "../types/mathModels";

export interface MathTermLookupState {
  queriedTerm: string;
  isLoading: boolean;
  result?: MathAcademicTerm;
  error?: string;
  sourceLabel?: "page" | "cache" | "ai";
}

interface MathTermDrawerProps {
  state: MathTermLookupState | null;
  onClose: () => void;
}

export const MathTermDrawer: React.FC<MathTermDrawerProps> = ({ state, onClose }) => {
  useEffect(() => {
    if (!state) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [state, onClose]);

  if (!state) return null;

  const displayEn = state.result?.termEn || state.queriedTerm;

  return (
    <>
      <div className="lookup-backdrop" onClick={onClose} />
      <div className="lookup-drawer" role="dialog" aria-label="數理專有名詞解釋">
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div className="badge-row">
              <strong style={{ fontSize: "1.2rem" }}>{displayEn}</strong>
              {state.sourceLabel === "page" && (
                <span className="badge badge-mastered">本頁專有名詞・秒開</span>
              )}
              {state.sourceLabel === "cache" && (
                <span className="badge badge-new">已快取</span>
              )}
              {state.sourceLabel === "ai" && (
                <span className="badge badge-cefr">AI 數理釋義</span>
              )}
            </div>
            {state.result?.termZh && (
              <div
                style={{
                  fontSize: "1.02rem",
                  fontWeight: 700,
                  color: "var(--primary)",
                  marginTop: 4,
                }}
              >
                {state.result.termZh}
              </div>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <button
              type="button"
              className="icon-btn"
              title="朗讀英文術語"
              onClick={() => speakEnglish(displayEn)}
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
              padding: "24px 0",
              color: "var(--text-muted)",
            }}
          >
            <div className="spinner" />
            <span>正在查詢「{state.queriedTerm}」的數理定義與公式...</span>
          </div>
        ) : state.error ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: "6px 0" }}>
            <p style={{ margin: 0, color: "var(--text-muted)" }}>{state.error}</p>
            <button type="button" className="btn btn-outline" onClick={onClose}>
              關閉
            </button>
          </div>
        ) : state.result ? (
          <div className="lookup-scroll">
            {state.result.explanationZh && (
              <div style={{ fontSize: "0.95rem", lineHeight: 1.7 }}>
                <MathText text={state.result.explanationZh} />
              </div>
            )}
            {state.result.exampleFormulaLatex && (
              <div className="math-formula-box">
                <div
                  style={{
                    fontSize: "0.78rem",
                    fontWeight: 700,
                    color: "var(--text-muted)",
                    marginBottom: 4,
                  }}
                >
                  代表公式／例式
                </div>
                <MathText text={state.result.exampleFormulaLatex} displayMode="formula-block" />
              </div>
            )}
          </div>
        ) : null}
      </div>
    </>
  );
};
