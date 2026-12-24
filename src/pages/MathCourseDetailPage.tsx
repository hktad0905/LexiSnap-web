import React, { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  BookOpenCheck,
  Edit3,
  Search,
  Star,
  Trash2,
  Upload,
} from "lucide-react";
import { MathCourseModal } from "../components/MathCourseModal";
import { MathText } from "../components/MathText";
import { decodeMathFormulas } from "../lib/mathSyncService";
import {
  MATH_DIFFICULTY_LABELS,
  MATH_MASTERY_LABELS,
  type MathCourseRow,
  type MathLectureRow,
  type MathProblemRow,
} from "../types/mathModels";

interface MathCourseDetailPageProps {
  courses: MathCourseRow[];
  lectures: MathLectureRow[];
  problems: MathProblemRow[];
  onUpdateCourse: (
    syncId: string,
    title: string,
    subtitle: string,
    colorHex: string
  ) => Promise<void>;
  onDeleteCourse: (syncId: string) => Promise<void>;
  onDeleteLecture: (lectureSyncId: string) => Promise<void>;
  onToggleProblemStar: (problem: MathProblemRow) => Promise<void>;
  onDeleteProblem: (problemSyncId: string) => Promise<void>;
}

type ProblemFilter = "ALL" | "WRONG" | "DUE" | "STARRED";

export const MathCourseDetailPage: React.FC<MathCourseDetailPageProps> = ({
  courses,
  lectures,
  problems,
  onUpdateCourse,
  onDeleteCourse,
  onDeleteLecture,
  onToggleProblemStar,
  onDeleteProblem,
}) => {
  const { courseId } = useParams();
  const navigate = useNavigate();
  const [tab, setTab] = useState<"lectures" | "problems">("lectures");
  const [problemFilter, setProblemFilter] = useState<ProblemFilter>("ALL");
  const [problemQuery, setProblemQuery] = useState("");
  const [showEdit, setShowEdit] = useState(false);

  const course = useMemo(() => courses.find((c) => c.sync_id === courseId), [courses, courseId]);
  const courseLectures = useMemo(
    () => lectures.filter((l) => l.course_sync_id === courseId),
    [lectures, courseId]
  );
  const courseProblems = useMemo(
    () => problems.filter((p) => p.course_sync_id === courseId),
    [problems, courseId]
  );

  const filterCounts = useMemo(() => {
    const now = Date.now();
    return {
      ALL: courseProblems.length,
      WRONG: courseProblems.filter((p) => p.wrong_count > 0).length,
      DUE: courseProblems.filter((p) => p.next_review_at <= now).length,
      STARRED: courseProblems.filter((p) => p.is_starred).length,
    };
  }, [courseProblems]);

  const filteredProblems = useMemo(() => {
    const now = Date.now();
    const q = problemQuery.trim().toLowerCase();
    return courseProblems.filter((p) => {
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

  if (!course) {
    return (
      <div className="card" style={{ textAlign: "center", padding: 40 }}>
        <p>找不到此數學課程，可能已被刪除。</p>
        <button type="button" className="btn btn-outline" onClick={() => navigate("/math")}>
          返回數學課程列表
        </button>
      </div>
    );
  }

  return (
    <div>
      <div className="page-header">
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <button type="button" className="icon-btn" onClick={() => navigate("/math")}>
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
              onClick={() => navigate(`/math/review?courseId=${course.sync_id}&mode=DUE`)}
            >
              <BookOpenCheck size={16} /> 複習本課題目
            </button>
          )}
          {filterCounts.WRONG > 0 && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => navigate(`/math/review?courseId=${course.sync_id}&mode=WRONG`)}
            >
              <AlertCircle size={16} /> 錯題專攻（{filterCounts.WRONG}）
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => navigate(`/math/upload?courseId=${course.sync_id}`)}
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
              if (!window.confirm(`確定刪除「${course.title}」及其底下所有講義與題目？`)) return;
              await onDeleteCourse(course.sync_id);
              navigate("/math");
            }}
          >
            <Trash2 size={16} /> 刪除
          </button>
        </div>
      </div>

      <div style={{ display: "flex", gap: 10, marginBottom: 18 }}>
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
      </div>

      {tab === "lectures" ? (
        courseLectures.length === 0 ? (
          <div className="card" style={{ textAlign: "center", padding: 36, color: "var(--text-muted)" }}>
            這門課程還沒有已翻譯的講義頁，點擊右上角「匯入講義／PDF」即可開始！
          </div>
        ) : (
          <div style={{ display: "grid", gap: 14 }}>
            {courseLectures.map((lecture) => {
              const loc = [lecture.chapter, lecture.page_label].filter(Boolean).join(" ・ ");
              const formulas = decodeMathFormulas(lecture.formulas_json);
              const linkedCount = courseProblems.filter(
                (p) => p.lecture_sync_id === lecture.sync_id
              ).length;

              return (
                <div
                  key={lecture.sync_id}
                  className="card"
                  style={{ cursor: "pointer" }}
                  onClick={() =>
                    navigate(`/math/courses/${course.sync_id}/lectures/${lecture.sync_id}`)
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
                        {lecture.title_zh || loc || "數學講義筆記"}
                      </strong>
                      {loc && (
                        <div style={{ fontSize: "0.84rem", color: "var(--text-muted)", marginTop: 2 }}>
                          {loc}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      className="icon-btn"
                      title="刪除此講義頁"
                      onClick={async (e) => {
                        e.stopPropagation();
                        if (!window.confirm("確定刪除此講義頁？（已收錄的練習題將保留）")) return;
                        await onDeleteLecture(lecture.sync_id);
                      }}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>

                  {lecture.summary_zh && (
                    <div style={{ margin: "8px 0", fontSize: "0.94rem" }}>
                      <MathText text={lecture.summary_zh} />
                    </div>
                  )}

                  <div className="badge-row" style={{ marginTop: 8 }}>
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
        )
      ) : (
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
                  { id: "ALL", label: `全部（${filterCounts.ALL}）` },
                  { id: "WRONG", label: `錯題本（${filterCounts.WRONG}）` },
                  { id: "DUE", label: `待複習（${filterCounts.DUE}）` },
                  { id: "STARRED", label: `星號（${filterCounts.STARRED}）` },
                ] as const
              ).map((f) => (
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
            <div className="card" style={{ textAlign: "center", padding: 36, color: "var(--text-muted)" }}>
              目前篩選條件下沒有符合的題目。
            </div>
          ) : (
            <div style={{ display: "grid", gap: 12 }}>
              {filteredProblems.map((prob) => (
                <div
                  key={prob.sync_id}
                  className="card"
                  style={{ cursor: "pointer", display: "grid", gap: 8 }}
                  onClick={() => navigate(`/math/problems/${prob.sync_id}`)}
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
                        {prob.problem_label || "數學練習題"}
                      </strong>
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
                        <span className="badge" style={{ background: "var(--surface-variant)", color: "var(--text-muted)" }}>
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
                  <div style={{ fontSize: "0.82rem", color: "var(--secondary)", fontWeight: 600 }}>
                    點擊進入分步詳解、手寫算式 AI 批改與變題練習 →
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {showEdit && (
        <MathCourseModal
          titleText="編輯數學課程"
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
