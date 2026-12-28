import React, { useEffect, useState } from "react";
import { AlertTriangle, Check, CheckCircle2, Edit3, Sparkles, XCircle } from "lucide-react";
import {
  verifyCustomTranslationViaProxy,
  type CustomTranslationReviewResult,
  type ScanTargetCategory,
} from "../lib/aiClient";

interface CustomTranslationEditorProps {
  englishTerm: string;
  currentMeaningZh: string;
  contextSentence?: string;
  subjectCategory: ScanTargetCategory;
  onApply: (finalMeaningZh: string) => Promise<void> | void;
}

export const CustomTranslationEditor: React.FC<CustomTranslationEditorProps> = ({
  englishTerm,
  currentMeaningZh,
  contextSentence = "",
  subjectCategory,
  onApply,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [draft, setDraft] = useState(currentMeaningZh);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [review, setReview] = useState<CustomTranslationReviewResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setExpanded(false);
    setDraft(currentMeaningZh);
    setReview(null);
    setErrorMsg(null);
    setIsVerifying(false);
    setIsApplying(false);
  }, [englishTerm, currentMeaningZh]);

  const handleVerify = async () => {
    const proposed = draft.trim();
    if (!proposed || isVerifying) return;
    setIsVerifying(true);
    setErrorMsg(null);
    setReview(null);
    try {
      const res = await verifyCustomTranslationViaProxy({
        englishTerm,
        currentMeaningZh,
        proposedMeaningZh: proposed,
        contextSentence,
        subjectCategory,
      });
      setReview(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "AI 審核失敗，請稍後重試。");
    } finally {
      setIsVerifying(false);
    }
  };

  const handleCommit = async (finalMeaning: string) => {
    const cleaned = finalMeaning.trim();
    if (!cleaned || isApplying) return;
    setIsApplying(true);
    setErrorMsg(null);
    try {
      await onApply(cleaned);
      setExpanded(false);
      setReview(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "套用自訂中文失敗，請稍後再試。");
    } finally {
      setIsApplying(false);
    }
  };

  if (!expanded) {
    return (
      <button
        type="button"
        className="custom-trans-trigger"
        onClick={() => {
          setDraft(currentMeaningZh);
          setReview(null);
          setErrorMsg(null);
          setExpanded(true);
        }}
      >
        <Edit3 size={14} />
        <span>覺得中文意思不太一樣？編輯並請 AI 判斷可行性</span>
      </button>
    );
  }

  const trimmedDraft = draft.trim();
  const verdictClass =
    review?.verdict === "APPROVED"
      ? "is-approved"
      : review?.verdict === "NOT_RECOMMENDED"
        ? "is-warn"
        : "is-refine";

  return (
    <div className="custom-trans-panel">
      <div className="custom-trans-header">
        <strong style={{ fontSize: "0.88rem" }}>自訂「{englishTerm}」的中文意思</strong>
        <button
          type="button"
          className="chip"
          style={{ padding: "2px 9px", fontSize: "0.78rem" }}
          onClick={() => {
            setExpanded(false);
            setReview(null);
            setErrorMsg(null);
          }}
        >
          收合
        </button>
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input
          type="text"
          className="input"
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            if (review) setReview(null);
          }}
          placeholder="輸入您認為更合適的中文意思..."
          style={{ flex: "1 1 180px", padding: "8px 11px", fontSize: "0.9rem" }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && trimmedDraft && !isVerifying) {
              e.preventDefault();
              void handleVerify();
            }
          }}
        />
        <button
          type="button"
          className="btn btn-primary"
          disabled={!trimmedDraft || isVerifying || isApplying}
          onClick={() => void handleVerify()}
          style={{ padding: "8px 13px", fontSize: "0.86rem" }}
        >
          {isVerifying ? (
            <>
              <div className="spinner" style={{ width: 14, height: 14, borderWidth: 2 }} />
              AI 判斷中...
            </>
          ) : (
            <>
              <Sparkles size={15} /> AI 判斷是否可行
            </>
          )}
        </button>
      </div>

      {errorMsg && (
        <div className="auth-feedback is-error" style={{ fontSize: "0.84rem", padding: "8px 10px" }}>
          <div>{errorMsg}</div>
          {trimmedDraft && (
            <button
              type="button"
              className="btn btn-outline"
              disabled={isApplying}
              style={{ marginTop: 8, padding: "5px 10px", fontSize: "0.8rem" }}
              onClick={() => void handleCommit(trimmedDraft)}
            >
              先直接套用「{trimmedDraft}」
            </button>
          )}
        </div>
      )}

      {review && (
        <div className={`custom-trans-verdict ${verdictClass}`}>
          <div className="custom-trans-verdict-title">
            {review.verdict === "APPROVED" ? (
              <>
                <CheckCircle2 size={16} />
                <span>AI 判定：可行</span>
              </>
            ) : review.verdict === "NEEDS_REFINEMENT" ? (
              <>
                <AlertTriangle size={16} />
                <span>AI 判定：建議微調</span>
              </>
            ) : (
              <>
                <XCircle size={16} />
                <span>AI 判定：與本句語境不太相符</span>
              </>
            )}
          </div>

          <div style={{ fontSize: "0.87rem", lineHeight: 1.55 }}>{review.reasonZh}</div>
          {review.nuanceTipZh && (
            <div style={{ fontSize: "0.81rem", color: "var(--text-muted)", lineHeight: 1.5 }}>
              補充：{review.nuanceTipZh}
            </div>
          )}

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 4 }}>
            {review.verdict === "APPROVED" ? (
              <>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={isApplying}
                  style={{ padding: "6px 12px", fontSize: "0.84rem" }}
                  onClick={() => void handleCommit(review.suggestedMeaningZh || trimmedDraft)}
                >
                  <Check size={15} />
                  {isApplying
                    ? "套用同步中..."
                    : `更改為「${review.suggestedMeaningZh || trimmedDraft}」`}
                </button>
                {review.suggestedMeaningZh &&
                  review.suggestedMeaningZh !== trimmedDraft && (
                    <button
                      type="button"
                      className="btn btn-outline"
                      disabled={isApplying}
                      style={{ padding: "6px 11px", fontSize: "0.82rem" }}
                      onClick={() => void handleCommit(trimmedDraft)}
                    >
                      套用我輸入的「{trimmedDraft}」
                    </button>
                  )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={isApplying}
                  style={{ padding: "6px 12px", fontSize: "0.84rem" }}
                  onClick={() => void handleCommit(review.suggestedMeaningZh)}
                >
                  <Check size={15} />
                  {isApplying ? "套用同步中..." : `採用 AI 建議「${review.suggestedMeaningZh}」`}
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={isApplying}
                  style={{ padding: "6px 11px", fontSize: "0.82rem" }}
                  onClick={() => void handleCommit(trimmedDraft)}
                >
                  仍堅持改為「{trimmedDraft}」
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
