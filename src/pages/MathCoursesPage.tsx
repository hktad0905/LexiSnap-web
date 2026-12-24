import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertCircle,
  BookOpenCheck,
  Edit3,
  Plus,
  Search,
  Sigma,
  Trash2,
  Upload,
} from "lucide-react";
import { MathCourseModal } from "../components/MathCourseModal";
import type { MathCourseRow, MathLectureRow, MathProblemRow } from "../types/mathModels";

interface MathCoursesPageProps {
  courses: MathCourseRow[];
  lectures: MathLectureRow[];
  problems: MathProblemRow[];
  onCreateCourse: (title: string, subtitle: string, colorHex: string) => Promise<void>;
  onUpdateCourse: (
    syncId: string,
    title: string,
    subtitle: string,
    colorHex: string
  ) => Promise<void>;
  onDeleteCourse: (syncId: string) => Promise<void>;
}

export const MathCoursesPage: React.FC<MathCoursesPageProps> = ({
  courses,
  lectures,
  problems,
  onCreateCourse,
  onUpdateCourse,
  onDeleteCourse,
}) => {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [editingCourse, setEditingCourse] = useState<MathCourseRow | null>(null);

  const stats = useMemo(() => {
    const now = Date.now();
    const dueCount = problems.filter((p) => p.next_review_at <= now).length;
    const wrongCount = problems.filter((p) => p.wrong_count > 0).length;
    const masteredCount = problems.filter((p) => p.mastery_state === "MASTERED").length;
    return {
      courseCount: courses.length,
      lectureCount: lectures.length,
      problemCount: problems.length,
      dueCount,
      wrongCount,
      masteredCount,
    };
  }, [courses, lectures, problems]);

  const filteredCourses = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return courses;
    return courses.filter(
      (c) => c.title.toLowerCase().includes(q) || c.subtitle.toLowerCase().includes(q)
    );
  }, [courses, query]);

  return (
    <div>
      <div className="page-header">
        <div>
          <h2 className="page-title">數學講義與解題複習</h2>
          <p className="page-subtitle">
            原文微積分／工程數學講義逐段雙語翻譯、KaTeX 公式排版、手寫算式 AI 批改與錯題複習
          </p>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {problems.length > 0 && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => navigate("/math/review?mode=DUE")}
            >
              <BookOpenCheck size={16} />
              開始複習{stats.dueCount > 0 ? `（${stats.dueCount}）` : ""}
            </button>
          )}
          {stats.wrongCount > 0 && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => navigate("/math/review?mode=WRONG")}
            >
              <AlertCircle size={16} />
              錯題專攻（{stats.wrongCount}）
            </button>
          )}
          <button type="button" className="btn btn-outline" onClick={() => setShowCreate(true)}>
            <Plus size={16} />
            新增課程
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => navigate("/math/upload")}
          >
            <Upload size={16} />
            匯入講義／PDF
          </button>
        </div>
      </div>

      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-value">{stats.dueCount}</div>
          <div className="stat-label">今日待複習題目</div>
        </div>
        <div className="stat-card">
          <div className="stat-value" style={{ color: stats.wrongCount > 0 ? "var(--danger)" : undefined }}>
            {stats.wrongCount}
          </div>
          <div className="stat-label">累積錯題本</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{stats.masteredCount}</div>
          <div className="stat-label">已掌握題目（共 {stats.problemCount} 題）</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{stats.lectureCount}</div>
          <div className="stat-label">已翻譯講義頁（{stats.courseCount} 門課程）</div>
        </div>
      </div>

      {courses.length > 0 && (
        <div style={{ position: "relative", marginBottom: 18, maxWidth: 420 }}>
          <Search
            size={17}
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
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜尋課程名稱或教材版本..."
            style={{ paddingLeft: 38 }}
          />
        </div>
      )}

      {filteredCourses.length === 0 ? (
        <div className="card" style={{ textAlign: "center", padding: "48px 20px" }}>
          <Sigma size={44} color="var(--primary)" />
          <h3 style={{ margin: "12px 0 6px" }}>
            {query ? "找不到符合條件的數學課程" : "尚未建立任何數學課程講義本"}
          </h3>
          <p style={{ color: "var(--text-muted)", marginBottom: 18 }}>
            {query
              ? "請嘗試其他關鍵字。"
              : "建立一門課程（例如「微積分 (一) Calculus I」），再匯入英文講義照片或 PDF 頁碼，即可自動逐段翻譯並收錄習題！"}
          </p>
          {!query && (
            <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setShowCreate(true)}
              >
                <Plus size={16} /> 新增第一門數學課程
              </button>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => navigate("/math/upload")}
              >
                <Upload size={16} /> 直接匯入講義／PDF
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="book-grid">
          {filteredCourses.map((course) => {
            const courseLectures = lectures.filter((l) => l.course_sync_id === course.sync_id);
            const courseProblems = problems.filter((p) => p.course_sync_id === course.sync_id);
            const courseWrong = courseProblems.filter((p) => p.wrong_count > 0).length;
            const mastered = courseProblems.filter((p) => p.mastery_state === "MASTERED").length;
            const ratio =
              courseProblems.length > 0 ? Math.round((mastered / courseProblems.length) * 100) : 0;

            return (
              <div
                key={course.sync_id}
                className="card book-card"
                onClick={() => navigate(`/math/courses/${course.sync_id}`)}
              >
                <div
                  className="book-spine"
                  style={{ background: course.cover_color_hex || "#213037" }}
                >
                  <Sigma size={24} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      justifyContent: "space-between",
                      gap: 6,
                    }}
                  >
                    <div
                      style={{
                        fontWeight: 700,
                        fontSize: "1.02rem",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {course.title}
                    </div>
                    <div style={{ display: "flex", gap: 2, flexShrink: 0 }}>
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 28, height: 28 }}
                        title="編輯課程"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingCourse(course);
                        }}
                      >
                        <Edit3 size={14} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 28, height: 28 }}
                        title="刪除課程"
                        onClick={async (e) => {
                          e.stopPropagation();
                          if (
                            !window.confirm(
                              `確定刪除「${course.title}」及其底下所有講義與數學題目？`
                            )
                          ) {
                            return;
                          }
                          await onDeleteCourse(course.sync_id);
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                  {course.subtitle && (
                    <div
                      style={{
                        fontSize: "0.85rem",
                        color: "var(--text-muted)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {course.subtitle}
                    </div>
                  )}
                  <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 6 }}>
                    {courseLectures.length} 頁講義 ・ {courseProblems.length} 題題庫
                    {courseWrong > 0 ? ` ・ ${courseWrong} 題錯題` : ""}
                  </div>
                  <div
                    style={{
                      height: 6,
                      borderRadius: 99,
                      background: "var(--surface-variant)",
                      marginTop: 8,
                      overflow: "hidden",
                    }}
                  >
                    <div
                      style={{
                        height: "100%",
                        width: `${ratio}%`,
                        background: course.cover_color_hex || "var(--primary)",
                      }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showCreate && (
        <MathCourseModal
          titleText="新增數學課程"
          confirmLabel="建立課程"
          onClose={() => setShowCreate(false)}
          onSubmit={onCreateCourse}
        />
      )}

      {editingCourse && (
        <MathCourseModal
          titleText="編輯數學課程"
          confirmLabel="儲存修改"
          initialTitle={editingCourse.title}
          initialSubtitle={editingCourse.subtitle}
          initialColor={editingCourse.cover_color_hex}
          onClose={() => setEditingCourse(null)}
          onSubmit={(title, subtitle, color) =>
            onUpdateCourse(editingCourse.sync_id, title, subtitle, color)
          }
        />
      )}
    </div>
  );
};
