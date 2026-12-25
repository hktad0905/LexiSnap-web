import React, { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  BookMarked,
  BookOpen,
  BookOpenCheck,
  GraduationCap,
  Radio,
  Sigma,
  Sparkles,
} from "lucide-react";
import type { MathProblemRatingPayload } from "../components/MathProblemWorkbench";
import type { ReviewRating, SrsScheduleResult } from "../lib/quizEngine";
import { MathReviewPage } from "./MathReviewPage";
import { ReviewQuizPage } from "./ReviewQuizPage";
import { VocabPage } from "./VocabPage";
import {
  normalizeSubjectType,
  type ExtractedMathProblem,
  type MathCourseRow,
  type MathProblemRow,
  type SubjectTermRow,
} from "../types/mathModels";
import type { BookRow, VocabEntryRow } from "../types/models";

export type StudySubject = "english" | "math" | "comm";
export type StudyTab = "quiz" | "vocab" | "problems" | "terms";

function parseStudySubject(raw: string | null): StudySubject {
  const cleaned = (raw ?? "").trim().toLowerCase();
  if (cleaned === "math" || cleaned === "comm" || cleaned === "english") {
    return cleaned;
  }
  return "english";
}

function normalizeStudyTab(subject: StudySubject, raw: string | null): StudyTab {
  const cleaned = (raw ?? "").trim().toLowerCase();
  if (subject === "english") {
    return cleaned === "vocab" ? "vocab" : "quiz";
  }
  if (subject === "math") {
    return "problems";
  }
  return cleaned === "terms" ? "terms" : "problems";
}

interface StudyCenterPageProps {
  books: BookRow[];
  vocab: VocabEntryRow[];
  mathCourses: MathCourseRow[];
  mathProblems: MathProblemRow[];
  subjectTerms: SubjectTermRow[];
  onSubmitVocabReview: (
    vocab: VocabEntryRow,
    rating: ReviewRating
  ) => Promise<SrsScheduleResult>;
  onToggleVocabStar: (v: VocabEntryRow) => Promise<void>;
  onUpdateVocab: (syncId: string, meaningZh: string, nuanceNote: string) => Promise<void>;
  onDeleteVocab: (syncId: string) => Promise<void>;
  onToggleProblemStar: (problem: MathProblemRow) => Promise<void>;
  onSaveVariant: (
    courseSyncId: string,
    sourceProblemSyncId: string,
    variant: ExtractedMathProblem
  ) => Promise<void>;
  onSubmitProblemReview: (
    problem: MathProblemRow,
    payload: MathProblemRatingPayload
  ) => Promise<{ updatedProblem: MathProblemRow; schedule: SrsScheduleResult }>;
  onSubmitTermReview: (
    term: SubjectTermRow,
    rating: ReviewRating
  ) => Promise<{ updatedTerm: SubjectTermRow; schedule: SrsScheduleResult }>;
  onToggleTermStar: (term: SubjectTermRow) => Promise<void>;
  onDeleteTerm: (termSyncId: string) => Promise<void>;
}

