import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Maximize2,
  Trash2,
  Workflow,
  X,
} from "lucide-react";
import { CommDiagramCard } from "../components/CommDiagramCard";
import { EditPageMetaModal } from "../components/EditPageMetaModal";
import { MathTermDrawer, type MathTermLookupState } from "../components/MathTermDrawer";
import { MathText } from "../components/MathText";
import {
  getCachedMathTermLookup,
  lookupMathTermViaProxy,
  updateMathTermLookupCache,
} from "../lib/mathAiClient";
import {
  decodeCommDiagrams,
  decodeMathFormulas,
  decodeMathSegments,
  decodeMathTerms,
  normalizeSubjectTermKey,
} from "../lib/mathSyncService";
import { compareChapterAndPage, normalizePageLabel } from "../lib/pageLabel";
import { getPageImageSignedUrl } from "../lib/supabase";
import { normalizeForLookup, tokenizeParagraph } from "../lib/wordTokenizer";
import {
  MATH_MASTERY_LABELS,
  MATH_PROBLEM_TYPE_LABELS,
  MATH_SEGMENT_KIND_LABELS,
  normalizeProblemType,
  SUBJECT_META,
  type MathAcademicTerm,
  type MathCourseRow,
  type MathLectureRow,
  type MathProblemRow,
  type SubjectTermRow,
  type SubjectType,
} from "../types/mathModels";

interface MathLectureDetailPageProps {
  subjectType: SubjectType;
  courses: MathCourseRow[];
  lectures: MathLectureRow[];
  problems: MathProblemRow[];
  terms: SubjectTermRow[];
  onUpdateLectureMeta?: (
    lectureSyncId: string,
    patch: { titleZh: string; chapter: string; pageLabel: string }
  ) => Promise<void>;
  onDeleteLecture: (lectureSyncId: string) => Promise<void>;
  onSaveTerm?: (
    courseSyncId: string,
    lectureSyncId: string,
    term: MathAcademicTerm
  ) => Promise<void>;
  onApplyCustomTermMeaning?: (params: {
    courseSyncId: string;
    lectureSyncId: string;
    subjectType: SubjectType;
    updatedTerm: MathAcademicTerm;
    previousTermZh: string;
  }) => Promise<void>;
}

const REDUNDANT_SEGMENT_TITLES = new Set([
  "標題",
  "定義",
  "定理",
  "證明",
  "說明",
  "公式",
  "例題",
  "內文",
  "heading",
  "definition",
  "theorem",
  "proof",
  "paragraph",
  "formula",
  "example",
]);

