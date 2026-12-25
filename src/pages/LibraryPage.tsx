import React, { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { BookOpen, Radio, Sigma } from "lucide-react";
import { BooksPage } from "./BooksPage";
import { MathCoursesPage } from "./MathCoursesPage";
import {
  normalizeSubjectType,
  type MathCourseRow,
  type MathLectureRow,
  type MathProblemRow,
  type SubjectTermRow,
  type SubjectType,
} from "../types/mathModels";
import type { BookRow, ReadingNoteRow, VocabEntryRow } from "../types/models";

export type LibrarySubject = "english" | "math" | "comm";

const STORAGE_KEY = "lexisnap_library_subject";

function parseLibrarySubject(raw: string | null | undefined): LibrarySubject | null {
  const cleaned = (raw ?? "").trim().toLowerCase();
  if (cleaned === "english" || cleaned === "math" || cleaned === "comm") {
    return cleaned;
  }
  return null;
}

function readStoredLibrarySubject(): LibrarySubject {
  try {
    return parseLibrarySubject(localStorage.getItem(STORAGE_KEY)) ?? "english";
  } catch {
    return "english";
  }
}

interface LibraryPageProps {
  books: BookRow[];
  notes: ReadingNoteRow[];
  vocab: VocabEntryRow[];
  mathCourses: MathCourseRow[];
  mathLectures: MathLectureRow[];
  mathProblems: MathProblemRow[];
  subjectTerms: SubjectTermRow[];
  onCreateBook: (title: string, author: string, colorHex: string) => Promise<void>;
  onCreateCourse: (
    subjectType: SubjectType,
    title: string,
    subtitle: string,
    colorHex: string
  ) => Promise<void>;
  onUpdateCourse: (
    syncId: string,
    title: string,
    subtitle: string,
    colorHex: string
  ) => Promise<void>;
  onDeleteCourse: (syncId: string) => Promise<void>;
}

export const LibraryPage: React.FC<LibraryPageProps> = ({
  books,
  notes,
  vocab,
  mathCourses,
  mathLectures,
  mathProblems,
  subjectTerms,
  onCreateBook,
  onCreateCourse,
  onUpdateCourse,
  onDeleteCourse,
}) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const querySubject = parseLibrarySubject(searchParams.get("subject"));

  const [activeSubject, setActiveSubject] = useState<LibrarySubject>(
    () => querySubject ?? readStoredLibrarySubject()
  );

  // 當外部路由切換（例如從詳情頁返回或舊網址導向 /?subject=math）時同步頁籤並更新記憶
  useEffect(() => {
    if (querySubject && querySubject !== activeSubject) {
      setActiveSubject(querySubject);
    }
    if (querySubject) {
      try {
        localStorage.setItem(STORAGE_KEY, querySubject);
      } catch {
        // ignore storage quota errors
      }
    }
  }, [querySubject, activeSubject]);

  const handleSelectSubject = (next: LibrarySubject) => {
    setActiveSubject(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore storage quota errors
    }
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("subject", next);
    setSearchParams(nextParams, { replace: true });
  };

  const counts = useMemo(() => {
    const mathCount = mathCourses.filter(
      (c) => normalizeSubjectType(c.subject_type) === "MATH"
    ).length;
    const commCount = mathCourses.filter(
      (c) => normalizeSubjectType(c.subject_type) === "COMM"
    ).length;
    return {
      english: books.length,
      math: mathCount,
      comm: commCount,
    };
  }, [books.length, mathCourses]);

  return (
    <div>
      <div className="page-header">
        <div>
          <h2 className="page-title">我的書庫</h2>
          <p className="page-subtitle">
            統一管理英文書籍、微積分與通訊導論講義，所有筆記與進度即時同步手機端
          </p>
        </div>
      </div>

      <div className="tri-subject-bar" role="tablist" aria-label="科目切換">
        <button
          type="button"
          role="tab"
          aria-selected={activeSubject === "english"}
          className={`tri-subject-btn ${activeSubject === "english" ? "active" : ""}`}
          onClick={() => handleSelectSubject("english")}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
            <BookOpen size={17} />
            <span>英文書籍</span>
          </span>
          <span className="tri-subject-count">{counts.english}</span>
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
          <span className="tri-subject-count">{counts.math}</span>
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
          <span className="tri-subject-count">{counts.comm}</span>
        </button>
      </div>

      {activeSubject === "english" && (
        <BooksPage
          embedded
          books={books}
          notes={notes}
          vocab={vocab}
          onCreateBook={onCreateBook}
        />
      )}

      {activeSubject === "math" && (
        <MathCoursesPage
          embedded
          subjectType="MATH"
          courses={mathCourses}
          lectures={mathLectures}
          problems={mathProblems}
          terms={subjectTerms}
          onCreateCourse={(title, subtitle, colorHex) =>
            onCreateCourse("MATH", title, subtitle, colorHex)
          }
          onUpdateCourse={onUpdateCourse}
          onDeleteCourse={onDeleteCourse}
        />
      )}

      {activeSubject === "comm" && (
        <MathCoursesPage
          embedded
          subjectType="COMM"
          courses={mathCourses}
          lectures={mathLectures}
          problems={mathProblems}
          terms={subjectTerms}
          onCreateCourse={(title, subtitle, colorHex) =>
            onCreateCourse("COMM", title, subtitle, colorHex)
          }
          onUpdateCourse={onUpdateCourse}
          onDeleteCourse={onDeleteCourse}
        />
      )}
    </div>
  );
};