export const StudyCenterPage: React.FC<StudyCenterPageProps> = ({
  books,
  vocab,
  mathCourses,
  mathProblems,
  subjectTerms,
  onSubmitVocabReview,
  onToggleVocabStar,
  onUpdateVocab,
  onDeleteVocab,
  onToggleProblemStar,
  onSaveVariant,
  onSubmitProblemReview,
  onSubmitTermReview,
  onToggleTermStar,
  onDeleteTerm,
}) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialSubject = parseStudySubject(searchParams.get("subject"));
  const initialTab = normalizeStudyTab(initialSubject, searchParams.get("tab"));

  const [activeSubject, setActiveSubject] = useState<StudySubject>(initialSubject);
  const [activeTab, setActiveTab] = useState<StudyTab>(initialTab);

  // 同步 URL query 參數變化（例如從詳情頁或舊路由跳轉）
  useEffect(() => {
    const nextSubject = parseStudySubject(searchParams.get("subject"));
    const nextTab = normalizeStudyTab(nextSubject, searchParams.get("tab"));
    if (nextSubject !== activeSubject) {
      setActiveSubject(nextSubject);
    }
    if (nextTab !== activeTab) {
      setActiveTab(nextTab);
    }
  }, [searchParams, activeSubject, activeTab]);

  const dueStats = useMemo(() => {
    const now = Date.now();
    const courseSubjectMap = new Map(
      mathCourses.map((c) => [c.sync_id, normalizeSubjectType(c.subject_type)])
    );
    const englishDue = vocab.filter((v) => v.next_review_at <= now).length;
    const mathDue = mathProblems.filter(
      (p) => (courseSubjectMap.get(p.course_sync_id) ?? "MATH") === "MATH" && p.next_review_at <= now
    ).length;
    const commProblemDue = mathProblems.filter(
      (p) => courseSubjectMap.get(p.course_sync_id) === "COMM" && p.next_review_at <= now
    ).length;
    const commTermDue = subjectTerms.filter(
      (t) =>
        normalizeSubjectType(t.subject_type) === "COMM" &&
        courseSubjectMap.get(t.course_sync_id) === "COMM" &&
        t.next_review_at <= now
    ).length;
    const commTermTotal = subjectTerms.filter(
      (t) =>
        normalizeSubjectType(t.subject_type) === "COMM" &&
        courseSubjectMap.get(t.course_sync_id) === "COMM"
    ).length;
    return {
      englishDue,
      mathDue,
      commProblemDue,
      commTermDue,
      commTermTotal,
      commDue: commProblemDue + commTermDue,
    };
  }, [vocab, mathCourses, mathProblems, subjectTerms]);

  const handleSelectSubject = (nextSubject: StudySubject) => {
    const defaultTab = normalizeStudyTab(nextSubject, null);
    setActiveSubject(nextSubject);
    setActiveTab(defaultTab);
    const nextParams = new URLSearchParams();
    nextParams.set("subject", nextSubject);
    nextParams.set("tab", defaultTab);
    setSearchParams(nextParams, { replace: true });
  };

  const handleSelectTab = (nextTab: StudyTab) => {
    setActiveTab(nextTab);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("subject", activeSubject);
    nextParams.set("tab", nextTab);
    setSearchParams(nextParams, { replace: true });
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h2 className="page-title">複習與字詞庫中心</h2>
          <p className="page-subtitle">
            一站式完成英文單字測驗與字庫管理、微積分錯題複習，以及通訊導論觀念題與縮寫術語庫
          </p>
        </div>
      </div>

      {/* 第一層：平等三科切換膠囊（含各科待複習徽章） */}
      <div className="tri-subject-bar" role="tablist" aria-label="複習科目切換">
        <button
          type="button"
          role="tab"
          aria-selected={activeSubject === "english"}
          className={`tri-subject-btn ${activeSubject === "english" ? "active" : ""}`}
          onClick={() => handleSelectSubject("english")}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
            <BookOpen size={17} />
            <span>英文閱讀</span>
          </span>
          {dueStats.englishDue > 0 && (
            <span className="badge badge-cefr">{dueStats.englishDue}</span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeSubject === "math"}
          className={`tri-subject-btn ${activeSubject === "math" ? "active" : ""}`}
          onClick={() => handleSelectSubject("math")}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
            <Sigma size={17} />
            <span>微積分</span>
          </span>
          {dueStats.mathDue > 0 && <span className="badge badge-cefr">{dueStats.mathDue}</span>}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeSubject === "comm"}
          className={`tri-subject-btn ${activeSubject === "comm" ? "active" : ""}`}
          onClick={() => handleSelectSubject("comm")}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
            <Radio size={17} />
            <span>通訊導論</span>
          </span>
          {dueStats.commDue > 0 && <span className="badge badge-cefr">{dueStats.commDue}</span>}
        </button>
      </div>

      {/* 第二層：各科專屬子分頁 */}
      {activeSubject === "english" && (
        <>
          <div className="study-subtab-bar" role="tablist" aria-label="英文學習分頁">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "quiz"}
              className={`study-subtab-btn ${activeTab === "quiz" ? "active" : ""}`}
              onClick={() => handleSelectTab("quiz")}
            >
              <GraduationCap size={16} />
              <span>單字測驗</span>
              {dueStats.englishDue > 0 && (
                <span className="badge badge-cefr">{dueStats.englishDue}</span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "vocab"}
              className={`study-subtab-btn ${activeTab === "vocab" ? "active" : ""}`}
              onClick={() => handleSelectTab("vocab")}
            >
              <BookMarked size={16} />
              <span>全部單字庫（{vocab.length}）</span>
            </button>
          </div>

          {activeTab === "vocab" ? (
            <VocabPage
              embedded
              books={books}
              vocab={vocab}
              onToggleStar={onToggleVocabStar}
              onUpdateVocab={onUpdateVocab}
              onDeleteVocab={onDeleteVocab}
            />
          ) : (
            <ReviewQuizPage
              embedded
              books={books}
              vocab={vocab}
              onSubmitReview={onSubmitVocabReview}
            />
          )}
        </>
      )}

      {activeSubject === "math" && (
        <>
          <div className="study-subtab-bar" role="tablist" aria-label="微積分複習分頁">
            <button
              type="button"
              role="tab"
              aria-selected
              className="study-subtab-btn active"
              onClick={() => handleSelectTab("problems")}
            >
              <BookOpenCheck size={16} />
              <span>題目與錯題複習</span>
              {dueStats.mathDue > 0 && <span className="badge badge-cefr">{dueStats.mathDue}</span>}
            </button>
          </div>

          <MathReviewPage
            embedded
            forcedSection="problems"
            subjectType="MATH"
            courses={mathCourses}
            problems={mathProblems}
            terms={subjectTerms}
            onToggleStar={onToggleProblemStar}
            onSaveVariant={onSaveVariant}
            onSubmitReview={onSubmitProblemReview}
            onSubmitTermReview={onSubmitTermReview}
          />
        </>
      )}

      {activeSubject === "comm" && (
        <>
          <div className="study-subtab-bar" role="tablist" aria-label="通訊導論複習分頁">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "problems"}
              className={`study-subtab-btn ${activeTab === "problems" ? "active" : ""}`}
              onClick={() => handleSelectTab("problems")}
            >
              <BookOpenCheck size={16} />
              <span>題目複習</span>
              {dueStats.commProblemDue > 0 && (
                <span className="badge badge-cefr">{dueStats.commProblemDue}</span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "terms"}
              className={`study-subtab-btn ${activeTab === "terms" ? "active" : ""}`}
              onClick={() => handleSelectTab("terms")}
            >
              <Sparkles size={16} />
              <span>縮寫術語庫與測驗（{dueStats.commTermTotal}）</span>
              {dueStats.commTermDue > 0 && (
                <span className="badge badge-cefr">{dueStats.commTermDue}</span>
              )}
            </button>
          </div>

          <MathReviewPage
            embedded
            forcedSection={activeTab === "terms" ? "terms" : "problems"}
            subjectType="COMM"
            courses={mathCourses}
            problems={mathProblems}
            terms={subjectTerms}
            onToggleStar={onToggleProblemStar}
            onToggleTermStar={onToggleTermStar}
            onDeleteTerm={onDeleteTerm}
            onSaveVariant={onSaveVariant}
            onSubmitReview={onSubmitProblemReview}
            onSubmitTermReview={onSubmitTermReview}
          />
        </>
      )}
    </div>
  );
};
