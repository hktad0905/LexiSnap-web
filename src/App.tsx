import React, { useCallback, useEffect, useRef, useState } from "react";
import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import type { Session } from "@supabase/supabase-js";
import { Layout } from "./components/Layout";
import { clearWebLookupCache } from "./lib/aiClient";
import { clearWebMathLookupCache } from "./lib/mathAiClient";
import {
  createMathCourseRemote,
  fetchLatestMathUpdatedAt,
  fetchMathLibrary,
  saveAnalyzedMathLectureRemote,
  saveStandaloneMathProblemRemote,
  softDeleteMathCourseRemote,
  softDeleteMathLectureRemote,
  softDeleteMathProblemRemote,
  submitMathProblemReviewRemote,
  updateMathCourseRemote,
  updateMathProblemRemote,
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
  updateVocabRemote,
} from "./lib/syncService";
import { AuthPage } from "./pages/AuthPage";
import { BookDetailPage } from "./pages/BookDetailPage";
import { BooksPage } from "./pages/BooksPage";
import { MathCourseDetailPage } from "./pages/MathCourseDetailPage";
import { MathCoursesPage } from "./pages/MathCoursesPage";
import { MathLectureDetailPage } from "./pages/MathLectureDetailPage";
import { MathProblemStudyPage } from "./pages/MathProblemStudyPage";
import { MathReviewPage } from "./pages/MathReviewPage";
import { MathUploadPage } from "./pages/MathUploadPage";
import { NoteDetailPage } from "./pages/NoteDetailPage";
import { ReviewQuizPage } from "./pages/ReviewQuizPage";
import { UploadAnalyzePage } from "./pages/UploadAnalyzePage";
import { VocabPage } from "./pages/VocabPage";
import type { MathCourseRow, MathLectureRow, MathProblemRow } from "./types/mathModels";
import type { BookRow, ReadingNoteRow, SuggestedVocab, VocabEntryRow } from "./types/models";

