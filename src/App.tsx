import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HashRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import type { Session } from "@supabase/supabase-js";
import { Layout } from "./components/Layout";
import { clearWebLookupCache } from "./lib/aiClient";
import { clearWebMathLookupCache } from "./lib/mathAiClient";
import {
  addSingleSubjectTermRemote,
  createMathCourseRemote,
  fetchLatestMathUpdatedAt,
  fetchMathLibrary,
  saveAnalyzedMathLectureRemote,
  saveStandaloneMathProblemRemote,
  softDeleteMathCourseRemote,
  softDeleteMathLectureRemote,
  softDeleteMathProblemRemote,
  softDeleteSubjectTermRemote,
  submitMathProblemReviewRemote,
  submitTermReviewRemote,
  updateMathCourseRemote,
  updateMathLectureMetaRemote,
  updateMathProblemRemote,
  updateSubjectTermRemote,
} from "./lib/mathSyncService";
import { clearSignedUrlCache, supabase } from "./lib/supabase";
import {
  addSingleVocabRemote,
  createBookRemote,
  fetchLatestRemoteUpdatedAt,
  fetchLibrary,
  saveAnalyzedNoteAndVocabRemote,
  softDeleteBookRemote,
  softDeleteNoteRemote,
  softDeleteVocabRemote,
  submitReviewRemote,
  updateBookRemote,
  updateNoteMetaRemote,
  updateVocabRemote,
} from "./lib/syncService";
import { AuthPage } from "./pages/AuthPage";
import { BookDetailPage } from "./pages/BookDetailPage";
import { LibraryPage } from "./pages/LibraryPage";
import { MathCourseDetailPage } from "./pages/MathCourseDetailPage";
import { MathLectureDetailPage } from "./pages/MathLectureDetailPage";
import { MathProblemStudyPage } from "./pages/MathProblemStudyPage";
import { NoteDetailPage } from "./pages/NoteDetailPage";
import { StudyCenterPage } from "./pages/StudyCenterPage";
import { UnifiedScanPage } from "./pages/UnifiedScanPage";
import {
  normalizeSubjectType,
  SUBJECT_META,
  type MathCourseRow,
  type MathLectureRow,
  type MathProblemRow,
  type SubjectTermRow,
  type SubjectType,
} from "./types/mathModels";
import type { BookRow, ReadingNoteRow, SuggestedVocab, VocabEntryRow } from "./types/models";

interface LegacyRedirectProps {
  toPath: string;
  fixedParams?: Record<string, string>;
  defaultParams?: Record<string, string>;
}

const LegacyRedirect: React.FC<LegacyRedirectProps> = ({
  toPath,
  fixedParams,
  defaultParams,
}) => {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  if (defaultParams) {
    for (const [k, v] of Object.entries(defaultParams)) {
      if (!params.has(k)) {
        params.set(k, v);
      }
    }
  }
  if (fixedParams) {
    for (const [k, v] of Object.entries(fixedParams)) {
      params.set(k, v);
    }
  }
  const qs = params.toString();
  return <Navigate to={qs ? `${toPath}?${qs}` : toPath} replace />;
};

