import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  BookOpenCheck,
  Edit3,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Volume2,
} from "lucide-react";
import { EditPageMetaModal } from "../components/EditPageMetaModal";
import { MathCourseModal } from "../components/MathCourseModal";
import { MathText } from "../components/MathText";
import { decodeCommDiagrams, decodeMathFormulas } from "../lib/mathSyncService";
import { compareChapterAndPage, normalizePageLabel } from "../lib/pageLabel";
import { speakEnglish } from "../lib/tts";
import {
  MATH_DIFFICULTY_LABELS,
  MATH_MASTERY_LABELS,
  MATH_PROBLEM_TYPE_LABELS,
  normalizeProblemType,
  normalizeSubjectType,
  SUBJECT_META,
  type MathCourseRow,
  type MathLectureRow,
  type MathProblemRow,
  type SubjectTermRow,
  type SubjectType,
} from "../types/mathModels";

interface MathCourseDetailPageProps {
  subjectType: SubjectType;
  courses: MathCourseRow[];
  lectures: MathLectureRow[];
  problems: MathProblemRow[];
  terms: SubjectTermRow[];
  onUpdateCourse: (
    syncId: string,
    title: string,
    subtitle: string,
    colorHex: string
  ) => Promise<void>;
  onDeleteCourse: (syncId: string) => Promise<void>;
  onUpdateLectureMeta?: (
    lectureSyncId: string,
    patch: { titleZh: string; chapter: string; pageLabel: string }
  ) => Promise<void>;
  onDeleteLecture: (lectureSyncId: string) => Promise<void>;
  onToggleProblemStar: (problem: MathProblemRow) => Promise<void>;
  onDeleteProblem: (problemSyncId: string) => Promise<void>;
  onToggleTermStar: (term: SubjectTermRow) => Promise<void>;
  onDeleteTerm: (termSyncId: string) => Promise<void>;
}

type ProblemFilter = "ALL" | "CONCEPT_MCQ" | "CALCULATION" | "WRONG" | "DUE" | "STARRED";
type TermFilter = "ALL" | "DUE" | "WRONG" | "STARRED";

