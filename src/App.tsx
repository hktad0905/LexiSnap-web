import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HashRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import type { Session } from "@supabase/supabase-js";
import { Layout } from "./components/Layout";
import { clearWebLookupCache } from "./lib/aiClient";
import { clearWebMathLookupCache } from "./lib/mathAiClient";
import {
  addSingleSubjectTermRemote,
  createMathCourseRemote,
  decodeMathSegments,
  decodeMathTerms,
  fetchMathLibrary,
  normalizeSubjectTermKey,
  saveAnalyzedMathLectureRemote,
  saveStandaloneMathProblemRemote,
  softDeleteMathCourseRemote,
  softDeleteMathLectureRemote,
  softDeleteMathProblemRemote,
  softDeleteSubjectTermRemote,
  submitMathProblemReviewRemote,
  submitTermReviewRemote,
  updateMathCourseRemote,
  updateMathLectureContentRemote,
  updateMathLectureMetaRemote,
  updateMathProblemRemote,
  updateSubjectTermRemote,
} from "./lib/mathSyncService";
import { clearSignedUrlCache, supabase } from "./lib/supabase";
import {
  addSingleVocabRemote,
  createBookRemote,
  fetchLibrary,
  saveAnalyzedNoteAndVocabRemote,
  softDeleteBookRemote,
  softDeleteNoteRemote,
  softDeleteVocabRemote,
  submitReviewRemote,
  updateBookRemote,
  updateNoteMetaRemote,
  updateNoteTranslationRemote,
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
  const initialLoadedUserIdRef = useRef<string | null>(null);
  const refreshInFlightRef = useRef<boolean>(false);
  const queuedRefreshRef = useRef<{ silent: boolean; customToast?: string } | null>(null);

  const clearAccountStateAndCaches = useCallback(() => {
    setBooks([]);
    setNotes([]);
    setVocab([]);
    setMathCourses([]);
    setMathLectures([]);
    setMathProblems([]);
    setSubjectTerms([]);
    initialLoadedUserIdRef.current = null;
    queuedRefreshRef.current = null;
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
      if (refreshInFlightRef.current) {
        queuedRefreshRef.current = {
          silent: (queuedRefreshRef.current?.silent ?? true) && silent,
          customToast: customToast ?? queuedRefreshRef.current?.customToast,
        };
        return;
      }

      refreshInFlightRef.current = true;
      setRefreshing(true);
      try {
        const [bookRes, mathRes] = await Promise.all([
          fetchLibrary(uid).then(
            (data) => ({ ok: true as const, data }),
            (err) => ({ ok: false as const, err })
          ),
          fetchMathLibrary(uid).then(
            (data) => ({ ok: true as const, data }),
            (err) => ({ ok: false as const, err })
          ),
        ]);
        // 防止在非同步查詢期間切換帳號或登出導致舊帳號資料覆蓋畫面
        if (activeUserIdRef.current !== uid) return;

        if (!bookRes.ok && !mathRes.ok) {
          throw bookRes.err;
        }

        if (bookRes.ok) {
          setBooks(bookRes.data.books);
          setNotes(bookRes.data.notes);
          setVocab(bookRes.data.vocab);
        }
        if (mathRes.ok) {
          setMathCourses(mathRes.data.courses);
          setMathLectures(mathRes.data.lectures);
          setMathProblems(mathRes.data.problems);
          setSubjectTerms(mathRes.data.terms);
        }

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
        refreshInFlightRef.current = false;
        if (activeUserIdRef.current === uid) {
          setRefreshing(false);
          const queued = queuedRefreshRef.current;
          queuedRefreshRef.current = null;
          if (queued) {
            void refreshAll(queued.silent, uid, queued.customToast);
          }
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
      setSession((prev) => {
        // 僅在登入身分或存取權杖改變時更新狀態，避免無謂重繪
        if (
          prev?.user.id === nextSession?.user.id &&
          prev?.access_token === nextSession?.access_token
        ) {
          return prev;
        }
        return nextSession;
      });
    });
    return () => subscription.unsubscribe();
  }, []);

  // 開啟網頁或切換登入帳號時僅自動同步一次；後續僅於有新增／修改資料或點擊手動同步按鈕時更新
  const sessionUserId = session?.user.id ?? null;
  useEffect(() => {
    if (activeUserIdRef.current !== sessionUserId) {
      clearAccountStateAndCaches();
      activeUserIdRef.current = sessionUserId;
    }
    if (sessionUserId && initialLoadedUserIdRef.current !== sessionUserId) {
      initialLoadedUserIdRef.current = sessionUserId;
      void refreshAll(true, sessionUserId);
    }
  }, [sessionUserId, refreshAll, clearAccountStateAndCaches]);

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
              onApplyCustomTermMeaning={async ({
                courseSyncId,
                lectureSyncId,
                updatedTerm,
                previousTermZh,
              }) => {
                const targetLecture = mathLectures.find((l) => l.sync_id === lectureSyncId);
                const newTermZh = updatedTerm.termZh.trim();
                const oldTermZh = previousTermZh.trim();
                const shouldReplaceInText =
                  oldTermZh.length >= 2 && newTermZh.length > 0 && oldTermZh !== newTermZh;
                let replacedPassage = false;

                if (targetLecture) {
                  const existingTerms = decodeMathTerms(targetLecture.terms_json);
                  const targetKey = normalizeSubjectTermKey(
                    updatedTerm.termEn || updatedTerm.acronym || "",
                    updatedTerm.acronym || ""
                  );
                  let matchedInTerms = false;
                  const nextTerms = existingTerms.map((t) => {
                    const key = normalizeSubjectTermKey(t.termEn || t.acronym || "", t.acronym || "");
                    if (
                      key === targetKey ||
                      (updatedTerm.termEn &&
                        t.termEn.trim().toLowerCase() === updatedTerm.termEn.trim().toLowerCase()) ||
                      (updatedTerm.acronym &&
                        t.acronym &&
                        t.acronym.trim().toLowerCase() === updatedTerm.acronym.trim().toLowerCase())
                    ) {
                      matchedInTerms = true;
                      return { ...t, termZh: newTermZh };
                    }
                    return t;
                  });
                  if (!matchedInTerms) {
                    nextTerms.push({ ...updatedTerm, termZh: newTermZh });
                  }

                  const existingSegments = decodeMathSegments(targetLecture.segments_json);
                  const nextSegments = shouldReplaceInText
                    ? existingSegments.map((seg) => {
                        const nextZh = seg.chineseZhLatex.includes(oldTermZh)
                          ? seg.chineseZhLatex.split(oldTermZh).join(newTermZh)
                          : seg.chineseZhLatex;
                        const nextTitleZh = seg.titleZh.includes(oldTermZh)
                          ? seg.titleZh.split(oldTermZh).join(newTermZh)
                          : seg.titleZh;
                        if (nextZh !== seg.chineseZhLatex || nextTitleZh !== seg.titleZh) {
                          replacedPassage = true;
                        }
                        return { ...seg, chineseZhLatex: nextZh, titleZh: nextTitleZh };
                      })
                    : existingSegments;

                  const nextTitle =
                    shouldReplaceInText && targetLecture.title_zh.includes(oldTermZh)
                      ? ((replacedPassage = true), targetLecture.title_zh.split(oldTermZh).join(newTermZh))
                      : targetLecture.title_zh;
                  const nextSummary =
                    shouldReplaceInText && targetLecture.summary_zh.includes(oldTermZh)
                      ? ((replacedPassage = true),
                        targetLecture.summary_zh.split(oldTermZh).join(newTermZh))
                      : targetLecture.summary_zh;

                  const nextTermsJson = JSON.stringify(nextTerms);
                  const nextSegmentsJson = JSON.stringify(nextSegments);
                  const updatedAt = await updateMathLectureContentRemote(lectureSyncId, {
                    terms_json: nextTermsJson,
                    segments_json: nextSegmentsJson,
                    title_zh: nextTitle,
                    summary_zh: nextSummary,
                  });

                  setMathLectures((prev) =>
                    prev.map((l) =>
                      l.sync_id === lectureSyncId
                        ? {
                            ...l,
                            terms_json: nextTermsJson,
                            segments_json: nextSegmentsJson,
                            title_zh: nextTitle,
                            summary_zh: nextSummary,
                            updated_at: updatedAt,
                          }
                        : l
                    )
                  );
                }

                // 若課程術語卡庫已有此詞，同步更新其繁中釋義
                const matchingCard = subjectTerms.find(
                  (t) =>
                    t.course_sync_id === courseSyncId &&
                    ((updatedTerm.termEn &&
                      t.term_en.trim().toLowerCase() === updatedTerm.termEn.trim().toLowerCase()) ||
                      (updatedTerm.acronym &&
                        t.acronym &&
                        t.acronym.trim().toLowerCase() === updatedTerm.acronym.trim().toLowerCase()))
                );
                if (matchingCard) {
                  await updateSubjectTermRemote(matchingCard.sync_id, { term_zh: newTermZh });
                  setSubjectTerms((prev) =>
                    prev.map((t) =>
                      t.sync_id === matchingCard.sync_id
                        ? { ...t, term_zh: newTermZh, updated_at: Date.now() }
                        : t
                    )
                  );
                }

                const label = updatedTerm.acronym || updatedTerm.termEn;
                showToast(
                  replacedPassage
                    ? `已將「${label}」更改為「${newTermZh}」，並同步更新本頁譯文！`
                    : `已將「${label}」更改為「${newTermZh}」並同步至雲端！`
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
                onApplyCustomWordMeaning={async (
                  bookSyncId: string,
                  noteSyncId: string,
                  updatedVocab: SuggestedVocab,
                  previousMeaningZh: string
                ) => {
                  const newMeaning = updatedVocab.meaningZh.trim();
                  const oldMeaning = previousMeaningZh.trim();
                  const existing = vocab.find(
                    (v) =>
                      v.book_sync_id === bookSyncId &&
                      (v.word.toLowerCase() === updatedVocab.word.trim().toLowerCase() ||
                        (updatedVocab.surfaceForm &&
                          v.surface_form.toLowerCase() ===
                            updatedVocab.surfaceForm.trim().toLowerCase()))
                  );
                  if (existing) {
                    await updateVocabRemote(existing.sync_id, { meaning_zh: newMeaning });
                    setVocab((prev) =>
                      prev.map((v) =>
                        v.sync_id === existing.sync_id
                          ? { ...v, meaning_zh: newMeaning, updated_at: Date.now() }
                          : v
                      )
                    );
                  } else {
                    const inserted = await addSingleVocabRemote({
                      userId,
                      bookSyncId,
                      noteSyncId,
                      vocab: { ...updatedVocab, meaningZh: newMeaning },
                    });
                    setVocab((prev) => [inserted, ...prev]);
                  }

                  let replacedNote = false;
                  const targetNote = notes.find((n) => n.sync_id === noteSyncId);
                  if (
                    targetNote &&
                    targetNote.translated_text_zh &&
                    oldMeaning.length >= 2 &&
                    newMeaning &&
                    oldMeaning !== newMeaning &&
                    targetNote.translated_text_zh.includes(oldMeaning)
                  ) {
                    const nextTranslated = targetNote.translated_text_zh
                      .split(oldMeaning)
                      .join(newMeaning);
                    const updatedAt = await updateNoteTranslationRemote(noteSyncId, nextTranslated);
                    setNotes((prev) =>
                      prev.map((n) =>
                        n.sync_id === noteSyncId
                          ? { ...n, translated_text_zh: nextTranslated, updated_at: updatedAt }
                          : n
                      )
                    );
                    replacedNote = true;
                  }

                  showToast(
                    replacedNote
                      ? `已將「${updatedVocab.word}」更改為「${newMeaning}」，並同步更新字庫與本頁譯文！`
                      : `已將「${updatedVocab.word}」更改為「${newMeaning}」並同步儲存！`
                  );
                }}
                onUpdateNoteMeta={async (noteSyncId, patch) => {
                  const updatedAt = await updateNoteMetaRemote(noteSyncId, patch);
                  setNotes((prev) =>
                    prev.map((n) =>
                      n.sync_id === noteSyncId
                        ? {
                            ...n,
                            chapter: patch.chapter.trim(),
                            page_label: patch.pageLabel.trim(),
                            updated_at: updatedAt,
                          }
                        : n
                    )
                  );
                  await refreshAll(true);
                  showToast("已更新書頁章節與頁數");
                }}
                onUpdateNoteTranslation={async (noteSyncId, translatedTextZh) => {
                  const updatedAt = await updateNoteTranslationRemote(noteSyncId, translatedTextZh);
                  setNotes((prev) =>
                    prev.map((n) =>
                      n.sync_id === noteSyncId
                        ? {
                            ...n,
                            translated_text_zh: translatedTextZh.trim(),
                            updated_at: updatedAt,
                          }
                        : n
                    )
                  );
                  showToast("已補齊並同步逐段中文翻譯！");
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