function cleanSegmentTitle(raw?: string): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed || REDUNDANT_SEGMENT_TITLES.has(trimmed.toLowerCase())) return "";
  return trimmed;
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

  // 1. 完全比對英文縮寫（例如點 AWGN / DSB-SC / AM / FM / PSD）
  const exactAcronym = terms.find(
    (t) => t.acronym && normalizeForLookup(t.acronym) === norm
  );
  if (exactAcronym) return exactAcronym;

  // 2. 完全比對英文全稱
  const exact = terms.find((t) => normalizeForLookup(t.termEn) === norm);
  if (exact) return exact;

  // 3. 縮寫連字號拆段（例如 DSB-SC 中的 DSB 或 SC）
  if (norm.length >= 2) {
    const acronymTokenHit = terms.find((t) => {
      if (!t.acronym) return false;
      const parts = tokenizeParagraph(t.acronym)
        .filter((tok) => tok.isWord)
        .map((tok) => tok.normalizedWord);
      return parts.includes(norm);
    });
    if (acronymTokenHit) return acronymTokenHit;
  }

  if (norm.length < 3 || STOP_WORDS.has(norm)) return null;

  const sentenceLower = contextSentence.toLowerCase();
  // 4. 句中出現完整片語術語（例如點 Mean 命中 Mean Value Theorem）
  const contextualPhrase = terms.find((t) => {
    const phraseLower = t.termEn.trim().toLowerCase();
    if (!phraseLower || !sentenceLower.includes(phraseLower)) return false;
    const words = tokenizeParagraph(t.termEn)
      .filter((tok) => tok.isWord)
      .map((tok) => tok.normalizedWord);
    return words.includes(norm);
  });
  if (contextualPhrase) return contextualPhrase;

  // 5. 較長實詞比對本頁術語組成字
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
  subjectType,
  courses,
  lectures,
  problems,
  terms: savedCourseTerms,
  onUpdateLectureMeta,
  onDeleteLecture,
  onSaveTerm,
  onApplyCustomTermMeaning,
}) => {
  const { courseId, lectureId } = useParams();
  const navigate = useNavigate();
  const meta = SUBJECT_META[subjectType];
  const prefix = meta.routePrefix;
  const isComm = subjectType === "COMM";

  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [zoomImage, setZoomImage] = useState(false);
  const [showEditMeta, setShowEditMeta] = useState(false);
  const [viewMode, setViewMode] = useState<"bilingual" | "zh" | "en">("bilingual");
  const [termLookup, setTermLookup] = useState<MathTermLookupState | null>(null);
  const lookupSeqRef = useRef(0);

  const course = useMemo(() => courses.find((c) => c.sync_id === courseId), [courses, courseId]);
  const sortedCourseLectures = useMemo(
    () =>
      lectures
        .filter((l) => l.course_sync_id === courseId)
        .sort(compareChapterAndPage),
    [lectures, courseId]
  );
  const currentLectureIndex = useMemo(
    () => sortedCourseLectures.findIndex((l) => l.sync_id === lectureId),
    [sortedCourseLectures, lectureId]
  );
  const prevLecture = currentLectureIndex > 0 ? sortedCourseLectures[currentLectureIndex - 1] : null;
  const nextLecture =
    currentLectureIndex >= 0 && currentLectureIndex < sortedCourseLectures.length - 1
      ? sortedCourseLectures[currentLectureIndex + 1]
      : null;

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
  const diagrams = useMemo(
    () => (lecture ? decodeCommDiagrams(lecture.diagrams_json) : []),
    [lecture]
  );
  const formulas = useMemo(
    () => (lecture ? decodeMathFormulas(lecture.formulas_json) : []),
    [lecture]
  );
  const pageTerms = useMemo(
    () => (lecture ? decodeMathTerms(lecture.terms_json) : []),
    [lecture]
  );

  const savedTermKeySet = useMemo(() => {
    const set = new Set<string>();
    for (const t of savedCourseTerms) {
      if (t.course_sync_id === courseId) {
        set.add(normalizeSubjectTermKey(t.term_en, t.acronym));
      }
    }
    return set;
  }, [savedCourseTerms, courseId]);

  const highlightedWords = useMemo(() => {
    const set = new Set<string>();
    for (const term of pageTerms) {
      if (term.acronym) {
        for (const tok of tokenizeParagraph(term.acronym)) {
          if (tok.isWord && tok.normalizedWord.length >= 2) {
            set.add(tok.normalizedWord);
          }
        }
      }
      for (const tok of tokenizeParagraph(term.termEn)) {
        if (tok.isWord && tok.normalizedWord.length >= 3 && !STOP_WORDS.has(tok.normalizedWord)) {
          set.add(tok.normalizedWord);
        }
      }
    }
    return set;
  }, [pageTerms]);

  useEffect(() => {
    let active = true;
    setImageUrl(null);
    setTermLookup(null);
    if (lecture?.remote_image_path) {
      getPageImageSignedUrl(lecture.remote_image_path).then((url) => {
        if (active) setImageUrl(url);
      });
    }
    return () => {
      active = false;
    };
  }, [lecture?.sync_id, lecture?.remote_image_path]);

  const goToSiblingLecture = (target: MathLectureRow | null) => {
    if (!target || !course) return;
    setZoomImage(false);
    setTermLookup(null);
    navigate(`${prefix}/courses/${course.sync_id}/lectures/${target.sync_id}`, {
      replace: true,
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showEditMeta || zoomImage) return;
      const targetEl = e.target as HTMLElement | null;
      if (
        targetEl &&
        (targetEl.tagName === "INPUT" ||
          targetEl.tagName === "TEXTAREA" ||
          targetEl.isContentEditable)
      ) {
        return;
      }
      if (e.key === "ArrowLeft" && prevLecture) {
        e.preventDefault();
        goToSiblingLecture(prevLecture);
      } else if (e.key === "ArrowRight" && nextLecture) {
        e.preventDefault();
        goToSiblingLecture(nextLecture);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prevLecture?.sync_id, nextLecture?.sync_id, showEditMeta, zoomImage, course?.sync_id]);

  if (!lecture || !course) {
    return (
      <div className="card" style={{ textAlign: "center", padding: 40 }}>
        <p>找不到這頁{meta.shortTitle}講義筆記。</p>
        <button
          type="button"
          className="btn btn-outline"
          onClick={() => navigate(`/?subject=${isComm ? "comm" : "math"}`)}
        >
          返回我的書庫
        </button>
      </div>
    );
  }

  const normalizedPage = normalizePageLabel(lecture.page_label);
  const locationLabel = [lecture.chapter, normalizedPage].filter(Boolean).join(" ・ ");

  const handleWordClick = async (word: string, contextSentence: string) => {
    const cleaned = word.trim();
    if (!cleaned) return;
    const reqId = ++lookupSeqRef.current;

    // 1. 優先 0 Token 命中本頁 terms_json（含縮寫與系統角色）
    const localHit = matchPageAcademicTerm(pageTerms, cleaned, contextSentence);
    if (localHit) {
      setTermLookup({
        queriedTerm: cleaned,
        contextSentence,
        isLoading: false,
        result: localHit,
        sourceLabel: "page",
      });
      return;
    }

    // 2. 查記憶體快取（0 Token）
    const cached = getCachedMathTermLookup(cleaned, contextSentence, subjectType);
    if (cached) {
      setTermLookup({
        queriedTerm: cleaned,
        contextSentence,
        isLoading: false,
        result: cached,
        sourceLabel: "cache",
      });
      return;
    }

    // 3. 呼叫雲端 ai-proxy lookup_math_term（傳遞 subjectType）
    setTermLookup({ queriedTerm: cleaned, contextSentence, isLoading: true });
    try {
      const { result, fromCache } = await lookupMathTermViaProxy(
        cleaned,
        contextSentence,
        subjectType
      );
      if (lookupSeqRef.current !== reqId) return;
      setTermLookup({
        queriedTerm: cleaned,
        contextSentence,
        isLoading: false,
        result,
        sourceLabel: fromCache ? "cache" : "ai",
      });
    } catch (err) {
      if (lookupSeqRef.current !== reqId) return;
      setTermLookup({
        queriedTerm: cleaned,
        contextSentence,
        isLoading: false,
        error: err instanceof Error ? err.message : "專有名詞查詢失敗，請稍後再試。",
      });
    }
  };

  const isDrawerTermSaved = Boolean(
    termLookup?.result &&
      savedTermKeySet.has(
        normalizeSubjectTermKey(
          termLookup.result.termEn || termLookup.result.acronym || "",
          termLookup.result.acronym || ""
        )
      )
  );

  const formatSiblingShortLabel = (item: MathLectureRow) => {
    const p = normalizePageLabel(item.page_label);
    return p || item.chapter || item.title_zh || "講義頁";
  };

  const renderPageNavigationStrip = (compact = false) => {
    if (sortedCourseLectures.length <= 1) return null;
    return (
      <div className={`page-nav-strip ${compact ? "is-compact" : ""}`}>
        <button
          type="button"
          className="btn btn-outline page-nav-btn"
          disabled={!prevLecture}
          onClick={() => goToSiblingLecture(prevLecture)}
        >
          <ChevronLeft size={16} />
          <span>{prevLecture ? `上一頁（${formatSiblingShortLabel(prevLecture)}）` : "已是第一頁"}</span>
        </button>

        <div className="page-nav-indicator">
          第 {currentLectureIndex + 1} / {sortedCourseLectures.length} 頁
        </div>

        <button
          type="button"
          className="btn btn-outline page-nav-btn"
          disabled={!nextLecture}
          onClick={() => goToSiblingLecture(nextLecture)}
        >
          <span>{nextLecture ? `下一頁（${formatSiblingShortLabel(nextLecture)}）` : "已是最後一頁"}</span>
          <ChevronRight size={16} />
        </button>
      </div>
    );
  };

  return (
    <div>
      <div className="page-header">
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <button
            type="button"
            className="icon-btn"
            onClick={() => navigate(`${prefix}/courses/${course.sync_id}`)}
          >
            <ArrowLeft size={20} />
          </button>
          <div>
            <h2 className="page-title">
              {lecture.title_zh || locationLabel || `${meta.shortTitle}講義筆記`}
            </h2>
            <p className="page-subtitle">
              {[course.title, locationLabel].filter(Boolean).join(" ・ ")}
            </p>
          </div>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {onUpdateLectureMeta && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => setShowEditMeta(true)}
            >
              <Edit3 size={16} /> 編輯章節／頁數
            </button>
          )}
          <button
            type="button"
            className="btn btn-danger"
            onClick={async () => {
              if (!window.confirm("確定刪除此頁講義？（已收錄的練習題與術語卡將保留）")) return;
              await onDeleteLecture(lecture.sync_id);
              navigate(`${prefix}/courses/${course.sync_id}`);
            }}
          >
            <Trash2 size={16} /> 刪除講義
          </button>
        </div>
      </div>

      {/* 1. 最上方：原始截圖／拍照大圖完整呈現（不裁切公式或波形圖） */}
      {imageUrl && (
        <section className="lecture-hero-image-card">
          <div className="lecture-hero-image-frame">
            <img
              src={imageUrl}
              alt={`${meta.shortTitle}講義原頁截圖`}
              className="lecture-hero-image"
              onClick={() => setZoomImage(true)}
            />
          </div>
          <div className="lecture-hero-image-caption">
            <span>
              原頁講義截圖{locationLabel ? `（${locationLabel}）` : ""} ・ 點擊圖片可全螢幕放大
            </span>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => setZoomImage(true)}
              style={{ padding: "5px 11px", fontSize: "0.82rem" }}
            >
              <Maximize2 size={14} /> 放大檢視原頁
            </button>
          </div>
          {renderPageNavigationStrip(true)}
        </section>
      )}

      {!imageUrl && sortedCourseLectures.length > 1 && (
        <div style={{ marginBottom: 16 }}>{renderPageNavigationStrip(false)}</div>
      )}

      {/* 2. 主閱讀工作區：左主欄為講義對照閱讀（緊貼原圖正下方方便對照），右輔欄為摘要／公式／名詞／題目 */}
      <div className="lecture-reading-layout">
        {/* 左主欄：統一單一閱讀區塊（中英對照／純中文／純英文） */}
        <div className="card lecture-unified-reader">
          <div className="lecture-reader-header">
            <div>
              <div style={{ fontWeight: 700, fontSize: "1.02rem" }}>講義對照閱讀</div>
              <div style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
                {isComm
                  ? "點擊英文段落任一縮寫或術語立即顯示台灣繁體釋義；琥珀底線為本頁名詞（秒開 0 Token）"
                  : "點擊英文段落任一專有名詞立即顯示台灣繁體數理釋義；琥珀底線為本頁名詞（秒開 0 Token）"}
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
            <div
              style={{ textAlign: "center", padding: 36, color: "var(--text-muted)" }}
            >
              本頁講義尚未解析出分段內容。
            </div>
          ) : (
            <div className="lecture-reader-body">
              {segments.map((seg, idx) => {
                const kind = seg.kind;
                const cleanTitleZh = cleanSegmentTitle(seg.titleZh);
                const cleanTitleEn = cleanSegmentTitle(seg.titleEn);
                const showEn = (viewMode === "bilingual" || viewMode === "en") && Boolean(seg.englishLatex);
                const showZh = (viewMode === "bilingual" || viewMode === "zh") && Boolean(seg.chineseZhLatex);

                if (kind === "HEADING") {
                  return (
                    <div key={idx} className="lecture-flow-item is-heading">
                      {showEn && (
                        <div className="lecture-flow-heading-en">
                          <MathText
                            text={seg.englishLatex}
                            clickableEnglish
                            highlightedWords={highlightedWords}
                            activeWord={termLookup?.queriedTerm}
                            onWordClick={handleWordClick}
                          />
                        </div>
                      )}
                      {showZh && (
                        <div className="lecture-flow-heading-zh">
                          <MathText text={seg.chineseZhLatex} />
                        </div>
                      )}
                    </div>
                  );
                }

                const isCallout =
                  kind === "THEOREM" ||
                  kind === "PROOF" ||
                  kind === "EXAMPLE" ||
                  kind === "FORMULA" ||
                  (kind === "DEFINITION" && Boolean(cleanTitleZh || cleanTitleEn));

                return (
                  <div
                    key={idx}
                    className={`lecture-flow-item ${isCallout ? `lecture-flow-callout kind-${kind.toLowerCase()}` : ""}`}
                  >
                    {isCallout && (
                      <div className="lecture-callout-title">
                        <span className={`badge math-kind-badge kind-${kind.toLowerCase()}`}>
                          {MATH_SEGMENT_KIND_LABELS[kind] ?? kind}
                        </span>
                        {cleanTitleZh && (
                          <strong style={{ fontSize: "0.96rem" }}>{cleanTitleZh}</strong>
                        )}
                        {cleanTitleEn &&
                          cleanTitleEn.toLowerCase() !== cleanTitleZh.toLowerCase() && (
                            <span style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>
                              {cleanTitleEn}
                            </span>
                          )}
                      </div>
                    )}

                    {showEn && (
                      <div className="lecture-bilingual-en">
                        <MathText
                          text={seg.englishLatex}
                          clickableEnglish
                          highlightedWords={highlightedWords}
                          activeWord={termLookup?.queriedTerm}
                          onWordClick={handleWordClick}
                        />
                      </div>
                    )}

                    {showZh && (
                      <div className="lecture-bilingual-zh">
                        <MathText text={seg.chineseZhLatex} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 右輔欄：核心摘要 ＋ 重點公式卡 ＋ 本頁專有名詞與縮寫 ＋ 本頁題目快捷 */}
        <div className="lecture-side-stack">
          {lecture.summary_zh && (
            <div className="card-soft">
              <div style={{ fontWeight: 700, marginBottom: 6 }}>本頁核心觀念摘要</div>
              <MathText text={lecture.summary_zh} />
            </div>
          )}

          {formulas.length > 0 && (
            <div className="card" style={{ display: "grid", gap: 12 }}>
              <div style={{ fontWeight: 700 }}>本頁核心公式（{formulas.length}）</div>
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
                </div>
              ))}
            </div>
          )}

          {pageTerms.length > 0 && (
            <div className="card" style={{ display: "grid", gap: 10 }}>
              <div style={{ fontWeight: 700 }}>
                {isComm ? "本頁縮寫與專有名詞快查（0 Token）" : "本頁核心名詞對照（0 Token）"}
              </div>
              <div className="badge-row">
                {pageTerms.map((t, idx) => (
                  <button
                    key={idx}
                    type="button"
                    className="chip"
                    onClick={() =>
                      setTermLookup({
                        queriedTerm: t.acronym || t.termEn,
                        isLoading: false,
                        result: t,
                        sourceLabel: "page",
                      })
                    }
                  >
                    {t.acronym ? `${t.acronym}｜` : ""}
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
              {lectureProblems.map((prob) => {
                const pType = normalizeProblemType(prob.problem_type);
                const isMcq = pType === "CONCEPT_MCQ";
                return (
                  <div
                    key={prob.sync_id}
                    className="math-sub-box"
                    style={{ cursor: "pointer" }}
                    onClick={() => navigate(`${prefix}/problems/${prob.sync_id}`)}
                  >
                    <div className="badge-row" style={{ marginBottom: 4 }}>
                      <strong>{prob.problem_label || "練習題"}</strong>
                      {(isComm || isMcq) && (
                        <span className={`badge ${isMcq ? "badge-comm-mcq" : "badge-new"}`}>
                          {MATH_PROBLEM_TYPE_LABELS[pType]}
                        </span>
                      )}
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
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* 3. 下方深度拆解區：系統方塊圖／波形／頻譜／星座圖（不搶佔首屏原頁截圖） */}
      {isComm && diagrams.length > 0 && (
        <section style={{ display: "grid", gap: 14, marginTop: 22 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Workflow size={18} color="var(--primary)" />
            <strong style={{ fontSize: "1.06rem" }}>
              系統方塊圖與時頻訊號拆解（{diagrams.length}）
            </strong>
          </div>
          {diagrams.map((diagram, idx) => (
            <CommDiagramCard key={idx} diagram={diagram} index={idx} />
          ))}
        </section>
      )}

      {/* 4. 頁面底部上一頁／下一頁快速翻頁列 */}
      {sortedCourseLectures.length > 1 && (
        <div style={{ marginTop: 22 }}>{renderPageNavigationStrip(false)}</div>
      )}

      {onUpdateLectureMeta && (
        <EditPageMetaModal
          open={showEditMeta}
          modalTitle="編輯講義標題、章節與頁數"
          showTitleField
          initialTitle={lecture.title_zh}
          initialChapter={lecture.chapter}
          initialPageLabel={lecture.page_label}
          chapterPlaceholder={meta.chapterPlaceholder}
          onClose={() => setShowEditMeta(false)}
          onSave={(values) => onUpdateLectureMeta(lecture.sync_id, values)}
        />
      )}

      <MathTermDrawer
        state={termLookup}
        subjectType={subjectType}
        canSaveTerm={isComm && Boolean(onSaveTerm)}
        isAlreadySaved={isDrawerTermSaved}
        onSaveTerm={
          onSaveTerm
            ? (term) => onSaveTerm(course.sync_id, lecture.sync_id, term)
            : undefined
        }
        onApplyCustomMeaning={
          onApplyCustomTermMeaning
            ? async (updatedTerm, previousTermZh) => {
                await onApplyCustomTermMeaning({
                  courseSyncId: course.sync_id,
                  lectureSyncId: lecture.sync_id,
                  subjectType,
                  updatedTerm,
                  previousTermZh,
                });
                updateMathTermLookupCache(
                  updatedTerm,
                  termLookup?.contextSentence ?? "",
                  subjectType
                );
                setTermLookup((prev) =>
                  prev
                    ? {
                        ...prev,
                        result: updatedTerm,
                        sourceLabel: "page",
                      }
                    : null
                );
              }
            : undefined
        }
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
              alt={`放大檢視${meta.shortTitle}講義原頁`}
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