export const App: React.FC = () => {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [books, setBooks] = useState<BookRow[]>([]);
  const [notes, setNotes] = useState<ReadingNoteRow[]>([]);
  const [vocab, setVocab] = useState<VocabEntryRow[]>([]);
  const [mathCourses, setMathCourses] = useState<MathCourseRow[]>([]);
  const [mathLectures, setMathLectures] = useState<MathLectureRow[]>([]);
  const [mathProblems, setMathProblems] = useState<MathProblemRow[]>([]);
  const [subjectTerms, setSubjectTerms] = useState<SubjectTermRow[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const activeUserIdRef = useRef<string | null>(null);
  const lastRemoteUpdatedAtRef = useRef<number>(0);
  const autoProbeBusyRef = useRef<boolean>(false);

  const clearAccountStateAndCaches = useCallback(() => {
    setBooks([]);
    setNotes([]);
    setVocab([]);
    setMathCourses([]);
    setMathLectures([]);
    setMathProblems([]);
    setSubjectTerms([]);
    lastRemoteUpdatedAtRef.current = 0;
    clearSignedUrlCache();
    clearWebLookupCache();
    clearWebMathLookupCache();
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const refreshAll = useCallback(
    async (silent = false, targetUserId?: string, customToast?: string) => {
      const uid = targetUserId ?? activeUserIdRef.current;
      if (!uid) return;
      setRefreshing(true);
      try {
        const [bookRes, mathRes, probeTs, mathProbeTs] = await Promise.all([
          fetchLibrary(uid).then(
            (data) => ({ ok: true as const, data }),
            (err) => ({ ok: false as const, err })
          ),
          fetchMathLibrary(uid).then(
            (data) => ({ ok: true as const, data }),
            (err) => ({ ok: false as const, err })
          ),
          fetchLatestRemoteUpdatedAt(uid),
          fetchLatestMathUpdatedAt(uid),
        ]);
        // 防止在非同步查詢期間切換帳號或登出導致舊帳號資料覆蓋畫面
        if (activeUserIdRef.current !== uid) return;

        if (!bookRes.ok && !mathRes.ok) {
          throw bookRes.err;
        }

        let snapshotMax = 0;
        if (bookRes.ok) {
          setBooks(bookRes.data.books);
          setNotes(bookRes.data.notes);
          setVocab(bookRes.data.vocab);
          snapshotMax = Math.max(
            snapshotMax,
            ...bookRes.data.books.map((b) => b.updated_at),
            ...bookRes.data.notes.map((n) => n.updated_at),
            ...bookRes.data.vocab.map((v) => v.updated_at)
          );
        }
        if (mathRes.ok) {
          setMathCourses(mathRes.data.courses);
          setMathLectures(mathRes.data.lectures);
          setMathProblems(mathRes.data.problems);
          setSubjectTerms(mathRes.data.terms);
          snapshotMax = Math.max(
            snapshotMax,
            ...mathRes.data.courses.map((c) => c.updated_at),
            ...mathRes.data.lectures.map((l) => l.updated_at),
            ...mathRes.data.problems.map((p) => p.updated_at),
            ...mathRes.data.terms.map((t) => t.updated_at)
          );
        }

        lastRemoteUpdatedAtRef.current = Math.max(
          lastRemoteUpdatedAtRef.current,
          probeTs,
          mathProbeTs,
          snapshotMax
        );
        if (!mathRes.ok && !silent) {
          showToast(
            mathRes.err instanceof Error
              ? `學科講義資料同步失敗：${mathRes.err.message}`
              : "學科講義資料同步失敗"
          );
        } else if (!bookRes.ok && !silent) {
          showToast(
            bookRes.err instanceof Error
              ? `書架資料同步失敗：${bookRes.err.message}`
              : "書架資料同步失敗"
          );
        } else if (customToast) {
          showToast(customToast);
        } else if (!silent) {
          showToast("已同步雲端最新資料");
        }
      } catch (err) {
        if (activeUserIdRef.current === uid) {
          showToast(err instanceof Error ? err.message : "同步雲端資料失敗");
        }
      } finally {
        if (activeUserIdRef.current === uid) {
          setRefreshing(false);
        }
      }
    },
    [showToast]
  );

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthReady(true);
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    const nextUserId = session?.user.id ?? null;
    if (activeUserIdRef.current !== nextUserId) {
      clearAccountStateAndCaches();
      activeUserIdRef.current = nextUserId;
    }
    if (nextUserId) {
      void refreshAll(true, nextUserId);
    }
  }, [session, refreshAll, clearAccountStateAndCaches]);

  // 網頁開啟期間自動偵測手機端新上傳／修改／刪除的資料（涵蓋英文書、數學、通訊講義與縮寫術語 9 表）
  useEffect(() => {
    const uid = session?.user.id;
    if (!uid) return;

    const checkForUpdates = async () => {
      if (document.visibilityState !== "visible") return;
      if (autoProbeBusyRef.current || activeUserIdRef.current !== uid) return;
      autoProbeBusyRef.current = true;
      try {
        const [latestBookTs, latestMathTs] = await Promise.all([
          fetchLatestRemoteUpdatedAt(uid),
          fetchLatestMathUpdatedAt(uid),
        ]);
        const latest = Math.max(latestBookTs, latestMathTs);
        if (
          activeUserIdRef.current === uid &&
          latest > 0 &&
          latest > lastRemoteUpdatedAtRef.current
        ) {
          await refreshAll(true, uid, "偵測到新資料，已自動完成同步！");
        }
      } finally {
        autoProbeBusyRef.current = false;
      }
    };

    const timerId = window.setInterval(() => {
      void checkForUpdates();
    }, 10_000);

    const onFocusOrVisible = () => {
      if (document.visibilityState === "visible") {
        void checkForUpdates();
      }
    };

    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);
    return () => {
      window.clearInterval(timerId);
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
    };
  }, [session?.user.id, refreshAll]);

  const courseSubjectMap = useMemo(
    () =>
      new Map<string, SubjectType>(
        mathCourses.map((c) => [c.sync_id, normalizeSubjectType(c.subject_type)])
      ),
    [mathCourses]
  );

  if (!authReady) {
    return (
      <div className="auth-page">
        <div className="spinner" />
      </div>
    );
  }

  if (!session) {
    return <AuthPage onAuthSuccess={showToast} />;
  }

  const userId = session.user.id;
  const userEmail = session.user.email ?? "已登入帳號";
  const now = Date.now();
  const dueCount = vocab.filter((v) => v.next_review_at <= now).length;
  const mathDueCount = mathProblems.filter(
    (p) => (courseSubjectMap.get(p.course_sync_id) ?? "MATH") === "MATH" && p.next_review_at <= now
  ).length;
  const commProblemDueCount = mathProblems.filter(
    (p) => courseSubjectMap.get(p.course_sync_id) === "COMM" && p.next_review_at <= now
  ).length;
  const commTermDueCount = subjectTerms.filter(
    (t) =>
      normalizeSubjectType(t.subject_type) === "COMM" &&
      courseSubjectMap.get(t.course_sync_id) === "COMM" &&
      t.next_review_at <= now
  ).length;
  const commDueCount = commProblemDueCount + commTermDueCount;

  const renderSubjectDetailRoutes = (subjectType: SubjectType) => {
    const meta = SUBJECT_META[subjectType];
    const prefix = meta.routePrefix;

    return (
      <>
        <Route
          path={`${prefix}/courses/:courseId`}
          element={
            <MathCourseDetailPage
              subjectType={subjectType}
              courses={mathCourses}
              lectures={mathLectures}
              problems={mathProblems}
              terms={subjectTerms}
              onUpdateCourse={async (syncId, title, subtitle, colorHex) => {
                await updateMathCourseRemote(syncId, {
                  title,
                  subtitle,
                  coverColorHex: colorHex,
                });
                await refreshAll(true);
                showToast(`已更新${meta.shortTitle}課程資訊`);
              }}
              onDeleteCourse={async (syncId) => {
                await softDeleteMathCourseRemote(syncId);
                await refreshAll(true);
                showToast(`已刪除${meta.shortTitle}課程（將同步至手機）`);
              }}
              onUpdateLectureMeta={async (lectureSyncId, patch) => {
                await updateMathLectureMetaRemote(lectureSyncId, patch);
                await refreshAll(true);
                showToast("已更新講義章節與頁數");
              }}
              onDeleteLecture={async (lectureSyncId) => {
                await softDeleteMathLectureRemote(lectureSyncId);
                await refreshAll(true);
                showToast("已刪除講義頁（已收錄題目與術語卡將保留）");
              }}
              onToggleProblemStar={async (prob) => {
                await updateMathProblemRemote(prob.sync_id, { is_starred: !prob.is_starred });
                await refreshAll(true);
              }}
              onDeleteProblem={async (problemSyncId) => {
                await softDeleteMathProblemRemote(problemSyncId);
                await refreshAll(true);
                showToast("已刪除題目");
              }}
              onToggleTermStar={async (term) => {
                await updateSubjectTermRemote(term.sync_id, { is_starred: !term.is_starred });
                await refreshAll(true);
              }}
              onDeleteTerm={async (termSyncId) => {
                await softDeleteSubjectTermRemote(termSyncId);
                await refreshAll(true);
                showToast("已刪除縮寫術語卡");
              }}
            />
          }
        />
        <Route
          path={`${prefix}/courses/:courseId/lectures/:lectureId`}
          element={
            <MathLectureDetailPage
              subjectType={subjectType}
              courses={mathCourses}
              lectures={mathLectures}
              problems={mathProblems}
              terms={subjectTerms}
              onUpdateLectureMeta={async (lectureSyncId, patch) => {
                await updateMathLectureMetaRemote(lectureSyncId, patch);
                await refreshAll(true);
                showToast("已更新講義章節與頁數");
              }}
              onDeleteLecture={async (lectureSyncId) => {
                await softDeleteMathLectureRemote(lectureSyncId);
                await refreshAll(true);
                showToast("已刪除講義頁");
              }}
              onSaveTerm={async (courseSyncId, lectureSyncId, term) => {
                const inserted = await addSingleSubjectTermRemote({
                  userId,
                  courseSyncId,
                  lectureSyncId,
                  subjectType,
                  term,
                });
                await refreshAll(true);
                showToast(
                  inserted
                    ? `已將「${term.acronym || term.termEn}」收錄至縮寫術語卡庫！`
                    : "此縮寫術語已在課程卡庫中"
                );
              }}
            />
          }
        />
        <Route
          path={`${prefix}/problems/:problemId`}
          element={
            <MathProblemStudyPage
              subjectType={subjectType}
              courses={mathCourses}
              lectures={mathLectures}
              problems={mathProblems}
              onToggleStar={async (prob) => {
                await updateMathProblemRemote(prob.sync_id, { is_starred: !prob.is_starred });
                await refreshAll(true);
              }}
              onDeleteProblem={async (problemSyncId) => {
                await softDeleteMathProblemRemote(problemSyncId);
                await refreshAll(true);
                showToast("已刪除題目");
              }}
              onSaveVariant={async (courseSyncId, sourceProblemSyncId, variant) => {
                await saveStandaloneMathProblemRemote({
                  userId,
                  courseSyncId,
                  sourceProblemSyncId,
                  problem: variant,
                });
                await refreshAll(true);
                showToast("已將 AI 變題收藏至課程題庫！");
              }}
              onSubmitReview={async (targetProblem, payload) => {
                const { updatedProblem, schedule } = await submitMathProblemReviewRemote({
                  userId,
                  problem: targetProblem,
                  rating: payload.rating,
                  hintsUsed: payload.hintsUsed,
                  gradingVerdict: payload.gradingVerdict,
                  errorSummaryZh: payload.errorSummaryZh,
                });
                setMathProblems((prev) =>
                  prev.map((item) =>
                    item.sync_id === updatedProblem.sync_id ? updatedProblem : item
                  )
                );
                return schedule;
              }}
            />
          }
        />
      </>
    );
  };

  return (
    <HashRouter>
      {toast && <div className="toast-banner">{toast}</div>}
      <Layout
        userEmail={userEmail}
        dueCount={dueCount}
        mathDueCount={mathDueCount}
        commDueCount={commDueCount}
        isRefreshing={refreshing}
        onRefresh={() => void refreshAll(false)}
        onSignOut={async () => {
          activeUserIdRef.current = null;
          clearAccountStateAndCaches();
          // 僅登出本機瀏覽器，不影響同一帳號在 Android 手機上的登入憑證
          await supabase.auth.signOut({ scope: "local" });
        }}
      >
        <Routes>
          {/* ===== 核心統一三主頁 ===== */}
          <Route
            path="/"
            element={
              <LibraryPage
                books={books}
                notes={notes}
                vocab={vocab}
                mathCourses={mathCourses}
                mathLectures={mathLectures}
                mathProblems={mathProblems}
                subjectTerms={subjectTerms}
                onCreateBook={async (title, author, colorHex) => {
                  await createBookRemote({ userId, title, author, coverColorHex: colorHex });
                  await refreshAll(true);
                  showToast(`已建立書籍「${title}」`);
                }}
                onUpdateBook={async (syncId, title, author, colorHex) => {
                  await updateBookRemote(syncId, { title, author, coverColorHex: colorHex });
                  await refreshAll(true);
                  showToast("已更新書籍資訊");
                }}
                onDeleteBook={async (syncId) => {
                  await softDeleteBookRemote(syncId);
                  await refreshAll(true);
                  showToast("已刪除書籍（將同步至手機）");
                }}
                onCreateCourse={async (subjectType, title, subtitle, colorHex) => {
                  await createMathCourseRemote({
                    userId,
                    title,
                    subtitle,
                    coverColorHex: colorHex,
                    subjectType,
                  });
                  await refreshAll(true);
                  showToast(`已建立${SUBJECT_META[subjectType].shortTitle}課程「${title}」`);
                }}
                onUpdateCourse={async (syncId, title, subtitle, colorHex) => {
                  await updateMathCourseRemote(syncId, {
                    title,
                    subtitle,
                    coverColorHex: colorHex,
                  });
                  await refreshAll(true);
                  showToast("已更新課程資訊");
                }}
                onDeleteCourse={async (syncId) => {
                  await softDeleteMathCourseRemote(syncId);
                  await refreshAll(true);
                  showToast("已刪除課程（將同步至手機）");
                }}
              />
            }
          />

          <Route
            path="/scan"
            element={
              <UnifiedScanPage
                userId={userId}
                books={books}
                notes={notes}
                vocab={vocab}
                mathCourses={mathCourses}
                mathLectures={mathLectures}
                onCreateBook={async (title, author, colorHex) => {
                  const created = await createBookRemote({
                    userId,
                    title,
                    author,
                    coverColorHex: colorHex,
                  });
                  await refreshAll(true);
                  return created;
                }}
                onCreateCourse={async (subjectType, title, subtitle, colorHex) => {
                  const created = await createMathCourseRemote({
                    userId,
                    title,
                    subtitle,
                    coverColorHex: colorHex,
                    subjectType,
                  });
                  await refreshAll(true);
                  return created;
                }}
                onSaveEnglishRemote={saveAnalyzedNoteAndVocabRemote}
                onEnglishSaved={async (_bookSyncId, _noteSyncId, addedCount) => {
                  await refreshAll(true);
                  showToast(`已儲存筆記與 ${addedCount} 個單字至雲端！`);
                }}
                onEnglishBatchSaved={async (savedPages, totalVocab) => {
                  await refreshAll(true);
                  showToast(`已批次儲存 ${savedPages} 頁筆記與 ${totalVocab} 個單字至雲端！`);
                }}
                onSaveMathRemote={saveAnalyzedMathLectureRemote}
                onMathSaved={async (
                  subjectType,
                  _courseId,
                  _lectureId,
                  addedProblemCount,
                  addedTermCount
                ) => {
                  await refreshAll(true);
                  const meta = SUBJECT_META[subjectType];
                  const parts: string[] = [`已儲存${meta.shortTitle}講義`];
                  if (addedProblemCount > 0) parts.push(`收錄 ${addedProblemCount} 題`);
                  if (addedTermCount > 0) parts.push(`新增 ${addedTermCount} 張縮寫卡`);
                  showToast(`${parts.join("，")}至雲端！`);
                }}
                onMathBatchSaved={async (subjectType, savedPages, totalProblems, totalTerms) => {
                  await refreshAll(true);
                  const meta = SUBJECT_META[subjectType];
                  const parts: string[] = [`已批次儲存 ${savedPages} 頁${meta.shortTitle}講義`];
                  if (totalProblems > 0) parts.push(`收錄 ${totalProblems} 題`);
                  if (totalTerms > 0) parts.push(`新增 ${totalTerms} 張縮寫卡`);
                  showToast(`${parts.join("，")}至雲端！`);
                }}
              />
            }
          />

          <Route
            path="/study"
            element={
              <StudyCenterPage
                books={books}
                vocab={vocab}
                mathCourses={mathCourses}
                mathProblems={mathProblems}
                subjectTerms={subjectTerms}
                onSubmitVocabReview={async (targetVocab, rating) => {
                  const { updatedVocab, schedule } = await submitReviewRemote({
                    userId,
                    vocab: targetVocab,
                    rating,
                  });
                  setVocab((prev) =>
                    prev.map((item) => (item.sync_id === updatedVocab.sync_id ? updatedVocab : item))
                  );
                  return schedule;
                }}
                onToggleVocabStar={async (v) => {
                  await updateVocabRemote(v.sync_id, { is_starred: !v.is_starred });
                  await refreshAll(true);
                }}
                onUpdateVocab={async (syncId, meaningZh, nuanceNote) => {
                  await updateVocabRemote(syncId, {
                    meaning_zh: meaningZh,
                    nuance_note: nuanceNote,
                  });
                  await refreshAll(true);
                  showToast("已儲存修改");
                }}
                onDeleteVocab={async (syncId) => {
                  await softDeleteVocabRemote(syncId);
                  await refreshAll(true);
                  showToast("已刪除單字");
                }}
                onToggleProblemStar={async (prob) => {
                  await updateMathProblemRemote(prob.sync_id, { is_starred: !prob.is_starred });
                  await refreshAll(true);
                }}
                onSaveVariant={async (courseSyncId, sourceProblemSyncId, variant) => {
                  await saveStandaloneMathProblemRemote({
                    userId,
                    courseSyncId,
                    sourceProblemSyncId,
                    problem: variant,
                  });
                  await refreshAll(true);
                  showToast("已將 AI 變題收藏至課程題庫！");
                }}
                onSubmitProblemReview={async (targetProblem, payload) => {
                  const res = await submitMathProblemReviewRemote({
                    userId,
                    problem: targetProblem,
                    rating: payload.rating,
                    hintsUsed: payload.hintsUsed,
                    gradingVerdict: payload.gradingVerdict,
                    errorSummaryZh: payload.errorSummaryZh,
                  });
                  setMathProblems((prev) =>
                    prev.map((item) =>
                      item.sync_id === res.updatedProblem.sync_id ? res.updatedProblem : item
                    )
                  );
                  return res;
                }}
                onSubmitTermReview={async (targetTerm, rating) => {
                  const res = await submitTermReviewRemote({
                    userId,
                    term: targetTerm,
                    rating,
                  });
                  setSubjectTerms((prev) =>
                    prev.map((item) =>
                      item.sync_id === res.updatedTerm.sync_id ? res.updatedTerm : item
                    )
                  );
                  return res;
                }}
                onToggleTermStar={async (term) => {
                  await updateSubjectTermRemote(term.sync_id, { is_starred: !term.is_starred });
                  await refreshAll(true);
                }}
                onDeleteTerm={async (termSyncId) => {
                  await softDeleteSubjectTermRemote(termSyncId);
                  await refreshAll(true);
                  showToast("已刪除縮寫術語卡");
                }}
              />
            }
          />

          {/* ===== 英文詳情頁 ===== */}
          <Route
            path="/books/:bookId"
            element={
              <BookDetailPage
                books={books}
                notes={notes}
                vocab={vocab}
                onUpdateBook={async (syncId, title, author, colorHex) => {
                  await updateBookRemote(syncId, { title, author, coverColorHex: colorHex });
                  await refreshAll(true);
                  showToast("已更新書籍資訊");
                }}
                onDeleteBook={async (syncId) => {
                  await softDeleteBookRemote(syncId);
                  await refreshAll(true);
                  showToast("已刪除書籍（將同步至手機）");
                }}
                onDeleteNote={async (noteSyncId) => {
                  await softDeleteNoteRemote(noteSyncId);
                  await refreshAll(true);
                  showToast("已刪除筆記（已收錄單字將保留）");
                }}
                onToggleStar={async (v) => {
                  await updateVocabRemote(v.sync_id, { is_starred: !v.is_starred });
                  await refreshAll(true);
                }}
                onDeleteVocab={async (vocabSyncId) => {
                  await softDeleteVocabRemote(vocabSyncId);
                  await refreshAll(true);
                  showToast("已刪除單字");
                }}
              />
            }
          />
          <Route
            path="/books/:bookId/notes/:noteId"
            element={
              <NoteDetailPage
                books={books}
                notes={notes}
                vocab={vocab}
                onAddVocab={async (bookSyncId: string, noteSyncId: string, v: SuggestedVocab) => {
                  await addSingleVocabRemote({ userId, bookSyncId, noteSyncId, vocab: v });
                  await refreshAll(true);
                  showToast(`已將「${v.word}」加入本書字庫！`);
                }}
                onUpdateNoteMeta={async (noteSyncId, patch) => {
                  await updateNoteMetaRemote(noteSyncId, patch);
                  await refreshAll(true);
                  showToast("已更新書頁章節與頁數");
                }}
                onDeleteNote={async (noteSyncId: string) => {
                  await softDeleteNoteRemote(noteSyncId);
                  await refreshAll(true);
                  showToast("已刪除筆記");
                }}
              />
            }
          />

          {/* ===== 數學與通訊詳情頁 ===== */}
          {renderSubjectDetailRoutes("MATH")}
          {renderSubjectDetailRoutes("COMM")}

          {/* ===== 舊網址無縫向下相容導向 ===== */}
          <Route
            path="/vocab"
            element={
              <LegacyRedirect
                toPath="/study"
                fixedParams={{ subject: "english", tab: "vocab" }}
              />
            }
          />
          <Route
            path="/review"
            element={
              <LegacyRedirect
                toPath="/study"
                fixedParams={{ subject: "english", tab: "quiz" }}
              />
            }
          />
          <Route
            path="/upload"
            element={<LegacyRedirect toPath="/scan" fixedParams={{ target: "ENGLISH" }} />}
          />
          <Route
            path="/math"
            element={<LegacyRedirect toPath="/" fixedParams={{ subject: "math" }} />}
          />
          <Route
            path="/math/upload"
            element={<LegacyRedirect toPath="/scan" fixedParams={{ target: "MATH" }} />}
          />
          <Route
            path="/math/review"
            element={
              <LegacyRedirect
                toPath="/study"
                fixedParams={{ subject: "math", tab: "problems" }}
              />
            }
          />
          <Route
            path="/comm"
            element={<LegacyRedirect toPath="/" fixedParams={{ subject: "comm" }} />}
          />
          <Route
            path="/comm/upload"
            element={<LegacyRedirect toPath="/scan" fixedParams={{ target: "COMM" }} />}
          />
          <Route
            path="/comm/review"
            element={
              <LegacyRedirect
                toPath="/study"
                fixedParams={{ subject: "comm" }}
                defaultParams={{ tab: "problems" }}
              />
            }
          />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Layout>
    </HashRouter>
  );
};
