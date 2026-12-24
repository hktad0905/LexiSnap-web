import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  ArrowRight,
  BookOpenCheck,
  CheckCircle2,
  RefreshCw,
  Upload,
} from "lucide-react";
import {
  MathProblemWorkbench,
  type MathProblemRatingPayload,
} from "../components/MathProblemWorkbench";
import { problemRowToExtracted } from "../lib/mathSyncService";
import type { ReviewRating, SrsScheduleResult } from "../lib/quizEngine";
import type {
  ExtractedMathProblem,
  MathCourseRow,
  MathProblemRow,
} from "../types/mathModels";

type MathReviewMode = "DUE" | "WRONG" | "ALL";

interface RoundFeedback {
  rating: ReviewRating;
  nextReviewLabelZh: string;
  willRetryAtEnd: boolean;
}

interface MathReviewPageProps {
  courses: MathCourseRow[];
  problems: MathProblemRow[];
  onToggleStar: (problem: MathProblemRow) => Promise<void>;
  onSaveVariant: (
    courseSyncId: string,
    sourceProblemSyncId: string,
    variant: ExtractedMathProblem
  ) => Promise<void>;
  onSubmitReview: (
    problem: MathProblemRow,
    payload: MathProblemRatingPayload
  ) => Promise<{ updatedProblem: MathProblemRow; schedule: SrsScheduleResult }>;
}

const MODE_OPTIONS: Array<{ value: MathReviewMode; label: string }> = [
  { value: "DUE", label: "今日待複習" },
  { value: "WRONG", label: "錯題專攻" },
  { value: "ALL", label: "全部自由練習" },
];

function parseMode(raw: string | null): MathReviewMode {
  if (raw === "WRONG" || raw === "ALL" || raw === "DUE") return raw;
  return "DUE";
}

