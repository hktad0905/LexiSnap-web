import React, { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, BookOpen, Trash2 } from "lucide-react";
import {
  MathProblemWorkbench,
  type MathProblemRatingPayload,
} from "../components/MathProblemWorkbench";
import { problemRowToExtracted } from "../lib/mathSyncService";
import type { SrsScheduleResult } from "../lib/quizEngine";
import {
  SUBJECT_META,
  type ExtractedMathProblem,
  type MathCourseRow,
  type MathLectureRow,
  type MathProblemRow,
  type SubjectType,
} from "../types/mathModels";

interface MathProblemStudyPageProps {
  subjectType: SubjectType;
  courses: MathCourseRow[];
  lectures: MathLectureRow[];
  problems: MathProblemRow[];
  onToggleStar: (problem: MathProblemRow) => Promise<void>;
  onDeleteProblem: (problemSyncId: string) => Promise<void>;
  onSaveVariant: (
    courseSyncId: string,
    sourceProblemSyncId: string,
    variant: ExtractedMathProblem
  ) => Promise<void>;
  onSubmitReview: (
    problem: MathProblemRow,
    payload: MathProblemRatingPayload
  ) => Promise<SrsScheduleResult>;
}

export const MathProblemStudyPage: React.FC<MathProblemStudyPageProps> = ({
  subjectType,
  courses,
  lectures,
  problems,
  onToggleStar,
  onDeleteProblem,
  onSaveVariant,
  onSubmitReview,
}) => {
  const { problemId } = useParams();
  const navigate = useNavigate();
  const meta = SUBJECT_META[subjectType];
  const prefix = meta.routePrefix;
  const libraryRoute = `/?subject=${subjectType === "COMM" ? "comm" : "math"}`;

  const [submitting, setSubmitting] = useState(false);
  const [lastScheduleNote, setLastScheduleNote] = useState<string | null>(null);

  const problem = useMemo(
    () => problems.find((p) => p.sync_id === problemId),
    [problems, problemId]
  );
  const course = useMemo(
    () => (problem ? courses.find((c) => c.sync_id === problem.course_sync_id) : undefined),
    [courses, problem]
  );
  const lecture = useMemo(
    () =>
      problem?.lecture_sync_id
        ? lectures.find((l) => l.sync_id === problem.lecture_sync_id)
        : undefined,
    [lectures, problem]
  );

  const extracted = useMemo(() => (problem ? problemRowToExtracted(problem) : null), [problem]);

  if (!problem || !extracted) {
    return (
      <div className="card" style={{ textAlign: "center", padding: 40 }}>
        <p>找不到這道{meta.shortTitle}題目，可能已被刪除。</p>
        <button type="button" className="btn btn-outline" onClick={() => navigate(libraryRoute)}>
          返回我的書庫
        </button>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 880, margin: "0 auto" }}>
      <div className="page-header">
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <button
            type="button"
            className="icon-btn"
            onClick={() =>
              navigate(course ? `${prefix}/courses/${course.sync_id}` : libraryRoute)
            }
          >
            <ArrowLeft size={20} />
          </button>
          <div>
            <h2 className="page-title">
              {problem.problem_label || `${meta.shortTitle}題目深度練習`}
            </h2>
            <p className="page-subtitle">
              {[course?.title, lecture?.title_zh || lecture?.page_label]
                .filter(Boolean)
                .join(" ・ ")}
            </p>
          </div>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {course && lecture && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() =>
                navigate(`${prefix}/courses/${course.sync_id}/lectures/${lecture.sync_id}`)
              }
            >
              <BookOpen size={16} /> 檢視來源講義
            </button>
          )}
          <button
            type="button"
            className="btn btn-danger"
            onClick={async () => {
              if (!window.confirm("確定刪除此題目？")) return;
              await onDeleteProblem(problem.sync_id);
              navigate(course ? `${prefix}/courses/${course.sync_id}` : libraryRoute);
            }}
          >
            <Trash2 size={16} /> 刪除題目
          </button>
        </div>
      </div>

      {lastScheduleNote && (
        <div className="auth-feedback is-info" style={{ marginBottom: 16 }}>
          {lastScheduleNote}
        </div>
      )}

      <MathProblemWorkbench
        problem={extracted}
        problemRow={problem}
        courseTitle={course?.title}
        subjectType={subjectType}
        enableVariantGenerator
        onToggleStar={() => onToggleStar(problem)}
        onSaveVariantToCourse={(variant) =>
          onSaveVariant(problem.course_sync_id, problem.sync_id, variant)
        }
        isRatingSubmitting={submitting}
        onRate={async (payload) => {
          setSubmitting(true);
          try {
            const schedule = await onSubmitReview(problem, payload);
            setLastScheduleNote(
              payload.rating === "AGAIN"
                ? "已標記為錯題並累計錯題次數，排定 10 分鐘後再複習（已同步雲端）。"
                : `已更新熟練度與 SM-2 排程，下次複習時間：${schedule.intervalLabelZh}後（已同步雲端）。`
            );
          } finally {
            setSubmitting(false);
          }
        }}
      />
    </div>
  );
};
