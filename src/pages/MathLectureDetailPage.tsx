import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, BookOpen, Maximize2, Trash2, X } from "lucide-react";
import { MathTermDrawer, type MathTermLookupState } from "../components/MathTermDrawer";
import { MathText } from "../components/MathText";
import { getCachedMathTermLookup, lookupMathTermViaProxy } from "../lib/mathAiClient";
import {
  decodeMathFormulas,
  decodeMathSegments,
  decodeMathTerms,
} from "../lib/mathSyncService";
import { getPageImageSignedUrl } from "../lib/supabase";
import { normalizeForLookup, tokenizeParagraph } from "../lib/wordTokenizer";
import {
  MATH_MASTERY_LABELS,
  MATH_SEGMENT_KIND_LABELS,
  type MathAcademicTerm,
  type MathCourseRow,
  type MathLectureRow,
  type MathProblemRow,
} from "../types/mathModels";

interface MathLectureDetailPageProps {
  courses: MathCourseRow[];
  lectures: MathLectureRow[];
  problems: MathProblemRow[];
  onDeleteLecture: (lectureSyncId: string) => Promise<void>;
}

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "that",
  "this",
  "into",
  "over",
  "under",
  "upon",
  "then",
  "than",
]);

function matchPageAcademicTerm(
  terms: MathAcademicTerm[],
  clickedWord: string,
  contextSentence: string
): MathAcademicTerm | null {
  const norm = normalizeForLookup(clickedWord);
  if (!norm) return null;

  // 1. 完全比對
  const exact = terms.find((t) => normalizeForLookup(t.termEn) === norm);
  if (exact) return exact;

  if (norm.length < 3 || STOP_WORDS.has(norm)) return null;

  const sentenceLower = contextSentence.toLowerCase();
  // 2. 句中出現完整片語術語（例如點 Mean 命中 Mean Value Theorem）
  const contextualPhrase = terms.find((t) => {
    const phraseLower = t.termEn.trim().toLowerCase();
    if (!phraseLower || !sentenceLower.includes(phraseLower)) return false;
    const words = tokenizeParagraph(t.termEn)
      .filter((tok) => tok.isWord)
      .map((tok) => tok.normalizedWord);
    return words.includes(norm);
  });
  if (contextualPhrase) return contextualPhrase;

  // 3. 較長實詞比對本頁術語組成字
  if (norm.length >= 4) {
    const partial = terms.find((t) =>
      tokenizeParagraph(t.termEn)
        .filter((tok) => tok.isWord)
        .some((tok) => tok.normalizedWord === norm)
    );
    if (partial) return partial;
  }

  return null;
}

