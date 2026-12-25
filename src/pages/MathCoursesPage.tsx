import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertCircle,
  BookOpenCheck,
  Edit3,
  Plus,
  Radio,
  Search,
  Sigma,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { MathCourseModal } from "../components/MathCourseModal";
import {
  normalizeSubjectType,
  SUBJECT_META,
  type MathCourseRow,
  type MathLectureRow,
  type MathProblemRow,
  type SubjectTermRow,
  type SubjectType,
} from "../types/mathModels";

interface MathCoursesPageProps {
  subjectType: SubjectType;
  courses: MathCourseRow[];
  lectures: MathLectureRow[];
  problems: MathProblemRow[];
  terms: SubjectTermRow[];
  embedded?: boolean;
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
  subjectType,
  courses,
  lectures,
  problems,
  terms,
  embedded = false,
  onCreateCourse,
  onUpdateCourse,
  onDeleteCourse,
}) => {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [editingCourse, setEditingCourse] = useState<MathCourseRow | null>(null);

  const meta = SUBJECT_META[subjectType];
  const prefix = meta.routePrefix;
  const isComm = subjectType === "COMM";

  const subjectCourses = useMemo(
    () => courses.filter((c) => normalizeSubjectType(c.subject_type) === subjectType),
    [courses, subjectType]
  );

  const courseIdSet = useMemo(
    () => new Set(subjectCourses.map((c) => c.sync_id)),
    [subjectCourses]
  );

  const subjectLectures = useMemo(
    () => lectures.filter((l) => courseIdSet.has(l.course_sync_id)),
    [lectures, courseIdSet]
  );

  const subjectProblems = useMemo(
    () => problems.filter((p) => courseIdSet.has(p.course_sync_id)),
    [problems, courseIdSet]
  );

  const subjectTerms = useMemo(
    () =>
      terms.filter(
        (t) =>
          normalizeSubjectType(t.subject_type) === subjectType &&
          courseIdSet.has(t.course_sync_id)
      ),
    [terms, subjectType, courseIdSet]
  );

  const stats = useMemo(() => {
    const now = Date.now();
    const dueCount = subjectProblems.filter((p) => p.next_review_at <= now).length;
    const wrongCount = subjectProblems.filter((p) => p.wrong_count > 0).length;
    const masteredCount = subjectProblems.filter((p) => p.mastery_state === "MASTERED").length;
    const dueTermCount = subjectTerms.filter((t) => t.next_review_at <= now).length;
    return {
      courseCount: subjectCourses.length,
      lectureCount: subjectLectures.length,
      problemCount: subjectProblems.length,
      termCount: subjectTerms.length,
      dueCount,
      dueTermCount,
      wrongCount,
      masteredCount,
    };
  }, [subjectCourses, subjectLectures, subjectProblems, subjectTerms]);

  const filteredCourses = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return subjectCourses;
    return subjectCourses.filter(
      (c) => c.title.toLowerCase().includes(q) || c.subtitle.toLowerCase().includes(q)
    );
  }, [subjectCourses, query]);

  const SubjectIcon = isComm ? Radio : Sigma;
  const studySubject = isComm ? "comm" : "math";

  const actionButtons = (
    <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
      {subjectProblems.length > 0 && (
        <button
          type="button"
          className="btn btn-outline"
          onClick={() => navigate(`/study?subject=${studySubject}&tab=problems&mode=DUE`)}
        >
          <BookOpenCheck size={16} />
          開始複習{stats.dueCount > 0 ? `（${stats.dueCount}）` : ""}
        </button>
      )}
      {isComm && (
        <button
          type="button"
          className="btn btn-outline"
          onClick={() => navigate("/study?subject=comm&tab=terms&mode=DUE")}
        >
          <Sparkles size={16} />
          縮寫術語測驗{stats.dueTermCount > 0 ? `（${stats.dueTermCount}）` : ""}
        </button>
      )}
      {stats.wrongCount > 0 && (
        <button
          type="button"
          className="btn btn-outline"
          onClick={() => navigate(`/study?subject=${studySubject}&tab=problems&mode=WRONG`)}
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
        onClick={() => navigate(`/scan?target=${subjectType}`)}
      >
        <Upload size={16} />
        匯入講義／PDF
      </button>
    </div>
  );

  return (
    <div>
      {embedded ? (
        <div className="embedded-toolbar">
          <p className="page-subtitle" style={{ margin: 0, maxWidth: 620 }}>
            {meta.hubSubtitle}
          </p>
          {actionButtons}
        </div>
      ) : (
        <div className="page-header">
          <div>
            <h2 className="page-title">{meta.hubTitle}</h2>
            <p className="page-subtitle">{meta.hubSubtitle}</p>
          </div>
          {actionButtons}
        </div>
      )}

      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-value">{stats.dueCount}</div>
          <div className="stat-label">今日待複習題目</div>
        </div>
        {isComm && (
          <div
            className="stat-card"
            style={{ cursor: "pointer" }}
            onClick={() => navigate("/study?subject=comm&tab=terms&mode=DUE")}
          >
            <div className="stat-value">{stats.dueTermCount}</div>
            <div className="stat-label">待複習縮寫術語（共 {stats.termCount} 張）</div>
          </div>
        )}
        <div className="stat-card">
          <div
            className="stat-value"
            style={{ color: stats.wrongCount > 0 ? "var(--danger)" : undefined }}
          >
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

      {subjectCourses.length > 0 && (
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
          <SubjectIcon size={44} color="var(--primary)" />
          <h3 style={{ margin: "12px 0 6px" }}>
            {query
              ? `找不到符合條件的${meta.shortTitle}課程`
              : `尚未建立任何${meta.shortTitle}課程講義本`}
          </h3>
          <p style={{ color: "var(--text-muted)", marginBottom: 18 }}>
            {query
              ? "請嘗試其他關鍵字。"
              : isComm
                ? "建立一門課程（例如「通訊系統導論 Communication Systems」），匯入原文投影片或 PDF 後即可自動拆解方塊圖與頻譜、收錄縮寫卡並生成觀念選擇題！"
                : "建立一門課程（例如「微積分 (一) Calculus I」），再匯入英文講義照片或 PDF 頁碼，即可自動逐段翻譯並收錄習題！"}
          </p>
          {!query && (
            <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setShowCreate(true)}
              >
                <Plus size={16} /> 新增第一門{meta.shortTitle}課程
              </button>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => navigate(`/scan?target=${subjectType}`)}
              >
                <Upload size={16} /> 直接匯入講義／PDF
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="book-grid">
          {filteredCourses.map((course) => {
            const courseLectures = subjectLectures.filter(
              (l) => l.course_sync_id === course.sync_id
            );
            const courseProblems = subjectProblems.filter(
              (p) => p.course_sync_id === course.sync_id
            );
            const courseTerms = subjectTerms.filter((t) => t.course_sync_id === course.sync_id);
            const courseWrong = courseProblems.filter((p) => p.wrong_count > 0).length;
            const mastered = courseProblems.filter((p) => p.mastery_state === "MASTERED").length;
            const ratio =
              courseProblems.length > 0 ? Math.round((mastered / courseProblems.length) * 100) : 0;

            return (
              <div
                key={course.sync_id}
                className="card book-card"
                onClick={() => navigate(`${prefix}/courses/${course.sync_id}`)}
              >
                <div
                  className="book-spine"
                  style={{ background: course.cover_color_hex || meta.defaultCoverHex }}
                >
                  <SubjectIcon size={24} />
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
                              `確定刪除「${course.title}」及其底下所有講義、題目${isComm ? "與縮寫術語卡" : ""}？`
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
                    {isComm ? ` ・ ${courseTerms.length} 張縮寫卡` : ""}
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
          subjectType={subjectType}
          titleText={`新增${meta.shortTitle}課程`}
          confirmLabel="建立課程"
          onClose={() => setShowCreate(false)}
          onSubmit={onCreateCourse}
        />
      )}

      {editingCourse && (
        <MathCourseModal
          subjectType={subjectType}
          titleText={`編輯${meta.shortTitle}課程`}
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