export const App: React.FC = () => {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [books, setBooks] = useState<BookRow[]>([]);
  const [notes, setNotes] = useState<ReadingNoteRow[]>([]);
  const [vocab, setVocab] = useState<VocabEntryRow[]>([]);
  const [mathCourses, setMathCourses] = useState<MathCourseRow[]>([]);
  const [mathLectures, setMathLectures] = useState<MathLectureRow[]>([]);
  const [mathProblems, setMathProblems] = useState<MathProblemRow[]>([]);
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
          snapshotMax = Math.max(
            snapshotMax,
            ...mathRes.data.courses.map((c) => c.updated_at),
            ...mathRes.data.lectures.map((l) => l.updated_at),
            ...mathRes.data.problems.map((p) => p.updated_at)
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
            mathRes.err instanceof Error ? `數學資料同步失敗：${mathRes.err.message}` : "數學資料同步失敗"
          );
        } else if (!bookRes.ok && !silent) {
          showToast(
            bookRes.err instanceof Error ? `書架資料同步失敗：${bookRes.err.message}` : "書架資料同步失敗"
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

  // 網頁開啟期間自動偵測手機端新上傳／修改／刪除的資料（每 10 秒＋切回分頁即時檢查，涵蓋英文書與數學講義）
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

  if (!authReady) {
    return (
      <div className="auth-page">
        <div className="spinner" />
      </div>
    );
  }

  if (!session) {
    return <AuthPage />;
  }

  const userId = session.user.id;
  const userEmail = session.user.email ?? "已登入帳號";
  const now = Date.now();
  const dueCount = vocab.filter((v) => v.next_review_at <= now).length;
  const mathDueCount = mathProblems.filter((p) => p.next_review_at <= now).length;

  return (
    <HashRouter>
      {toast && <div className="toast-banner">{toast}</div>}
      <Layout
        userEmail={userEmail}
        dueCount={dueCount}
        mathDueCount={mathDueCount}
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
          <Route
            path="/"
            element={
              <BooksPage
                books={books}
                notes={notes}
                vocab={vocab}
                onCreateBook={async (title, author, colorHex) => {
                  await createBookRemote({ userId, title, author, coverColorHex: colorHex });
                  await refreshAll(true);
                  showToast(`已建立書籍「${title}」`);
                }}
              />
            }
          />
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
                onDeleteNote={async (noteSyncId: string) => {
                  await softDeleteNoteRemote(noteSyncId);
                  await refreshAll(true);
                  showToast("已刪除筆記");
                }}
              />
            }
          />
          <Route
            path="/vocab"
            element={
              <VocabPage
                books={books}
                vocab={vocab}
                onToggleStar={async (v) => {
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
              />
            }
          />
          <Route
            path="/review"
            element={
              <ReviewQuizPage
                books={books}
                vocab={vocab}
                onSubmitReview={async (targetVocab, rating) => {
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
              />
            }
          />
          <Route
            path="/upload"
            element={
              <UploadAnalyzePage
                userId={userId}
                books={books}
                vocab={vocab}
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
                onSaveRemote={saveAnalyzedNoteAndVocabRemote}
                onSaved={async (_bookSyncId, _noteSyncId, addedCount) => {
                  await refreshAll(true);
                  showToast(`已儲存筆記與 ${addedCount} 個單字至雲端！`);
                }}
              />
            }
          />

          {/* ===== 數學講義與解題複習分區 ===== */}
          <Route
            path="/math"
            element={
              <MathCoursesPage
                courses={mathCourses}
                lectures={mathLectures}
                problems={mathProblems}
                onCreateCourse={async (title, subtitle, colorHex) => {
                  await createMathCourseRemote({
                    userId,
                    title,
                    subtitle,
                    coverColorHex: colorHex,
                  });
                  await refreshAll(true);
                  showToast(`已建立數學課程「${title}」`);
                }}
                onUpdateCourse={async (syncId, title, subtitle, colorHex) => {
                  await updateMathCourseRemote(syncId, {
                    title,
                    subtitle,
                    coverColorHex: colorHex,
                  });
                  await refreshAll(true);
                  showToast("已更新數學課程資訊");
                }}
                onDeleteCourse={async (syncId) => {
                  await softDeleteMathCourseRemote(syncId);
                  await refreshAll(true);
                  showToast("已刪除數學課程（將同步至手機）");
                }}
              />
            }
          />
          <Route
            path="/math/upload"
            element={
              <MathUploadPage
                userId={userId}
                courses={mathCourses}
                onCreateCourse={async (title, subtitle, colorHex) => {
                  const created = await createMathCourseRemote({
                    userId,
                    title,
                    subtitle,
                    coverColorHex: colorHex,
                  });
                  await refreshAll(true);
                  return created;
                }}
                onSaveRemote={saveAnalyzedMathLectureRemote}
                onSaved={async (_courseId, _lectureId, addedProblemCount) => {
                  await refreshAll(true);
                  showToast(`已儲存數學講義並收錄 ${addedProblemCount} 道題目至雲端！`);
                }}
              />
            }
          />
          <Route
            path="/math/courses/:courseId"
            element={
              <MathCourseDetailPage
                courses={mathCourses}
                lectures={mathLectures}
                problems={mathProblems}
                onUpdateCourse={async (syncId, title, subtitle, colorHex) => {
                  await updateMathCourseRemote(syncId, {
                    title,
                    subtitle,
                    coverColorHex: colorHex,
                  });
                  await refreshAll(true);
                  showToast("已更新數學課程資訊");
                }}
                onDeleteCourse={async (syncId) => {
                  await softDeleteMathCourseRemote(syncId);
                  await refreshAll(true);
                  showToast("已刪除數學課程（將同步至手機）");
                }}
                onDeleteLecture={async (lectureSyncId) => {
                  await softDeleteMathLectureRemote(lectureSyncId);
                  await refreshAll(true);
                  showToast("已刪除講義頁（已收錄題目將保留）");
                }}
                onToggleProblemStar={async (prob) => {
                  await updateMathProblemRemote(prob.sync_id, { is_starred: !prob.is_starred });
                  await refreshAll(true);
                }}
                onDeleteProblem={async (problemSyncId) => {
                  await softDeleteMathProblemRemote(problemSyncId);
                  await refreshAll(true);
                  showToast("已刪除數學題目");
                }}
              />
            }
          />
          <Route
            path="/math/courses/:courseId/lectures/:lectureId"
            element={
              <MathLectureDetailPage
                courses={mathCourses}
                lectures={mathLectures}
                problems={mathProblems}
                onDeleteLecture={async (lectureSyncId) => {
                  await softDeleteMathLectureRemote(lectureSyncId);
                  await refreshAll(true);
                  showToast("已刪除講義頁");
                }}
              />
            }
          />
          <Route
            path="/math/problems/:problemId"
            element={
              <MathProblemStudyPage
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
                  showToast("已刪除數學題目");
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
          <Route
            path="/math/review"
            element={
              <MathReviewPage
                courses={mathCourses}
                problems={mathProblems}
                onToggleStar={async (prob) => {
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
                onSubmitReview={async (targetProblem, payload) => {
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
              />
            }
          />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Layout>
    </HashRouter>
  );
};