export const MathReviewPage: React.FC<MathReviewPageProps> = ({
  courses,
  problems,
  onToggleStar,
  onSaveVariant,
  onSubmitReview,
}) => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [selectedCourseId, setSelectedCourseId] = useState<string>(
    () => searchParams.get("courseId") || "ALL"
  );
  const [mode, setMode] = useState<MathReviewMode>(() => parseMode(searchParams.get("mode")));
  const [queue, setQueue] = useState<MathProblemRow[]>([]);
  const [attemptIndex, setAttemptIndex] = useState(0);
  const [completedCount, setCompletedCount] = useState(0);
  const [masteredCount, setMasteredCount] = useState(0);
  const [requeuedCount, setRequeuedCount] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<RoundFeedback | null>(null);
  const [isSessionFinished, setIsSessionFinished] = useState(false);
  const [hasInitialized, setHasInitialized] = useState(false);

  const courseMap = useMemo(() => new Map(courses.map((c) => [c.sync_id, c])), [courses]);

  const scopedProblems = useMemo(
    () =>
      selectedCourseId === "ALL"
        ? problems
        : problems.filter((p) => p.course_sync_id === selectedCourseId),
    [problems, selectedCourseId]
  );

  const startSession = useCallback(
    (courseFilter: string, targetMode: MathReviewMode) => {
      const now = Date.now();
      const inScope =
        courseFilter === "ALL"
          ? problems
          : problems.filter((p) => p.course_sync_id === courseFilter);

      let list: MathProblemRow[];
      if (targetMode === "DUE") {
        list = inScope
          .filter((p) => p.next_review_at <= now)
          .sort((a, b) => a.next_review_at - b.next_review_at);
      } else if (targetMode === "WRONG") {
        list = inScope
          .filter((p) => p.wrong_count > 0)
          .sort((a, b) => b.wrong_count - a.wrong_count || a.next_review_at - b.next_review_at);
      } else {
        list = [...inScope].sort(() => Math.random() - 0.5);
      }

      setQueue(list);
      setAttemptIndex(0);
      setCompletedCount(0);
      setMasteredCount(0);
      setRequeuedCount(0);
      setFeedback(null);
      setIsSessionFinished(false);
      setHasInitialized(true);
    },
    [problems]
  );

  useEffect(() => {
    if (!hasInitialized && problems.length > 0) {
      startSession(selectedCourseId, mode);
    }
  }, [hasInitialized, problems.length, selectedCourseId, mode, startSession]);

  // 同步外部 query 參數變動（例如從側欄或首頁點「錯題專攻」）
  useEffect(() => {
    const qCourse = searchParams.get("courseId") || "ALL";
    const qMode = parseMode(searchParams.get("mode"));
    if (qCourse !== selectedCourseId || qMode !== mode) {
      setSelectedCourseId(qCourse);
      setMode(qMode);
      startSession(qCourse, qMode);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const updateFilterAndRestart = (nextCourse: string, nextMode: MathReviewMode) => {
    setSelectedCourseId(nextCourse);
    setMode(nextMode);
    const params: Record<string, string> = { mode: nextMode };
    if (nextCourse !== "ALL") {
      params.courseId = nextCourse;
    }
    setSearchParams(params);
    startSession(nextCourse, nextMode);
  };

  const currentProblem = queue[0] ?? null;
  const latestCurrentRow = useMemo(() => {
    if (!currentProblem) return null;
    return problems.find((p) => p.sync_id === currentProblem.sync_id) ?? currentProblem;
  }, [currentProblem, problems]);

  const currentExtracted = useMemo(
    () => (latestCurrentRow ? problemRowToExtracted(latestCurrentRow) : null),
    [latestCurrentRow]
  );

  const handleRateCurrent = async (payload: MathProblemRatingPayload) => {
    if (!latestCurrentRow || submitting || feedback) return;
    setSubmitting(true);
    try {
      const { updatedProblem, schedule } = await onSubmitReview(latestCurrentRow, payload);
      setCompletedCount((c) => c + 1);
      if (payload.rating === "GOOD" || payload.rating === "EASY") {
        setMasteredCount((c) => c + 1);
      }
      if (payload.rating === "AGAIN") {
        setRequeuedCount((c) => c + 1);
      }
      // 更新隊列首筆為最新狀態（包含更新後的 wrong_count 與 SM-2 參數）
      setQueue((prev) => (prev.length > 0 ? [updatedProblem, ...prev.slice(1)] : prev));
      setFeedback({
        rating: payload.rating,
        nextReviewLabelZh: schedule.intervalLabelZh,
        willRetryAtEnd: payload.rating === "AGAIN",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleNext = () => {
    if (!feedback || queue.length === 0) return;
    const current = queue[0];
    const remaining = queue.slice(1);
    if (feedback.willRetryAtEnd) {
      // 標記不會／算錯排回本輪尾端重練
      remaining.push(current);
    }
    setQueue(remaining);
    setAttemptIndex((i) => i + 1);
    setFeedback(null);
    if (remaining.length === 0) {
      setIsSessionFinished(true);
    }
  };

  const totalInRun = Math.max(1, completedCount + queue.length);
  const progressPct = Math.round((completedCount / totalInRun) * 100);
  const passRate = completedCount > 0 ? Math.round((masteredCount / completedCount) * 100) : 100;
  const wrongInScope = scopedProblems.filter((p) => p.wrong_count > 0).length;

  return (
    <div>
      <div className="page-header">
        <div>
          <h2 className="page-title">數學解題與錯題複習</h2>
          <p className="page-subtitle">
            依 SM-2 記憶曲線安排數學題複習，支援手寫算式 AI 批改與即時類似變題強化
          </p>
        </div>
        <button
          type="button"
          className="btn btn-outline"
          onClick={() => startSession(selectedCourseId, mode)}
        >
          <RefreshCw size={15} /> 重新載入本輪題目
        </button>
      </div>

      {/* 篩選列：課程 + 模式 */}
      <div className="card" style={{ marginBottom: 18, display: "grid", gap: 12 }}>
        <div className="badge-row">
          <span style={{ fontSize: "0.84rem", fontWeight: 700, color: "var(--text-muted)", marginRight: 4 }}>
            複習模式：
          </span>
          {MODE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className={`chip ${mode === opt.value ? "active" : ""}`}
              onClick={() => updateFilterAndRestart(selectedCourseId, opt.value)}
            >
              {opt.label}
              {opt.value === "WRONG" && wrongInScope > 0 ? `（${wrongInScope}）` : ""}
            </button>
          ))}
        </div>

        <div className="badge-row">
          <span style={{ fontSize: "0.84rem", fontWeight: 700, color: "var(--text-muted)", marginRight: 4 }}>
            課程範圍：
          </span>
          <button
            type="button"
            className={`chip ${selectedCourseId === "ALL" ? "active" : ""}`}
            onClick={() => updateFilterAndRestart("ALL", mode)}
          >
            全部課程（{problems.length}）
          </button>
          {courses.map((c) => (
            <button
              key={c.sync_id}
              type="button"
              className={`chip ${selectedCourseId === c.sync_id ? "active" : ""}`}
              onClick={() => updateFilterAndRestart(c.sync_id, mode)}
            >
              {c.title}
            </button>
          ))}
        </div>
      </div>

      {isSessionFinished ? (
        <div
          className="card"
          style={{ textAlign: "center", padding: "48px 24px", maxWidth: 640, margin: "0 auto" }}
        >
          <CheckCircle2 size={56} color="var(--primary)" />
          <h3 style={{ margin: "14px 0 8px", fontSize: "1.45rem" }}>本輪數學複習完成！</h3>
          <p style={{ color: "var(--text-muted)", marginBottom: 22 }}>
            共完成 <strong>{completedCount}</strong> 次作答，獨立算對／熟練率{" "}
            <strong>{passRate}%</strong>
            {requeuedCount > 0 ? `，另有 ${requeuedCount} 次錯題重練已完成加強` : ""}
            。所有進度已即時同步回雲端與手機端。
          </p>
          <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
            {wrongInScope > 0 && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => updateFilterAndRestart(selectedCourseId, "WRONG")}
              >
                <AlertCircle size={16} /> 繼續錯題專攻（{wrongInScope}）
              </button>
            )}
            {scopedProblems.length > 0 && (
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => updateFilterAndRestart(selectedCourseId, "ALL")}
              >
                <BookOpenCheck size={16} /> 全部自由練習（{scopedProblems.length}）
              </button>
            )}
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => navigate("/math")}
            >
              返回數學講義
            </button>
          </div>
        </div>
      ) : !latestCurrentRow || !currentExtracted ? (
        <div
          className="card"
          style={{ textAlign: "center", padding: "48px 24px", maxWidth: 640, margin: "0 auto" }}
        >
          <CheckCircle2 size={52} color="var(--primary)" />
          <h3 style={{ margin: "14px 0 8px", fontSize: "1.3rem" }}>
            {mode === "DUE"
              ? "今日到期的數學題目已全部複習完成"
              : mode === "WRONG"
                ? "目前此範圍沒有未消化的錯題"
                : "此範圍尚未收錄數學題目"}
          </h3>
          <p style={{ color: "var(--text-muted)", marginBottom: 22 }}>
            {scopedProblems.length > 0
              ? "你可以切換為「全部自由練習」多練幾題，或前往匯入新的數學講義與習題！"
              : "請先上傳英文數學講義照片或 PDF，AI 會自動擷取例題與分步詳解。"}
          </p>
          <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
            {scopedProblems.length > 0 ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => updateFilterAndRestart(selectedCourseId, "ALL")}
              >
                <BookOpenCheck size={16} /> 開啟全部自由練習（{scopedProblems.length} 題）
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => navigate("/math/upload")}
              >
                <Upload size={16} /> 前往匯入數學講義／PDF
              </button>
            )}
          </div>
        </div>
      ) : (
        <div style={{ maxWidth: 880, margin: "0 auto", display: "grid", gap: 16 }}>
          {/* 進度條 */}
          <div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: "0.86rem",
                marginBottom: 6,
              }}
            >
              <strong style={{ color: "var(--primary)" }}>
                {MODE_OPTIONS.find((m) => m.value === mode)?.label} ・ 剩餘 {queue.length} 題
              </strong>
              <span style={{ color: "var(--text-muted)" }}>
                本輪已完成 {completedCount} 次作答（熟練 {masteredCount} 次）
              </span>
            </div>
            <div
              style={{
                height: 7,
                borderRadius: 99,
                background: "var(--surface-variant)",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  height: "100%",
                  width: `${progressPct}%`,
                  background: "var(--primary)",
                  transition: "width 0.25s ease",
                }}
              />
            </div>
          </div>

          <MathProblemWorkbench
            problem={currentExtracted}
            problemRow={latestCurrentRow}
            courseTitle={courseMap.get(latestCurrentRow.course_sync_id)?.title}
            enableVariantGenerator
            resetKey={`${latestCurrentRow.sync_id}_${attemptIndex}`}
            onToggleStar={() => onToggleStar(latestCurrentRow)}
            onSaveVariantToCourse={(variant) =>
              onSaveVariant(latestCurrentRow.course_sync_id, latestCurrentRow.sync_id, variant)
            }
            onRate={feedback ? undefined : handleRateCurrent}
            isRatingSubmitting={submitting}
          />

          {/* 評分後回饋與下一題按鈕 */}
          {feedback && (
            <div
              className="card"
              style={{
                background:
                  feedback.willRetryAtEnd ? "var(--danger-soft)" : "var(--primary-soft)",
                borderColor: feedback.willRetryAtEnd ? "var(--danger)" : "var(--primary)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 14,
                flexWrap: "wrap",
              }}
            >
              <div>
                <div
                  style={{
                    fontWeight: 700,
                    fontSize: "1.02rem",
                    color: feedback.willRetryAtEnd ? "var(--danger)" : "var(--primary-on-soft)",
                  }}
                >
                  {feedback.willRetryAtEnd
                    ? "已累計至錯題本，此題會排回本輪尾端再練一次！"
                    : `已完成紀錄！下次排程複習：${feedback.nextReviewLabelZh}後`}
                </div>
                <div style={{ fontSize: "0.84rem", color: "var(--text-muted)", marginTop: 2 }}>
                  可先檢視詳解或點「AI 出類似變題」趁熱加練，準備好即可進下一題。
                </div>
              </div>
              <button type="button" className="btn btn-primary" onClick={handleNext}>
                {queue.length <= 1 && !feedback.willRetryAtEnd ? "查看本輪複習成果" : "下一題"}
                <ArrowRight size={16} />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