export const MathCourseDetailPage: React.FC<MathCourseDetailPageProps> = ({
  subjectType,
  courses,
  lectures,
  problems,
  terms,
  onUpdateCourse,
  onDeleteCourse,
  onUpdateLectureMeta,
  onDeleteLecture,
  onToggleProblemStar,
  onDeleteProblem,
  onToggleTermStar,
  onDeleteTerm,
}) => {
  const { courseId } = useParams();
  const navigate = useNavigate();
  const meta = SUBJECT_META[subjectType];
  const prefix = meta.routePrefix;
  const isComm = subjectType === "COMM";
  const subjectParam = isComm ? "comm" : "math";

  const [tab, setTab] = useState<"lectures" | "problems" | "terms">("lectures");
  const [problemFilter, setProblemFilter] = useState<ProblemFilter>("ALL");
  const [problemQuery, setProblemQuery] = useState("");
  const [termFilter, setTermFilter] = useState<TermFilter>("ALL");
  const [termQuery, setTermQuery] = useState("");
  const [showEdit, setShowEdit] = useState(false);
  const [editingLecture, setEditingLecture] = useState<MathLectureRow | null>(null);

  useEffect(() => {
    setTab("lectures");
    setProblemFilter("ALL");
    setProblemQuery("");
    setTermFilter("ALL");
    setTermQuery("");
  }, [courseId, subjectType]);

  const course = useMemo(() => courses.find((c) => c.sync_id === courseId), [courses, courseId]);
  const courseLectures = useMemo(
    () =>
      lectures
        .filter((l) => l.course_sync_id === courseId)
        .sort(compareChapterAndPage),
    [lectures, courseId]
  );
  const courseProblems = useMemo(
    () => problems.filter((p) => p.course_sync_id === courseId),
    [problems, courseId]
  );
  const courseTerms = useMemo(
    () => terms.filter((t) => t.course_sync_id === courseId),
    [terms, courseId]
  );

  const showTermsTab =
    isComm ||
    (course ? normalizeSubjectType(course.subject_type) === "COMM" : false) ||
    courseTerms.length > 0;

  const filterCounts = useMemo(() => {
    const now = Date.now();
    return {
      ALL: courseProblems.length,
      CONCEPT_MCQ: courseProblems.filter(
        (p) => normalizeProblemType(p.problem_type) === "CONCEPT_MCQ"
      ).length,
      CALCULATION: courseProblems.filter(
        (p) => normalizeProblemType(p.problem_type) === "CALCULATION"
      ).length,
      WRONG: courseProblems.filter((p) => p.wrong_count > 0).length,
      DUE: courseProblems.filter((p) => p.next_review_at <= now).length,
      STARRED: courseProblems.filter((p) => p.is_starred).length,
    };
  }, [courseProblems]);

  const termCounts = useMemo(() => {
    const now = Date.now();
    return {
      ALL: courseTerms.length,
      DUE: courseTerms.filter((t) => t.next_review_at <= now).length,
      WRONG: courseTerms.filter((t) => t.wrong_count > 0).length,
      STARRED: courseTerms.filter((t) => t.is_starred).length,
    };
  }, [courseTerms]);

  const filteredProblems = useMemo(() => {
    const now = Date.now();
    const q = problemQuery.trim().toLowerCase();
    return courseProblems.filter((p) => {
      if (problemFilter === "CONCEPT_MCQ" && normalizeProblemType(p.problem_type) !== "CONCEPT_MCQ")
        return false;
      if (problemFilter === "CALCULATION" && normalizeProblemType(p.problem_type) !== "CALCULATION")
        return false;
      if (problemFilter === "WRONG" && p.wrong_count <= 0) return false;
      if (problemFilter === "DUE" && p.next_review_at > now) return false;
      if (problemFilter === "STARRED" && !p.is_starred) return false;
      if (!q) return true;
      return (
        p.problem_label.toLowerCase().includes(q) ||
        p.topic_tag.toLowerCase().includes(q) ||
        p.statement_zh_latex.toLowerCase().includes(q) ||
        p.statement_en_latex.toLowerCase().includes(q)
      );
    });
  }, [courseProblems, problemFilter, problemQuery]);

  const filteredTerms = useMemo(() => {
    const now = Date.now();
    const q = termQuery.trim().toLowerCase();
    return courseTerms.filter((t) => {
      if (termFilter === "DUE" && t.next_review_at > now) return false;
      if (termFilter === "WRONG" && t.wrong_count <= 0) return false;
      if (termFilter === "STARRED" && !t.is_starred) return false;
      if (!q) return true;
      return (
        t.acronym.toLowerCase().includes(q) ||
        t.term_en.toLowerCase().includes(q) ||
        t.term_zh.toLowerCase().includes(q) ||
        t.system_role_zh.toLowerCase().includes(q)
      );
    });
  }, [courseTerms, termFilter, termQuery]);

  if (!course) {
    return (
      <div className="card" style={{ textAlign: "center", padding: 40 }}>
        <p>找不到此{meta.shortTitle}課程，可能已被刪除。</p>
        <button
          type="button"
          className="btn btn-outline"
          onClick={() => navigate(`/?subject=${subjectParam}`)}
        >
          返回我的書庫
        </button>
      </div>
    );
  }

  const problemFilterChips: Array<{ id: ProblemFilter; label: string }> = isComm
    ? [
        { id: "ALL", label: `全部（${filterCounts.ALL}）` },
        { id: "CONCEPT_MCQ", label: `觀念選擇（${filterCounts.CONCEPT_MCQ}）` },
        { id: "CALCULATION", label: `工程計算（${filterCounts.CALCULATION}）` },
        { id: "WRONG", label: `錯題本（${filterCounts.WRONG}）` },
        { id: "DUE", label: `待複習（${filterCounts.DUE}）` },
        { id: "STARRED", label: `星號（${filterCounts.STARRED}）` },
      ]
    : [
        { id: "ALL", label: `全部（${filterCounts.ALL}）` },
        { id: "WRONG", label: `錯題本（${filterCounts.WRONG}）` },
        { id: "DUE", label: `待複習（${filterCounts.DUE}）` },
        { id: "STARRED", label: `星號（${filterCounts.STARRED}）` },
      ];

  return (
    <div>
      <div className="page-header">
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <button
            type="button"
            className="icon-btn"
            onClick={() => navigate(`/?subject=${subjectParam}`)}
          >
            <ArrowLeft size={20} />
          </button>
          <div>
            <h2 className="page-title">{course.title}</h2>
            {course.subtitle && <p className="page-subtitle">{course.subtitle}</p>}
          </div>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {courseProblems.length > 0 && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() =>
                navigate(
                  `/study?subject=${subjectParam}&tab=problems&courseId=${course.sync_id}&mode=DUE`
                )
              }
            >
              <BookOpenCheck size={16} /> 複習本課題目
            </button>
          )}
          {showTermsTab && courseTerms.length > 0 && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() =>
                navigate(
                  `/study?subject=comm&tab=terms&courseId=${course.sync_id}&mode=DUE`
                )
              }
            >
              <Sparkles size={16} /> 縮寫術語測驗（{courseTerms.length}）
            </button>
          )}
          {filterCounts.WRONG > 0 && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() =>
                navigate(
                  `/study?subject=${subjectParam}&tab=problems&courseId=${course.sync_id}&mode=WRONG`
                )
              }
            >
              <AlertCircle size={16} /> 錯題專攻（{filterCounts.WRONG}）
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary"
            onClick={() =>
              navigate(`/scan?target=${subjectType}&courseId=${course.sync_id}`)
            }
          >
            <Upload size={16} /> 匯入講義／PDF
          </button>
          <button type="button" className="btn btn-outline" onClick={() => setShowEdit(true)}>
            <Edit3 size={16} /> 編輯課程
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={async () => {
              if (
                !window.confirm(
                  `確定刪除「${course.title}」及其底下所有講義、題目${showTermsTab ? "與縮寫術語卡" : ""}？`
                )
              ) {
                return;
              }
              await onDeleteCourse(course.sync_id);
              navigate(`/?subject=${subjectParam}`);
            }}
          >
            <Trash2 size={16} /> 刪除
          </button>
        </div>
      </div>

      <div style={{ display: "flex", gap: 10, marginBottom: 18, flexWrap: "wrap" }}>
        <button
          type="button"
          className={`chip ${tab === "lectures" ? "active" : ""}`}
          onClick={() => setTab("lectures")}
        >
          講義頁（{courseLectures.length}）
        </button>
        <button
          type="button"
          className={`chip ${tab === "problems" ? "active" : ""}`}
          onClick={() => setTab("problems")}
        >
          課程題庫（{courseProblems.length}）
        </button>
        {showTermsTab && (
          <button
            type="button"
            className={`chip ${tab === "terms" ? "active" : ""}`}
            onClick={() => setTab("terms")}
          >
            縮寫與術語卡庫（{courseTerms.length}）
          </button>
        )}
      </div>

      {tab === "lectures" &&
        (courseLectures.length === 0 ? (
          <div
            className="card"
            style={{ textAlign: "center", padding: 36, color: "var(--text-muted)" }}
          >
            這門課程還沒有已翻譯的講義頁，點擊右上角「匯入講義／PDF」即可開始！
          </div>
        ) : (
          <div style={{ display: "grid", gap: 14 }}>
            {courseLectures.map((lecture) => {
              const normalizedPage = normalizePageLabel(lecture.page_label);
              const loc = [lecture.chapter, normalizedPage].filter(Boolean).join(" ・ ");
              const formulas = decodeMathFormulas(lecture.formulas_json);
              const diagrams = decodeCommDiagrams(lecture.diagrams_json);
              const linkedCount = courseProblems.filter(
                (p) => p.lecture_sync_id === lecture.sync_id
              ).length;

              return (
                <div
                  key={lecture.sync_id}
                  className="card"
                  style={{ cursor: "pointer" }}
                  onClick={() =>
                    navigate(`${prefix}/courses/${course.sync_id}/lectures/${lecture.sync_id}`)
                  }
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      justifyContent: "space-between",
                      gap: 8,
                    }}
                  >
                    <div>
                      <strong style={{ fontSize: "1.08rem" }}>
                        {lecture.title_zh || loc || `${meta.shortTitle}講義筆記`}
                      </strong>
                      {loc && (
                        <div style={{ fontSize: "0.84rem", color: "var(--text-muted)", marginTop: 2 }}>
                          {loc}
                        </div>
                      )}
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                      {onUpdateLectureMeta && (
                        <button
                          type="button"
                          className="icon-btn"
                          title="編輯章節與頁數"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingLecture(lecture);
                          }}
                        >
                          <Edit3 size={16} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="icon-btn"
                        title="刪除此講義頁"
                        onClick={async (e) => {
                          e.stopPropagation();
                          if (
                            !window.confirm(
                              "確定刪除此講義頁？（已收錄的練習題與縮寫術語卡將保留）"
                            )
                          ) {
                            return;
                          }
                          await onDeleteLecture(lecture.sync_id);
                        }}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>

                  {lecture.summary_zh && (
                    <div style={{ margin: "8px 0", fontSize: "0.94rem" }}>
                      <MathText text={lecture.summary_zh} />
                    </div>
                  )}

                  <div className="badge-row" style={{ marginTop: 8 }}>
                    {diagrams.length > 0 && (
                      <span className="badge badge-comm-mcq">
                        {diagrams.length} 張方塊圖／頻譜
                      </span>
                    )}
                    {formulas.length > 0 && (
                      <span className="badge badge-mastered">{formulas.length} 條重點公式</span>
                    )}
                    {linkedCount > 0 && (
                      <span className="badge badge-new">{linkedCount} 題收錄題目</span>
                    )}
                    <span
                      style={{
                        fontSize: "0.82rem",
                        color: "var(--secondary)",
                        fontWeight: 600,
                        marginLeft: "auto",
                      }}
                    >
                      進入雙欄對照閱讀與專有名詞點查 →
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        ))}

      {tab === "problems" && (
        <div style={{ display: "grid", gap: 14 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              flexWrap: "wrap",
            }}
          >
            <div className="badge-row">
              {problemFilterChips.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={`chip ${problemFilter === f.id ? "active" : ""}`}
                  onClick={() => setProblemFilter(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {courseProblems.length > 0 && (
              <div style={{ position: "relative", minWidth: 220, flex: "0 1 300px" }}>
                <Search
                  size={16}
                  style={{
                    position: "absolute",
                    left: 12,
                    top: "50%",
                    transform: "translateY(-50%)",
                    color: "var(--text-muted)",
                  }}
                />
                <input
                  className="input"
                  value={problemQuery}
                  onChange={(e) => setProblemQuery(e.target.value)}
                  placeholder="搜尋題號、觀念標籤或題目..."
                  style={{ paddingLeft: 36, paddingTop: 7, paddingBottom: 7 }}
                />
              </div>
            )}
          </div>

          {filteredProblems.length === 0 ? (
            <div
              className="card"
              style={{ textAlign: "center", padding: 36, color: "var(--text-muted)" }}
            >
              目前篩選條件下沒有符合的題目。
            </div>
          ) : (
            <div style={{ display: "grid", gap: 12 }}>
              {filteredProblems.map((prob) => {
                const pType = normalizeProblemType(prob.problem_type);
                const isMcq = pType === "CONCEPT_MCQ";
                return (
                  <div
                    key={prob.sync_id}
                    className="card"
                    style={{ cursor: "pointer", display: "grid", gap: 8 }}
                    onClick={() => navigate(`${prefix}/problems/${prob.sync_id}`)}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                      }}
                    >
                      <div className="badge-row">
                        <strong style={{ fontSize: "1.02rem" }}>
                          {prob.problem_label || `${meta.shortTitle}練習題`}
                        </strong>
                        {(isComm || isMcq) && (
                          <span className={`badge ${isMcq ? "badge-comm-mcq" : "badge-new"}`}>
                            {MATH_PROBLEM_TYPE_LABELS[pType]}
                          </span>
                        )}
                        {prob.topic_tag && <span className="badge badge-new">{prob.topic_tag}</span>}
                        <span className="badge badge-cefr">
                          {MATH_DIFFICULTY_LABELS[prob.difficulty] ?? prob.difficulty}
                        </span>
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
                        {prob.source_problem_sync_id && (
                          <span
                            className="badge"
                            style={{
                              background: "var(--surface-variant)",
                              color: "var(--text-muted)",
                            }}
                          >
                            AI 變題
                          </span>
                        )}
                      </div>

                      <div style={{ display: "flex", gap: 4 }}>
                        <button
                          type="button"
                          className="icon-btn"
                          title="星號收藏"
                          onClick={(e) => {
                            e.stopPropagation();
                            void onToggleProblemStar(prob);
                          }}
                        >
                          <Star
                            size={17}
                            fill={prob.is_starred ? "var(--secondary)" : "none"}
                            color={prob.is_starred ? "var(--secondary)" : "currentColor"}
                          />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          title="刪除題目"
                          onClick={async (e) => {
                            e.stopPropagation();
                            if (!window.confirm("確定刪除此練習題？")) return;
                            await onDeleteProblem(prob.sync_id);
                          }}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </div>

                    <div style={{ fontSize: "0.95rem" }}>
                      <MathText text={prob.statement_zh_latex || prob.statement_en_latex} />
                    </div>
                    <div
                      style={{ fontSize: "0.82rem", color: "var(--secondary)", fontWeight: 600 }}
                    >
                      {isMcq
                        ? "點擊進入互動觀念選擇題、各選項詳解與系統比較表 →"
                        : "點擊進入分步詳解、手寫算式 AI 批改與變題練習 →"}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === "terms" && showTermsTab && (
        <div style={{ display: "grid", gap: 14 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              flexWrap: "wrap",
            }}
          >
            <div className="badge-row">
              {(
                [
                  { id: "ALL", label: `全部（${termCounts.ALL}）` },
                  { id: "DUE", label: `待複習（${termCounts.DUE}）` },
                  { id: "WRONG", label: `錯題（${termCounts.WRONG}）` },
                  { id: "STARRED", label: `星號（${termCounts.STARRED}）` },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={`chip ${termFilter === f.id ? "active" : ""}`}
                  onClick={() => setTermFilter(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              {courseTerms.length > 0 && (
                <>
                  <div style={{ position: "relative", minWidth: 210 }}>
                    <Search
                      size={16}
                      style={{
                        position: "absolute",
                        left: 12,
                        top: "50%",
                        transform: "translateY(-50%)",
                        color: "var(--text-muted)",
                      }}
                    />
                    <input
                      className="input"
                      value={termQuery}
                      onChange={(e) => setTermQuery(e.target.value)}
                      placeholder="搜尋縮寫、英文全稱或中文譯名..."
                      style={{ paddingLeft: 36, paddingTop: 7, paddingBottom: 7 }}
                    />
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() =>
                      navigate(
                        `/study?subject=comm&tab=terms&courseId=${course.sync_id}&mode=ALL`
                      )
                    }
                  >
                    <Sparkles size={16} /> 立即開考本課縮寫
                  </button>
                </>
              )}
            </div>
          </div>

          {filteredTerms.length === 0 ? (
            <div
              className="card"
              style={{ textAlign: "center", padding: 36, color: "var(--text-muted)" }}
            >
              {courseTerms.length === 0
                ? "此課程尚未收錄縮寫與術語卡，匯入通訊講義並在「公式與縮寫」分頁勾選即可自動收錄！"
                : "目前篩選條件下沒有符合的縮寫術語卡。"}
            </div>
          ) : (
            <div style={{ display: "grid", gap: 12 }}>
              {filteredTerms.map((term) => (
                <div key={term.sync_id} className="card" style={{ display: "grid", gap: 8 }}>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      justifyContent: "space-between",
                      gap: 10,
                    }}
                  >
                    <div className="badge-row">
                      {term.acronym && (
                        <span className="badge comm-acronym-badge">{term.acronym}</span>
                      )}
                      <strong style={{ fontSize: "1.04rem" }}>{term.term_en}</strong>
                      {term.term_zh && (
                        <span className="badge badge-mastered">{term.term_zh}</span>
                      )}
                      <span
                        className={`badge ${
                          term.mastery_state === "MASTERED"
                            ? "badge-mastered"
                            : term.mastery_state === "LEARNING"
                              ? "badge-learning"
                              : "badge-new"
                        }`}
                      >
                        {MATH_MASTERY_LABELS[term.mastery_state]}
                      </span>
                      {term.wrong_count > 0 && (
                        <span className="badge badge-danger-soft">錯 {term.wrong_count} 次</span>
                      )}
                    </div>

                    <div style={{ display: "flex", gap: 4, flexShrink: 0 }}>
                      <button
                        type="button"
                        className="icon-btn"
                        title="朗讀英文術語"
                        onClick={() => speakEnglish(term.term_en)}
                      >
                        <Volume2 size={16} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        title={term.is_starred ? "取消星號收藏" : "加入星號收藏"}
                        onClick={() => void onToggleTermStar(term)}
                      >
                        <Star
                          size={17}
                          fill={term.is_starred ? "var(--secondary)" : "none"}
                          color={term.is_starred ? "var(--secondary)" : "currentColor"}
                        />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        title="刪除術語卡"
                        onClick={async () => {
                          if (!window.confirm(`確定刪除縮寫術語「${term.acronym || term.term_en}」？`))
                            return;
                          await onDeleteTerm(term.sync_id);
                        }}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>

                  {term.system_role_zh && (
                    <div className="comm-role-box">
                      <MathText text={term.system_role_zh} />
                    </div>
                  )}

                  {term.example_formula_latex && (
                    <div className="math-formula-box">
                      <MathText
                        text={term.example_formula_latex}
                        displayMode="formula-block"
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {onUpdateLectureMeta && editingLecture && (
        <EditPageMetaModal
          open={Boolean(editingLecture)}
          modalTitle="編輯講義標題、章節與頁數"
          showTitleField
          initialTitle={editingLecture.title_zh}
          initialChapter={editingLecture.chapter}
          initialPageLabel={editingLecture.page_label}
          chapterPlaceholder={meta.chapterPlaceholder}
          onClose={() => setEditingLecture(null)}
          onSave={(values) => onUpdateLectureMeta(editingLecture.sync_id, values)}
        />
      )}

      {showEdit && (
        <MathCourseModal
          subjectType={subjectType}
          titleText={`編輯${meta.shortTitle}課程`}
          confirmLabel="儲存修改"
          initialTitle={course.title}
          initialSubtitle={course.subtitle}
          initialColor={course.cover_color_hex}
          onClose={() => setShowEdit(false)}
          onSubmit={(title, subtitle, color) =>
            onUpdateCourse(course.sync_id, title, subtitle, color)
          }
        />
      )}
    </div>
  );
};
