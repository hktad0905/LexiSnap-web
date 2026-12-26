import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  BookOpenCheck,
  Edit3,
  ExternalLink,
  FileText,
  GraduationCap,
  Layers,
  Plus,
  Radio,
  Search,
  Sigma,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { BookFormModal } from "../components/BookFormModal";
import { MathCourseModal } from "../components/MathCourseModal";
import { normalizePageLabel } from "../lib/pageLabel";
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

interface ShelfBookMeta {
  id: LibrarySubject;
  titleZh: string;
  englishLabel: string;
  tagline: string;
  themeClass: string;
  scanTarget: "ENGLISH" | "MATH" | "COMM";
  icon: React.ReactNode;
}

interface TocPageItem {
  id: string;
  parentId: string;
  parentTitle: string;
  chapter: string;
  pageLabel: string;
  title: string;
  excerpt: string;
  metaTag: string;
  createdAt: number;
  detailUrl: string;
}

interface TocChapterGroup {
  chapter: string;
  items: TocPageItem[];
}

const SHELF_BOOKS: ShelfBookMeta[] = [
  {
    id: "english",
    titleZh: "英文書籍",
    englishLabel: "ENGLISH READING",
    tagline: "原文書頁重點整理與語境單字庫",
    themeClass: "theme-english",
    scanTarget: "ENGLISH",
    icon: <BookOpen size={24} strokeWidth={1.8} />,
  },
  {
    id: "math",
    titleZh: "微積分",
    englishLabel: "CALCULUS & MATH",
    tagline: "微積分原文講義翻譯、公式與錯題複習",
    themeClass: "theme-math",
    scanTarget: "MATH",
    icon: <Sigma size={24} strokeWidth={1.8} />,
  },
  {
    id: "comm",
    titleZh: "通訊導論",
    englishLabel: "COMMUNICATION",
    tagline: "通訊系統原文講義、原頁方塊圖與縮寫術語",
    themeClass: "theme-comm",
    scanTarget: "COMM",
    icon: <Radio size={24} strokeWidth={1.8} />,
  },
];

function parseLibrarySubject(raw: string | null | undefined): LibrarySubject | null {
  const cleaned = (raw ?? "").trim().toLowerCase();
  if (cleaned === "english" || cleaned === "math" || cleaned === "comm") {
    return cleaned;
  }
  return null;
}

/**
 * 解析頁碼文字中的第一個數值（例如 "p. 12" -> 12），讓目錄頁碼以自然數字順序排列。
 */
function extractPageOrder(pageLabel: string): number {
  const match = pageLabel.match(/\d+/);
  if (!match) return Number.MAX_SAFE_INTEGER;
  const parsed = Number.parseInt(match[0], 10);
  return Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER;
}

