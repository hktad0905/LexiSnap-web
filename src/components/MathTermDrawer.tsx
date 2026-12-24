import React, { useEffect, useState } from "react";
import { BookmarkCheck, BookmarkPlus, Volume2, X } from "lucide-react";
import { MathText } from "./MathText";
import { speakEnglish } from "../lib/tts";
import type { MathAcademicTerm, SubjectType } from "../types/mathModels";

export interface MathTermLookupState {
  queriedTerm: string;
  isLoading: boolean;
  result?: MathAcademicTerm;
  error?: string;
  sourceLabel?: "page" | "cache" | "ai";
}

interface MathTermDrawerProps {
  state: MathTermLookupState | null;
  subjectType?: SubjectType;
  onClose: () => void;
  canSaveTerm?: boolean;
  isAlreadySaved?: boolean;
  onSaveTerm?: (term: MathAcademicTerm) => Promise<void>;
}

export const MathTermDrawer: React.FC<MathTermDrawerProps> = ({
  state,
  subjectType = "MATH",
  onClose,
  canSaveTerm = false,
  isAlreadySaved = false,
  onSaveTerm,
}) => {
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!state) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [state, onClose]);

  if (!state) return null;

  const isComm = subjectType === "COMM";
  const displayEn = state.result?.termEn || state.queriedTerm;
  const acronym = (state.result?.acronym ?? "").trim();
  const systemRoleZh = isComm ? (state.result?.systemRoleZh ?? "").trim() : "";
  const explanationZh = (state.result?.explanationZh ?? "").trim();
  const exampleFormulaLatex = isComm ? (state.result?.exampleFormulaLatex ?? "").trim() : "";
  const showSeparateExplanation =
    explanationZh.length > 0 && explanationZh !== systemRoleZh;

  return (
    <>
      <div className="lookup-backdrop" onClick={onClose} />
      <div className="lookup-drawer" role="dialog" aria-label="專有名詞與縮寫釋義">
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
              {acronym && <span className="badge comm-acronym-badge">{acronym}</span>}
              <strong style={{ fontSize: "1.18rem" }}>{displayEn}</strong>
              {state.sourceLabel === "page" && (
                <span className="badge badge-mastered">本頁專有名詞・秒開</span>
              )}
              {state.sourceLabel === "cache" && (
                <span className="badge badge-new">已快取</span>
              )}
              {state.sourceLabel === "ai" && (
                <span className="badge badge-cefr">AI 術語釋義</span>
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

          <div style={{ display: "flex", alignItems: "center", gap: 4, flexShrink: 0 }}>
            {canSaveTerm && state.result && onSaveTerm && (
              <button
                type="button"
                className={`btn ${isAlreadySaved ? "btn-outline" : "btn-primary"}`}
                style={{ padding: "5px 10px", fontSize: "0.8rem" }}
                disabled={isAlreadySaved || saving}
                onClick={async () => {
                  if (!state.result || saving || isAlreadySaved) return;
                  setSaving(true);
                  try {
                    await onSaveTerm(state.result);
                  } finally {
                    setSaving(false);
                  }
                }}
              >
                {isAlreadySaved ? (
                  <>
                    <BookmarkCheck size={14} /> 已在卡庫
                  </>
                ) : (
                  <>
                    <BookmarkPlus size={14} /> {saving ? "收錄中..." : "收錄術語卡"}
                  </>
                )}
              </button>
            )}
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
            <span>
              {isComm
                ? `正在查詢「${state.queriedTerm}」的定義、系統角色與代表公式...`
                : `正在查詢「${state.queriedTerm}」的台灣繁體數理釋義...`}
            </span>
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
            {systemRoleZh && (
              <div className="comm-role-box">
                <div className="math-sub-label">系統角色與物理意義</div>
                <MathText text={systemRoleZh} />
              </div>
            )}
            {showSeparateExplanation && (
              <div style={{ fontSize: "0.95rem", lineHeight: 1.7 }}>
                <MathText text={explanationZh} />
              </div>
            )}
            {exampleFormulaLatex && (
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
                <MathText text={exampleFormulaLatex} displayMode="formula-block" />
              </div>
            )}
          </div>
        ) : null}
      </div>
    </>
  );
};