export const MathLectureDetailPage: React.FC<MathLectureDetailPageProps> = ({
  courses,
  lectures,
  problems,
  onDeleteLecture,
}) => {
  const { courseId, lectureId } = useParams();
  const navigate = useNavigate();
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [zoomImage, setZoomImage] = useState(false);
  const [viewMode, setViewMode] = useState<"bilingual" | "zh" | "en">("bilingual");
  const [termLookup, setTermLookup] = useState<MathTermLookupState | null>(null);
  const lookupSeqRef = useRef(0);

  const course = useMemo(() => courses.find((c) => c.sync_id === courseId), [courses, courseId]);
  const lecture = useMemo(
    () => lectures.find((l) => l.sync_id === lectureId),
    [lectures, lectureId]
  );
  const lectureProblems = useMemo(
    () => problems.filter((p) => p.lecture_sync_id === lectureId),
    [problems, lectureId]
  );

  const segments = useMemo(
    () => (lecture ? decodeMathSegments(lecture.segments_json) : []),
    [lecture]
  );
  const formulas = useMemo(
    () => (lecture ? decodeMathFormulas(lecture.formulas_json) : []),
    [lecture]
  );
  const terms = useMemo(
    () => (lecture ? decodeMathTerms(lecture.terms_json) : []),
    [lecture]
  );

  const highlightedWords = useMemo(() => {
    const set = new Set<string>();
    for (const term of terms) {
      for (const tok of tokenizeParagraph(term.termEn)) {
        if (tok.isWord && tok.normalizedWord.length >= 3 && !STOP_WORDS.has(tok.normalizedWord)) {
          set.add(tok.normalizedWord);
        }
      }
    }
    return set;
  }, [terms]);

  useEffect(() => {
    let active = true;
    setImageUrl(null);
    if (lecture?.remote_image_path) {
      getPageImageSignedUrl(lecture.remote_image_path).then((url) => {
        if (active) setImageUrl(url);
      });
    }
    return () => {
      active = false;
    };
  }, [lecture?.remote_image_path]);

  if (!lecture || !course) {
    return (
      <div className="card" style={{ textAlign: "center", padding: 40 }}>
        <p>找不到這頁數學講義筆記。</p>
        <button type="button" className="btn btn-outline" onClick={() => navigate("/math")}>
          返回數學課程
        </button>
      </div>
    );
  }

  const locationLabel = [lecture.chapter, lecture.page_label].filter(Boolean).join(" ・ ");

  const handleWordClick = async (word: string, contextSentence: string) => {
    const cleaned = word.trim();
    if (!cleaned) return;
    const reqId = ++lookupSeqRef.current;

    // 1. 優先 0 Token 命中本頁 terms_json
    const localHit = matchPageAcademicTerm(terms, cleaned, contextSentence);
    if (localHit) {
      setTermLookup({
        queriedTerm: cleaned,
        isLoading: false,
        result: localHit,
        sourceLabel: "page",
      });
      return;
    }

    // 2. 查記憶體快取（0 Token）
    const cached = getCachedMathTermLookup(cleaned, contextSentence);
    if (cached) {
      setTermLookup({
        queriedTerm: cleaned,
        isLoading: false,
        result: cached,
        sourceLabel: "cache",
      });
      return;
    }

    // 3. 呼叫雲端 ai-proxy lookup_math_term
    setTermLookup({ queriedTerm: cleaned, isLoading: true });
    try {
      const { result, fromCache } = await lookupMathTermViaProxy(cleaned, contextSentence);
      if (lookupSeqRef.current !== reqId) return;
      setTermLookup({
        queriedTerm: cleaned,
        isLoading: false,
        result,
        sourceLabel: fromCache ? "cache" : "ai",
      });
    } catch (err) {
      if (lookupSeqRef.current !== reqId) return;
      setTermLookup({
        queriedTerm: cleaned,
        isLoading: false,
        error: err instanceof Error ? err.message : "數理術語查詢失敗，請稍後再試。",
      });
    }
  };

  return (
    <div>
      <div className="page-header">
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <button
            type="button"
            className="icon-btn"
            onClick={() => navigate(`/math/courses/${course.sync_id}`)}
          >
            <ArrowLeft size={20} />
          </button>
          <div>
            <h2 className="page-title">{lecture.title_zh || locationLabel || "數學講義筆記"}</h2>
            <p className="page-subtitle">
              {[course.title, locationLabel].filter(Boolean).join(" ・ ")}
            </p>
          </div>
        </div>

        <button
          type="button"
          className="btn btn-danger"
          onClick={async () => {
            if (!window.confirm("確定刪除此頁講義？（已收錄的練習題將保留）")) return;
            await onDeleteLecture(lecture.sync_id);
            navigate(`/math/courses/${course.sync_id}`);
          }}
        >
          <Trash2 size={16} /> 刪除講義
        </button>
      </div>

      <div className="note-workspace">
        {/* 左欄：原頁縮圖 ＋ 核心摘要 ＋ 重點公式卡 ＋ 本頁專有名詞 ＋ 本頁題目快捷 */}
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {imageUrl && (
            <div className="card" style={{ padding: 10 }}>
              <div style={{ position: "relative" }}>
                <img
                  src={imageUrl}
                  alt="數學講義原頁縮圖"
                  onClick={() => setZoomImage(true)}
                  style={{
                    width: "100%",
                    maxHeight: 280,
                    objectFit: "cover",
                    borderRadius: 12,
                    cursor: "zoom-in",
                    display: "block",
                  }}
                />
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setZoomImage(true)}
                  style={{
                    position: "absolute",
                    right: 10,
                    bottom: 10,
                    background: "var(--surface)",
                    padding: "6px 10px",
                    fontSize: "0.8rem",
                  }}
                >
                  <Maximize2 size={14} /> 放大檢視原頁
                </button>
              </div>
            </div>
          )}

          {lecture.summary_zh && (
            <div className="card-soft">
              <div style={{ fontWeight: 700, marginBottom: 6 }}>本頁核心觀念摘要</div>
              <MathText text={lecture.summary_zh} />
            </div>
          )}

          {formulas.length > 0 && (
            <div className="card" style={{ display: "grid", gap: 12 }}>
              <div style={{ fontWeight: 700 }}>重點公式卡（{formulas.length}）</div>
              {formulas.map((f, idx) => (
                <div key={idx} className="math-formula-card">
                  <div className="badge-row" style={{ marginBottom: 6 }}>
                    <strong style={{ color: "var(--primary)" }}>{f.nameZh}</strong>
                    {f.nameEn && (
                      <span style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
                        {f.nameEn}
                      </span>
                    )}
                  </div>
                  <div className="math-formula-box">
                    <MathText text={f.formulaLatex} displayMode="formula-block" />
                  </div>
                  {f.whenToUseZh && (
                    <div style={{ fontSize: "0.86rem", marginTop: 6 }}>
                      <strong>使用時機：</strong>
                      <MathText text={f.whenToUseZh} />
                    </div>
                  )}
                  {f.commonPitfallZh && (
                    <div className="math-pitfall-box" style={{ marginTop: 6 }}>
                      <strong>易錯點：</strong>
                      <MathText text={f.commonPitfallZh} />
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {terms.length > 0 && (
            <div className="card" style={{ display: "grid", gap: 10 }}>
              <div style={{ fontWeight: 700 }}>本頁專有名詞快查（0 Token）</div>
              <div className="badge-row">
                {terms.map((t, idx) => (
                  <button
                    key={idx}
                    type="button"
                    className="chip"
                    onClick={() =>
                      setTermLookup({
                        queriedTerm: t.termEn,
                        isLoading: false,
                        result: t,
                        sourceLabel: "page",
                      })
                    }
                  >
                    {t.termEn}・{t.termZh}
                  </button>
                ))}
              </div>
            </div>
          )}

          {lectureProblems.length > 0 && (
            <div className="card" style={{ display: "grid", gap: 10 }}>
              <div style={{ fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
                <BookOpen size={17} color="var(--primary)" />
                本頁收錄題目（{lectureProblems.length}）
              </div>
              {lectureProblems.map((prob) => (
                <div
                  key={prob.sync_id}
                  className="math-sub-box"
                  style={{ cursor: "pointer" }}
                  onClick={() => navigate(`/math/problems/${prob.sync_id}`)}
                >
                  <div className="badge-row" style={{ marginBottom: 4 }}>
                    <strong>{prob.problem_label || "練習題"}</strong>
                    {prob.topic_tag && <span className="badge badge-new">{prob.topic_tag}</span>}
                    <span
                      className={`badge ${
                        prob.mastery_state === "MASTERED"
                          ? "badge-mastered"
                          : prob.mastery_state === "LEARNING"
                            ? "badge-learning"
                            : "badge-new"
                      }`}
                    >
                      {MATH_MASTERY_LABELS[prob.mastery_state]}
                    </span>
                    {prob.wrong_count > 0 && (
                      <span className="badge badge-danger-soft">錯 {prob.wrong_count} 次</span>
                    )}
                  </div>
                  <div style={{ fontSize: "0.88rem" }}>
                    <MathText text={prob.statement_zh_latex || prob.statement_en_latex} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 右欄：逐段中英對照閱讀器 */}
        <div style={{ display: "grid", gap: 14 }}>
          <div
            className="card"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              flexWrap: "wrap",
            }}
          >
            <div>
              <div style={{ fontWeight: 700 }}>逐段中英對照閱讀</div>
              <div style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
                點擊英文段落任一專有名詞立即於底部彈出數理釋義；琥珀底線代表本頁已收錄術語（秒開 0 Token）
              </div>
            </div>
            <div className="badge-row">
              {(
                [
                  { id: "bilingual", label: "中英對照" },
                  { id: "zh", label: "純中文" },
                  { id: "en", label: "純英文" },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`chip ${viewMode === m.id ? "active" : ""}`}
                  onClick={() => setViewMode(m.id)}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {segments.length === 0 ? (
            <div className="card" style={{ textAlign: "center", padding: 36, color: "var(--text-muted)" }}>
              本頁講義尚未解析出分段內容。
            </div>
          ) : (
            segments.map((seg, idx) => (
              <div key={idx} className={`card math-segment-card kind-${seg.kind.toLowerCase()}`}>
                <div className="badge-row" style={{ marginBottom: 10 }}>
                  <span className={`badge math-kind-badge kind-${seg.kind.toLowerCase()}`}>
                    {MATH_SEGMENT_KIND_LABELS[seg.kind] ?? seg.kind}
                  </span>
                  {seg.titleZh && <strong style={{ fontSize: "1.02rem" }}>{seg.titleZh}</strong>}
                  {seg.titleEn && (
                    <span style={{ fontSize: "0.86rem", color: "var(--text-muted)" }}>
                      {seg.titleEn}
                    </span>
                  )}
                </div>

                {(viewMode === "bilingual" || viewMode === "en") && seg.englishLatex && (
                  <div className="math-en-block">
                    <MathText
                      text={seg.englishLatex}
                      clickableEnglish
                      highlightedWords={highlightedWords}
                      activeWord={termLookup?.queriedTerm}
                      onWordClick={handleWordClick}
                    />
                  </div>
                )}

                {(viewMode === "bilingual" || viewMode === "zh") && seg.chineseZhLatex && (
                  <div className="math-zh-block">
                    <MathText text={seg.chineseZhLatex} />
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      <MathTermDrawer
        state={termLookup}
        onClose={() => {
          lookupSeqRef.current++;
          setTermLookup(null);
        }}
      />

      {zoomImage && imageUrl && (
        <div className="modal-overlay" onClick={() => setZoomImage(false)}>
          <div
            style={{ position: "relative", maxWidth: "92vw", maxHeight: "92vh" }}
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={imageUrl}
              alt="放大檢視數學講義原頁"
              style={{
                maxWidth: "92vw",
                maxHeight: "88vh",
                borderRadius: 14,
                display: "block",
              }}
            />
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setZoomImage(false)}
              style={{ position: "absolute", top: 12, right: 12 }}
            >
              <X size={16} /> 關閉
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
