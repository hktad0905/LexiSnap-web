import React, { useCallback, useEffect, useState } from "react";
import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import type { Session } from "@supabase/supabase-js";
import { Layout } from "./components/Layout";
import { supabase } from "./lib/supabase";
import {
  addSingleVocabRemote,
  createBookRemote,
  fetchLibrary,
  saveAnalyzedNoteAndVocabRemote,
  softDeleteBookRemote,
  softDeleteNoteRemote,
  softDeleteVocabRemote,
  updateBookRemote,
  updateVocabRemote,
} from "./lib/syncService";
import { AuthPage } from "./pages/AuthPage";
import { BookDetailPage } from "./pages/BookDetailPage";
import { BooksPage } from "./pages/BooksPage";
import { NoteDetailPage } from "./pages/NoteDetailPage";
import { UploadAnalyzePage } from "./pages/UploadAnalyzePage";
import { VocabPage } from "./pages/VocabPage";
import type { BookRow, ReadingNoteRow, SuggestedVocab, VocabEntryRow } from "./types/models";

export const App: React.FC = () => {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [books, setBooks] = useState<BookRow[]>([]);
  const [notes, setNotes] = useState<ReadingNoteRow[]>([]);
  const [vocab, setVocab] = useState<VocabEntryRow[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const refreshAll = useCallback(
    async (silent = false) => {
      setRefreshing(true);
      try {
        const snapshot = await fetchLibrary();
        setBooks(snapshot.books);
        setNotes(snapshot.notes);
        setVocab(snapshot.vocab);
        if (!silent) showToast("已同步雲端最新資料");
      } catch (err) {
        showToast(err instanceof Error ? err.message : "同步雲端資料失敗");
      } finally {
        setRefreshing(false);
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
    if (session) {
      void refreshAll(true);
    } else {
      setBooks([]);
      setNotes([]);
      setVocab([]);
    }
  }, [session, refreshAll]);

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

  return (
    <HashRouter>
      {toast && <div className="toast-banner">{toast}</div>}
      <Layout
        userEmail={userEmail}
        isRefreshing={refreshing}
        onRefresh={() => void refreshAll(false)}
        onSignOut={async () => {
          await supabase.auth.signOut();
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
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Layout>
    </HashRouter>
  );
};