function summarizeEnglishNoteTitle(note: ReadingNoteRow): string {
  const summary = (note.summary_zh || "").trim();
  if (summary) {
    const firstSentence = summary.split(/[。！？\n]/)[0]?.trim() ?? summary;
    return firstSentence.length > 42 ? `${firstSentence.slice(0, 42)}…` : firstSentence;
  }
  const firstLine = (note.extracted_text || "").trim().split("\n")[0]?.trim() ?? "";
  if (firstLine) {
    return firstLine.length > 44 ? `${firstLine.slice(0, 44)}…` : firstLine;
  }
  return "書頁重點筆記";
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
  onUpdateBook?: (
    syncId: string,
    title: string,
    author: string,
    colorHex: string
  ) => Promise<void>;
  onDeleteBook?: (syncId: string) => Promise<void>;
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
  onUpdateBook,
  onDeleteBook,
  onCreateCourse,
  onUpdateCourse,
  onDeleteCourse,
}) => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const querySubject = parseLibrarySubject(searchParams.get("subject"));
  const queryOpen = searchParams.get("open") === "1";

  const [openedBook, setOpenedBook] = useState<LibrarySubject | null>(() =>
    querySubject && queryOpen ? querySubject : null
  );
  const [openingBook, setOpeningBook] = useState<LibrarySubject | null>(null);
  const [closingBook, setClosingBook] = useState(false);
  const [selectedVolumeId, setSelectedVolumeId] = useState<string>("ALL");
  const [pageQuery, setPageQuery] = useState("");
  const [showCreateBook, setShowCreateBook] = useState(false);
  const [editingBook, setEditingBook] = useState<BookRow | null>(null);
  const [showCreateCourse, setShowCreateCourse] = useState(false);
  const [editingCourse, setEditingCourse] = useState<MathCourseRow | null>(null);
  const animTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (animTimerRef.current !== null) {
        window.clearTimeout(animTimerRef.current);
      }
    };
  }, []);

  // 當使用者點擊側邊欄「我的書庫」（回到乾淨 /）或從詳情頁帶參數返回時同步開合狀態
  useEffect(() => {
    if (openingBook) return;
    if (!querySubject || !queryOpen) {
      if (openedBook !== null) {
        setOpenedBook(null);
      }
    } else if (querySubject !== openedBook) {
      setOpenedBook(querySubject);
      setSelectedVolumeId("ALL");
      setPageQuery("");
    }
  }, [querySubject, queryOpen, openedBook, openingBook]);

  const now = Date.now();

  // 各科統計與資料整理
  const shelfStats = useMemo(() => {
    const mathCoursesList = mathCourses.filter(
      (c) => normalizeSubjectType(c.subject_type) === "MATH"
    );
    const commCoursesList = mathCourses.filter(
      (c) => normalizeSubjectType(c.subject_type) === "COMM"
    );
    const mathCourseIds = new Set(mathCoursesList.map((c) => c.sync_id));
    const commCourseIds = new Set(commCoursesList.map((c) => c.sync_id));

    const mathLecturesList = mathLectures.filter((l) => mathCourseIds.has(l.course_sync_id));
    const commLecturesList = mathLectures.filter((l) => commCourseIds.has(l.course_sync_id));

    const englishDue = vocab.filter((v) => v.next_review_at <= now).length;
    const mathProblemsList = mathProblems.filter((p) => mathCourseIds.has(p.course_sync_id));
    const commProblemsList = mathProblems.filter((p) => commCourseIds.has(p.course_sync_id));
    const commTermsList = subjectTerms.filter(
      (t) =>
        normalizeSubjectType(t.subject_type) === "COMM" && commCourseIds.has(t.course_sync_id)
    );

    const mathDue = mathProblemsList.filter((p) => p.next_review_at <= now).length;
    const commDue =
      commProblemsList.filter((p) => p.next_review_at <= now).length +
      commTermsList.filter((t) => t.next_review_at <= now).length;

    return {
      english: {
        volumeCount: books.length,
        volumeUnit: "本書",
        pageCount: notes.length,
        pageUnit: "頁筆記",
        extraCount: vocab.length,
        extraUnit: "個單字",
        dueCount: englishDue,
        previewChapters: Array.from(
          new Set(notes.map((n) => (n.chapter || "").trim()).filter(Boolean))
        ).slice(0, 3),
      },
      math: {
        volumeCount: mathCoursesList.length,
        volumeUnit: "門課",
        pageCount: mathLecturesList.length,
        pageUnit: "頁講義",
        extraCount: mathProblemsList.length,
        extraUnit: "題題庫",
        dueCount: mathDue,
        previewChapters: Array.from(
          new Set(mathLecturesList.map((l) => (l.chapter || "").trim()).filter(Boolean))
        ).slice(0, 3),
        courses: mathCoursesList,
        lectures: mathLecturesList,
        problems: mathProblemsList,
      },
      comm: {
        volumeCount: commCoursesList.length,
        volumeUnit: "門課",
        pageCount: commLecturesList.length,
        pageUnit: "頁講義",
        extraCount: commTermsList.length,
        extraUnit: "張術語卡",
        dueCount: commDue,
        previewChapters: Array.from(
          new Set(commLecturesList.map((l) => (l.chapter || "").trim()).filter(Boolean))
        ).slice(0, 3),
        courses: commCoursesList,
        lectures: commLecturesList,
        problems: commProblemsList,
        terms: commTermsList,
      },
    };
  }, [books, notes, vocab, mathCourses, mathLectures, mathProblems, subjectTerms, now]);

  const handleOpenBook = (subject: LibrarySubject) => {
    if (openingBook || openedBook === subject) return;
    setClosingBook(false);
    setOpeningBook(subject);
    if (animTimerRef.current !== null) {
      window.clearTimeout(animTimerRef.current);
    }
    animTimerRef.current = window.setTimeout(() => {
      setOpeningBook(null);
      setOpenedBook(subject);
      setSelectedVolumeId("ALL");
      setPageQuery("");
      const nextParams = new URLSearchParams();
      nextParams.set("subject", subject);
      nextParams.set("open", "1");
      setSearchParams(nextParams, { replace: false });
    }, 480);
  };

  const handleCloseBook = () => {
    if (!openedBook || closingBook) return;
    setClosingBook(true);
    if (animTimerRef.current !== null) {
      window.clearTimeout(animTimerRef.current);
    }
    animTimerRef.current = window.setTimeout(() => {
      setClosingBook(false);
      setOpenedBook(null);
      setSelectedVolumeId("ALL");
      setPageQuery("");
      setSearchParams(new URLSearchParams(), { replace: true });
    }, 220);
  };

  // 取得目前翻開書本的所有章節頁數目錄
  const activeBookMeta = openedBook
    ? SHELF_BOOKS.find((b) => b.id === openedBook) ?? null
    : null;

  const activeTocItems: TocPageItem[] = useMemo(() => {
    if (!openedBook) return [];

    if (openedBook === "english") {
      const bookTitleMap = new Map(books.map((b) => [b.sync_id, b.title]));
      const vocabCountByNote = new Map<string, number>();
      vocab.forEach((v) => {
        if (v.note_sync_id) {
          vocabCountByNote.set(v.note_sync_id, (vocabCountByNote.get(v.note_sync_id) ?? 0) + 1);
        }
      });

      return notes
        .filter((n) => selectedVolumeId === "ALL" || n.book_sync_id === selectedVolumeId)
        .map((n) => {
          const vCount = vocabCountByNote.get(n.sync_id) ?? 0;
          return {
            id: n.sync_id,
            parentId: n.book_sync_id,
            parentTitle: bookTitleMap.get(n.book_sync_id) ?? "英文書籍",
            chapter: (n.chapter || "").trim() || "未分章節",
            pageLabel: normalizePageLabel(n.page_label),
            title: summarizeEnglishNoteTitle(n),
            excerpt: (n.summary_zh || "").trim(),
            metaTag: vCount > 0 ? `${vCount} 個單字` : "閱讀筆記",
            createdAt: n.created_at,
            detailUrl: `/books/${n.book_sync_id}/notes/${n.sync_id}`,
          };
        });
    }

    const isComm = openedBook === "comm";
    const subjectCourses = isComm ? shelfStats.comm.courses : shelfStats.math.courses;
    const subjectLectures = isComm ? shelfStats.comm.lectures : shelfStats.math.lectures;
    const courseTitleMap = new Map(subjectCourses.map((c) => [c.sync_id, c.title]));
    const problemCountByLecture = new Map<string, number>();
    mathProblems.forEach((p) => {
      if (p.lecture_sync_id) {
        problemCountByLecture.set(
          p.lecture_sync_id,
          (problemCountByLecture.get(p.lecture_sync_id) ?? 0) + 1
        );
      }
    });
    const termCountByLecture = new Map<string, number>();
    subjectTerms.forEach((t) => {
      if (t.lecture_sync_id) {
        termCountByLecture.set(
          t.lecture_sync_id,
          (termCountByLecture.get(t.lecture_sync_id) ?? 0) + 1
        );
      }
    });
    const routePrefix = isComm ? "/comm" : "/math";

    return subjectLectures
      .filter((l) => selectedVolumeId === "ALL" || l.course_sync_id === selectedVolumeId)
      .map((l) => {
        const pCount = problemCountByLecture.get(l.sync_id) ?? 0;
        const tCount = termCountByLecture.get(l.sync_id) ?? 0;
        const tags: string[] = [];
        if (pCount > 0) tags.push(`${pCount} 題`);
        if (isComm && tCount > 0) tags.push(`${tCount} 術語`);
        return {
          id: l.sync_id,
          parentId: l.course_sync_id,
          parentTitle: courseTitleMap.get(l.course_sync_id) ?? (isComm ? "通訊導論" : "微積分"),
          chapter: (l.chapter || "").trim() || "未分章節",
          pageLabel: normalizePageLabel(l.page_label),
          title: (l.title_zh || "").trim() || "講義翻譯頁",
          excerpt: (l.summary_zh || "").trim(),
          metaTag: tags.length > 0 ? tags.join(" · ") : "講義對照",
          createdAt: l.created_at,
          detailUrl: `${routePrefix}/courses/${l.course_sync_id}/lectures/${l.sync_id}`,
        };
      });
  }, [openedBook, books, notes, vocab, shelfStats, mathProblems, subjectTerms, selectedVolumeId]);

  const groupedChapters: TocChapterGroup[] = useMemo(() => {
    const q = pageQuery.trim().toLowerCase();
    const filtered = !q
      ? activeTocItems
      : activeTocItems.filter(
          (item) =>
            item.title.toLowerCase().includes(q) ||
            item.chapter.toLowerCase().includes(q) ||
            item.pageLabel.toLowerCase().includes(q) ||
            item.parentTitle.toLowerCase().includes(q) ||
            item.excerpt.toLowerCase().includes(q)
        );

    const groupMap = new Map<string, TocPageItem[]>();
    filtered.forEach((item) => {
      const list = groupMap.get(item.chapter) ?? [];
      list.push(item);
      groupMap.set(item.chapter, list);
    });

    const groups: TocChapterGroup[] = [];
    groupMap.forEach((items, chapter) => {
      items.sort((a, b) => {
        const pageDiff = extractPageOrder(a.pageLabel) - extractPageOrder(b.pageLabel);
        if (pageDiff !== 0) return pageDiff;
        return b.createdAt - a.createdAt;
      });
      groups.push({ chapter, items });
    });

    // 「未分章節」放最後，其餘依自然順序排列
    groups.sort((a, b) => {
      if (a.chapter === "未分章節") return 1;
      if (b.chapter === "未分章節") return -1;
      return a.chapter.localeCompare(b.chapter, "zh-Hant", { numeric: true });
    });

    return groups;
  }, [activeTocItems, pageQuery]);

  const activeSubjectType: SubjectType = openedBook === "comm" ? "COMM" : "MATH";

  // 構建「匯入此科新頁」連結（帶入目前選中的分冊／課程 ID）
  const buildScanUrl = (subject: LibrarySubject): string => {
    if (subject === "english") {
      return selectedVolumeId !== "ALL"
        ? `/scan?target=ENGLISH&bookId=${selectedVolumeId}`
        : "/scan?target=ENGLISH";
    }
    const target = subject === "comm" ? "COMM" : "MATH";
    return selectedVolumeId !== "ALL"
      ? `/scan?target=${target}&courseId=${selectedVolumeId}`
      : `/scan?target=${target}`;
  };

  return (
    <div className="library-shelf-root">
      {/* ===== 檢視 A：實體精裝書架 ===== */}
      {!openedBook && (
        <div className={`bookshelf-stage ${openingBook ? "is-transitioning" : ""}`}>
          <div className="page-header">
            <div>
              <h2 className="page-title">我的書庫</h2>
              <p className="page-subtitle">
                點擊任一本精裝書翻開章節與頁數目錄，手機與網頁即時雙向同步
              </p>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => navigate("/scan")}
            >
              <Upload size={16} />
              掃描／匯入新頁
            </button>
          </div>

          <section className="bookshelf-cabinet" aria-label="精裝書架">
            <div className="bookshelf-row">
              {SHELF_BOOKS.map((book) => {
                const stat = shelfStats[book.id];
                const isOpeningThis = openingBook === book.id;
                const isDimmed = openingBook !== null && !isOpeningThis;

                return (
                  <div
                    key={book.id}
                    className={`shelf-book-slot ${isOpeningThis ? "is-opening" : ""} ${
                      isDimmed ? "is-dimmed" : ""
                    }`}
                  >
                    <button
                      type="button"
                      className={`shelf-book ${book.themeClass} ${isOpeningThis ? "is-opening" : ""}`}
                      onClick={() => handleOpenBook(book.id)}
                      aria-label={`翻開 ${book.titleZh}（目前共 ${stat.pageCount} ${stat.pageUnit}）`}
                    >
                      {/* 內頁書頁層（翻開書封時立即露出） */}
                      <span className="shelf-book-pages" aria-hidden="true">
                        <span className="shelf-book-page-inner">
                          <span className="shelf-book-page-heading">{book.titleZh}</span>
                          <span className="shelf-book-page-sub">章節與頁數目錄</span>
                          <span className="shelf-book-page-lines">
                            <span />
                            <span />
                            <span />
                            <span />
                          </span>
                          <span className="shelf-book-page-count">
                            {stat.pageCount > 0
                              ? `共 ${stat.pageCount} ${stat.pageUnit}`
                              : "尚無頁數"}
                          </span>
                        </span>
                      </span>

                      {/* 可 3D 翻轉的硬殼書封 */}
                      <span className="shelf-book-cover">
                        <span className="shelf-book-front">
                          <span className="shelf-book-spine" aria-hidden="true" />
                          {stat.dueCount > 0 && (
                            <span className="shelf-book-ribbon" title={`今日待複習 ${stat.dueCount} 項`}>
                              {stat.dueCount}
                            </span>
                          )}
                          <span className="shelf-book-frame">
                            <span className="shelf-book-en-tag">{book.englishLabel}</span>
                            <span className="shelf-book-emblem">{book.icon}</span>
                            <span className="shelf-book-title">{book.titleZh}</span>
                            <span className="shelf-book-divider" aria-hidden="true" />
                            <span className="shelf-book-meta">
                              {stat.pageCount} {stat.pageUnit} · {stat.volumeCount} {stat.volumeUnit}
                            </span>
                            <span className="shelf-book-cta">
                              點擊翻開 <ArrowRight size={13} />
                            </span>
                          </span>
                        </span>
                        <span className="shelf-book-back" aria-hidden="true" />
                      </span>
                    </button>

                    <div className="shelf-book-caption">
                      <span className="shelf-book-caption-stat">
                        {stat.extraCount} {stat.extraUnit}
                        {stat.dueCount > 0 ? ` · ${stat.dueCount} 待複習` : ""}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="bookshelf-plank" aria-hidden="true" />
          </section>
        </div>
      )}

      {/* ===== 檢視 B：翻開後的精裝開本（章節與頁數目錄） ===== */}
      {openedBook && activeBookMeta && (
        <section
          className={`open-book-wrapper ${closingBook ? "is-closing" : "is-open"}`}
          aria-label={`${activeBookMeta.titleZh} 開本目錄`}
        >
          {/* 書本頂部書籤操作列 */}
          <div className="open-book-topbar">
            <button type="button" className="btn btn-outline" onClick={handleCloseBook}>
              <ArrowLeft size={16} />
              闔上書本
            </button>

            <div className="open-book-actions">
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => navigate(`/study?subject=${openedBook}`)}
              >
                {openedBook === "english" ? (
                  <GraduationCap size={16} />
                ) : openedBook === "comm" ? (
                  <Sparkles size={16} />
                ) : (
                  <BookOpenCheck size={16} />
                )}
                前往複習
                {shelfStats[openedBook].dueCount > 0
                  ? `（${shelfStats[openedBook].dueCount}）`
                  : ""}
              </button>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() =>
                  openedBook === "english" ? setShowCreateBook(true) : setShowCreateCourse(true)
                }
              >
                <Plus size={16} />
                {openedBook === "english" ? "新增書籍" : "新增課程"}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => navigate(buildScanUrl(openedBook))}
              >
                <Upload size={16} />
                {openedBook === "english" ? "匯入書頁／PDF" : "匯入講義／PDF"}
              </button>
            </div>
          </div>

          {/* 精裝開本雙頁容器 */}
          <div className={`open-book-spread ${activeBookMeta.themeClass}`}>
            {/* 左頁：扉頁摘要與分冊／課程書籤 */}
            <aside className="open-book-left-page">
              <div className="open-book-titleplate">
                <div className={`open-book-mini-badge ${activeBookMeta.themeClass}`}>
                  {activeBookMeta.icon}
                </div>
                <div>
                  <div className="open-book-en-kicker">{activeBookMeta.englishLabel}</div>
                  <h2 className="open-book-heading">{activeBookMeta.titleZh}</h2>
                </div>
              </div>
              <p className="open-book-tagline">{activeBookMeta.tagline}</p>

              <div className="open-book-mini-stats">
                <div className="open-book-mini-stat">
                  <strong>{shelfStats[openedBook].pageCount}</strong>
                  <span>{shelfStats[openedBook].pageUnit}</span>
                </div>
                <div className="open-book-mini-stat">
                  <strong>{shelfStats[openedBook].volumeCount}</strong>
                  <span>{shelfStats[openedBook].volumeUnit}</span>
                </div>
                <div className="open-book-mini-stat">
                  <strong>{shelfStats[openedBook].extraCount}</strong>
                  <span>{shelfStats[openedBook].extraUnit}</span>
                </div>
              </div>

              <div className="open-book-section-head">
                <Layers size={15} />
                <span>{openedBook === "english" ? "收錄書冊" : "收錄課程"}</span>
              </div>

              <div className="open-book-volume-list">
                <button
                  type="button"
                  className={`open-book-volume-item ${selectedVolumeId === "ALL" ? "active" : ""}`}
                  onClick={() => setSelectedVolumeId("ALL")}
                >
                  <span className="open-book-volume-name">全部章節頁數</span>
                  <span className="open-book-volume-count">
                    {shelfStats[openedBook].pageCount} 頁
                  </span>
                </button>

                {openedBook === "english" &&
                  books.map((book) => {
                    const count = notes.filter((n) => n.book_sync_id === book.sync_id).length;
                    return (
                      <div
                        key={book.sync_id}
                        className={`open-book-volume-row ${
                          selectedVolumeId === book.sync_id ? "active" : ""
                        }`}
                      >
                        <button
                          type="button"
                          className="open-book-volume-select"
                          onClick={() => setSelectedVolumeId(book.sync_id)}
                        >
                          <span
                            className="open-book-volume-dot"
                            style={{ background: book.cover_color_hex || "#1E5245" }}
                          />
                          <span className="open-book-volume-text">
                            <span className="open-book-volume-name">{book.title}</span>
                            <span className="open-book-volume-sub">{count} 頁筆記</span>
                          </span>
                        </button>
                        <div className="open-book-volume-tools">
                          <button
                            type="button"
                            className="icon-btn"
                            title="開啟完整書籍頁（含本書字庫）"
                            onClick={() => navigate(`/books/${book.sync_id}`)}
                          >
                            <ExternalLink size={14} />
                          </button>
                          {onUpdateBook && (
                            <button
                              type="button"
                              className="icon-btn"
                              title="編輯書籍"
                              onClick={() => setEditingBook(book)}
                            >
                              <Edit3 size={14} />
                            </button>
                          )}
                          {onDeleteBook && (
                            <button
                              type="button"
                              className="icon-btn"
                              title="刪除書籍"
                              onClick={async () => {
                                if (!window.confirm(`確定刪除「${book.title}」及底下所有筆記與單字？`)) {
                                  return;
                                }
                                await onDeleteBook(book.sync_id);
                                if (selectedVolumeId === book.sync_id) setSelectedVolumeId("ALL");
                              }}
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}

                {openedBook !== "english" &&
                  (openedBook === "comm" ? shelfStats.comm.courses : shelfStats.math.courses).map(
                    (course) => {
                      const courseLectures = (
                        openedBook === "comm" ? shelfStats.comm.lectures : shelfStats.math.lectures
                      ).filter((l) => l.course_sync_id === course.sync_id);
                      const prefix = openedBook === "comm" ? "/comm" : "/math";
                      return (
                        <div
                          key={course.sync_id}
                          className={`open-book-volume-row ${
                            selectedVolumeId === course.sync_id ? "active" : ""
                          }`}
                        >
                          <button
                            type="button"
                            className="open-book-volume-select"
                            onClick={() => setSelectedVolumeId(course.sync_id)}
                          >
                            <span
                              className="open-book-volume-dot"
                              style={{ background: course.cover_color_hex || "#1E5245" }}
                            />
                            <span className="open-book-volume-text">
                              <span className="open-book-volume-name">{course.title}</span>
                              <span className="open-book-volume-sub">
                                {courseLectures.length} 頁講義
                              </span>
                            </span>
                          </button>
                          <div className="open-book-volume-tools">
                            <button
                              type="button"
                              className="icon-btn"
                              title="開啟完整課程頁（含題庫與術語）"
                              onClick={() => navigate(`${prefix}/courses/${course.sync_id}`)}
                            >
                              <ExternalLink size={14} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn"
                              title="編輯課程"
                              onClick={() => setEditingCourse(course)}
                            >
                              <Edit3 size={14} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn"
                              title="刪除課程"
                              onClick={async () => {
                                if (!window.confirm(`確定刪除「${course.title}」及底下所有講義頁？`)) {
                                  return;
                                }
                                await onDeleteCourse(course.sync_id);
                                if (selectedVolumeId === course.sync_id) setSelectedVolumeId("ALL");
                              }}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      );
                    }
                  )}
              </div>
            </aside>

            {/* 右頁：章節與頁數目錄（Table of Contents） */}
            <div className="open-book-right-page">
              <div className="open-book-toc-header">
                <div>
                  <h3 className="open-book-toc-title">章節與頁數目錄</h3>
                  <p className="open-book-toc-sub">
                    點擊任一頁直接展開閱讀內容（共 {activeTocItems.length} 頁）
                  </p>
                </div>

                {activeTocItems.length > 0 && (
                  <div className="open-book-search">
                    <Search size={15} className="open-book-search-icon" />
                    <input
                      className="input open-book-search-input"
                      value={pageQuery}
                      onChange={(e) => setPageQuery(e.target.value)}
                      placeholder="搜尋章節、頁碼或標題..."
                    />
                  </div>
                )}
              </div>

              {groupedChapters.length === 0 ? (
                <div className="open-book-empty">
                  <FileText size={38} strokeWidth={1.6} color="var(--primary)" />
                  <h4>
                    {pageQuery.trim()
                      ? "找不到符合關鍵字的頁數"
                      : `《${activeBookMeta.titleZh}》目前尚無翻譯頁數`}
                  </h4>
                  <p>
                    {pageQuery.trim()
                      ? "請嘗試其他章節名稱、頁碼或關鍵字。"
                      : "前往「掃描與翻譯」拍下書頁或匯入單頁／範圍 PDF，翻譯後的章節與頁數就會自動排進這本書的目錄中！"}
                  </p>
                  {!pageQuery.trim() && (
                    <div className="open-book-empty-actions">
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => navigate(buildScanUrl(openedBook))}
                      >
                        <Upload size={16} />
                        立即匯入第一頁
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline"
                        onClick={() =>
                          openedBook === "english"
                            ? setShowCreateBook(true)
                            : setShowCreateCourse(true)
                        }
                      >
                        <Plus size={16} />
                        {openedBook === "english" ? "先建立書名" : "先建立課程"}
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="open-book-toc-groups">
                  {groupedChapters.map((group) => (
                    <div key={group.chapter} className="open-book-chapter-block">
                      <div className="open-book-chapter-label">
                        <span>{group.chapter}</span>
                        <span className="open-book-chapter-count">{group.items.length} 頁</span>
                      </div>

                      <ul className="open-book-toc-list">
                        {group.items.map((item, idx) => (
                          <li key={item.id}>
                            <button
                              type="button"
                              className="open-book-toc-row"
                              onClick={() => navigate(item.detailUrl)}
                            >
                              <span className="open-book-page-pill">
                                {item.pageLabel || `第 ${idx + 1} 頁`}
                              </span>
                              <span className="open-book-toc-main">
                                <span className="open-book-toc-item-title">{item.title}</span>
                                <span className="open-book-toc-item-meta">
                                  {item.parentTitle} · {item.metaTag}
                                </span>
                              </span>
                              <span className="open-book-toc-leader" aria-hidden="true" />
                              <span className="open-book-toc-go">
                                閱讀 <ArrowRight size={14} />
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* 新增／編輯英文書籍 Modal */}
      {showCreateBook && (
        <BookFormModal
          titleText="新增英文書籍"
          confirmLabel="建立書籍"
          onClose={() => setShowCreateBook(false)}
          onSubmit={async (title, author, colorHex) => {
            await onCreateBook(title, author, colorHex);
          }}
        />
      )}

      {editingBook && onUpdateBook && (
        <BookFormModal
          titleText="編輯書籍資訊"
          confirmLabel="儲存修改"
          initialTitle={editingBook.title}
          initialAuthor={editingBook.author}
          initialColor={editingBook.cover_color_hex}
          onClose={() => setEditingBook(null)}
          onSubmit={async (title, author, colorHex) => {
            await onUpdateBook(editingBook.sync_id, title, author, colorHex);
            setEditingBook(null);
          }}
        />
      )}

      {/* 新增／編輯微積分／通訊課程 Modal */}
      {showCreateCourse && (
        <MathCourseModal
          titleText={activeSubjectType === "COMM" ? "新增通訊導論課程" : "新增微積分課程"}
          confirmLabel="建立課程"
          subjectType={activeSubjectType}
          onClose={() => setShowCreateCourse(false)}
          onSubmit={async (title, subtitle, colorHex) => {
            await onCreateCourse(activeSubjectType, title, subtitle, colorHex);
          }}
        />
      )}

      {editingCourse && (
        <MathCourseModal
          titleText="編輯課程資訊"
          confirmLabel="儲存修改"
          subjectType={normalizeSubjectType(editingCourse.subject_type)}
          initialTitle={editingCourse.title}
          initialSubtitle={editingCourse.subtitle}
          initialColor={editingCourse.cover_color_hex}
          onClose={() => setEditingCourse(null)}
          onSubmit={async (title, subtitle, colorHex) => {
            await onUpdateCourse(editingCourse.sync_id, title, subtitle, colorHex);
            setEditingCourse(null);
          }}
        />
      )}
    </div>
  );
};
