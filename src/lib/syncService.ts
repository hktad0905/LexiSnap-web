import { normalizePageLabel } from "./pageLabel";
import { calculateNextSrs, type ReviewRating, type SrsScheduleResult } from "./quizEngine";
import { supabase, uploadPageThumbnail } from "./supabase";
import type {
  BookRow,
  PhraseNote,
  ReadingNoteRow,
  SuggestedVocab,
  VocabEntryRow,
} from "../types/models";

export interface LibrarySnapshot {
  books: BookRow[];
  notes: ReadingNoteRow[];
  vocab: VocabEntryRow[];
}

export function decodeKeyPoints(jsonStr: string): string[] {
  try {
    const parsed = JSON.parse(jsonStr);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function decodePhrases(jsonStr: string): PhraseNote[] {
  try {
    const parsed = JSON.parse(jsonStr);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function fetchLatestRemoteUpdatedAt(userId: string): Promise<number> {
  const [bookRes, noteRes, vocabRes] = await Promise.all([
    supabase
      .from("books")
      .select("updated_at")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .limit(1),
    supabase
      .from("reading_notes")
      .select("updated_at")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .limit(1),
    supabase
      .from("vocab_entries")
      .select("updated_at")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .limit(1),
  ]);

  if (bookRes.error || noteRes.error || vocabRes.error) {
    return 0;
  }

  const maxBook = Number(bookRes.data?.[0]?.updated_at ?? 0);
  const maxNote = Number(noteRes.data?.[0]?.updated_at ?? 0);
  const maxVocab = Number(vocabRes.data?.[0]?.updated_at ?? 0);
  return Math.max(0, maxBook, maxNote, maxVocab);
}

export async function fetchLibrary(userId: string): Promise<LibrarySnapshot> {
  const [booksRes, notesRes, vocabRes] = await Promise.all([
    supabase
      .from("books")
      .select("*")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false }),
    supabase
      .from("reading_notes")
      .select("*")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
    supabase
      .from("vocab_entries")
      .select("*")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
  ]);

  if (booksRes.error) throw new Error(booksRes.error.message);
  if (notesRes.error) throw new Error(notesRes.error.message);
  if (vocabRes.error) throw new Error(vocabRes.error.message);

  return {
    books: (booksRes.data ?? []) as BookRow[],
    notes: (notesRes.data ?? []) as ReadingNoteRow[],
    vocab: (vocabRes.data ?? []) as VocabEntryRow[],
  };
}

export async function createBookRemote(params: {
  userId: string;
  title: string;
  author: string;
  coverColorHex: string;
}): Promise<BookRow> {
  const now = Date.now();
  const row: BookRow = {
    sync_id: crypto.randomUUID(),
    user_id: params.userId,
    title: params.title.trim(),
    author: params.author.trim(),
    cover_color_hex: params.coverColorHex,
    created_at: now,
    updated_at: now,
    deleted_at: null,
  };
  const { error } = await supabase.from("books").insert(row);
  if (error) throw new Error(`建立書籍失敗：${error.message}`);
  return row;
}

export async function updateBookRemote(
  syncId: string,
  patch: { title: string; author: string; coverColorHex: string }
): Promise<void> {
  const { error } = await supabase
    .from("books")
    .update({
      title: patch.title.trim(),
      author: patch.author.trim(),
      cover_color_hex: patch.coverColorHex,
      updated_at: Date.now(),
    })
    .eq("sync_id", syncId);
  if (error) throw new Error(`更新書籍失敗：${error.message}`);
}

export async function softDeleteBookRemote(bookSyncId: string): Promise<void> {
  const now = Date.now();
  await supabase
    .from("vocab_entries")
    .update({ deleted_at: now, updated_at: now })
    .eq("book_sync_id", bookSyncId)
    .is("deleted_at", null);

  await supabase
    .from("reading_notes")
    .update({ deleted_at: now, updated_at: now })
    .eq("book_sync_id", bookSyncId)
    .is("deleted_at", null);

  const { error } = await supabase
    .from("books")
    .update({ deleted_at: now, updated_at: now })
    .eq("sync_id", bookSyncId);
  if (error) throw new Error(`刪除書籍失敗：${error.message}`);
}

export async function softDeleteNoteRemote(noteSyncId: string): Promise<void> {
  const now = Date.now();
  await supabase
    .from("vocab_entries")
    .update({ note_sync_id: null, updated_at: now })
    .eq("note_sync_id", noteSyncId)
    .is("deleted_at", null);

  const { error } = await supabase
    .from("reading_notes")
    .update({ deleted_at: now, updated_at: now })
    .eq("sync_id", noteSyncId);
  if (error) throw new Error(`刪除筆記失敗：${error.message}`);
}

export async function updateNoteMetaRemote(
  noteSyncId: string,
  patch: { chapter: string; pageLabel: string }
): Promise<number> {
  const now = Date.now();
  const { error } = await supabase
    .from("reading_notes")
    .update({
      chapter: patch.chapter.trim(),
      page_label: normalizePageLabel(patch.pageLabel),
      updated_at: now,
    })
    .eq("sync_id", noteSyncId);
  if (error) throw new Error(`更新筆記章節與頁數失敗：${error.message}`);
  return now;
}

export async function updateNoteTranslationRemote(
  noteSyncId: string,
  translatedTextZh: string
): Promise<number> {
  const now = Date.now();
  const { error } = await supabase
    .from("reading_notes")
    .update({
      translated_text_zh: translatedTextZh.trim(),
      updated_at: now,
    })
    .eq("sync_id", noteSyncId);
  if (error) throw new Error(`儲存中文翻譯失敗：${error.message}`);
  return now;
}

export async function saveAnalyzedNoteAndVocabRemote(params: {
  userId: string;
  bookSyncId: string;
  chapter: string;
  pageLabel: string;
  thumbnailBlob: Blob | null;
  extractedText: string;
  translatedTextZh?: string;
  summaryZh: string;
  keyTakeaways: string[];
  phrases: PhraseNote[];
  selectedVocab: SuggestedVocab[];
  existingWordsInBook: Set<string>;
}): Promise<{ noteSyncId: string; addedCount: number; skippedCount: number }> {
  const now = Date.now();
  const noteSyncId = crypto.randomUUID();
  let remoteImagePath = "";

  if (params.thumbnailBlob) {
    remoteImagePath = await uploadPageThumbnail(params.userId, noteSyncId, params.thumbnailBlob);
  }

  const noteRow: ReadingNoteRow = {
    sync_id: noteSyncId,
    user_id: params.userId,
    book_sync_id: params.bookSyncId,
    chapter: params.chapter.trim(),
    page_label: normalizePageLabel(params.pageLabel),
    remote_image_path: remoteImagePath,
    extracted_text: params.extractedText.trim(),
    translated_text_zh: (params.translatedTextZh ?? "").trim(),
    summary_zh: params.summaryZh.trim(),
    key_points_json: JSON.stringify(params.keyTakeaways),
    phrases_json: JSON.stringify(params.phrases),
    created_at: now,
    updated_at: now,
    deleted_at: null,
  };

  const { error: noteError } = await supabase.from("reading_notes").insert(noteRow);
  if (noteError) throw new Error(`儲存筆記失敗：${noteError.message}`);

  const vocabRows: VocabEntryRow[] = [];
  let skippedCount = 0;

  params.selectedVocab.forEach((v, idx) => {
    const cleaned = v.word.trim();
    if (!cleaned) return;
    if (params.existingWordsInBook.has(cleaned.toLowerCase())) {
      skippedCount++;
      return;
    }
    params.existingWordsInBook.add(cleaned.toLowerCase());
    vocabRows.push({
      sync_id: crypto.randomUUID(),
      user_id: params.userId,
      book_sync_id: params.bookSyncId,
      note_sync_id: noteSyncId,
      word: cleaned,
      surface_form: v.surfaceForm.trim() || cleaned,
      phonetic: v.phonetic.trim(),
      part_of_speech: v.partOfSpeech.trim(),
      meaning_zh: v.meaningZh.trim(),
      context_sentence: v.contextSentence.trim(),
      context_translation_zh: v.contextTranslationZh.trim(),
      cefr_level: v.cefrLevel.trim(),
      nuance_note: v.nuanceNote.trim(),
      is_starred: false,
      ease_factor: 2.5,
      interval_days: 0,
      repetitions: 0,
      next_review_at: now + idx,
      last_reviewed_at: null,
      mastery_state: "NEW",
      created_at: now + idx,
      updated_at: now + idx,
      deleted_at: null,
    });
  });

  if (vocabRows.length > 0) {
    const { error: vocabError } = await supabase.from("vocab_entries").insert(vocabRows);
    if (vocabError) throw new Error(`儲存單字失敗：${vocabError.message}`);
  }

  await supabase.from("books").update({ updated_at: now }).eq("sync_id", params.bookSyncId);

  return { noteSyncId, addedCount: vocabRows.length, skippedCount };
}

export async function addSingleVocabRemote(params: {
  userId: string;
  bookSyncId: string;
  noteSyncId: string | null;
  vocab: SuggestedVocab;
}): Promise<VocabEntryRow> {
  const now = Date.now();
  const row: VocabEntryRow = {
    sync_id: crypto.randomUUID(),
    user_id: params.userId,
    book_sync_id: params.bookSyncId,
    note_sync_id: params.noteSyncId,
    word: params.vocab.word.trim(),
    surface_form: params.vocab.surfaceForm.trim() || params.vocab.word.trim(),
    phonetic: params.vocab.phonetic.trim(),
    part_of_speech: params.vocab.partOfSpeech.trim(),
    meaning_zh: params.vocab.meaningZh.trim(),
    context_sentence: params.vocab.contextSentence.trim(),
    context_translation_zh: params.vocab.contextTranslationZh.trim(),
    cefr_level: params.vocab.cefrLevel.trim(),
    nuance_note: params.vocab.nuanceNote.trim(),
    is_starred: false,
    ease_factor: 2.5,
    interval_days: 0,
    repetitions: 0,
    next_review_at: now,
    last_reviewed_at: null,
    mastery_state: "NEW",
    created_at: now,
    updated_at: now,
    deleted_at: null,
  };
  const { error } = await supabase.from("vocab_entries").insert(row);
  if (error) throw new Error(`加入單字失敗：${error.message}`);
  await supabase.from("books").update({ updated_at: now }).eq("sync_id", params.bookSyncId);
  return row;
}

export async function updateVocabRemote(
  syncId: string,
  patch: Partial<Pick<VocabEntryRow, "meaning_zh" | "nuance_note" | "is_starred">>
): Promise<void> {
  const { error } = await supabase
    .from("vocab_entries")
    .update({ ...patch, updated_at: Date.now() })
    .eq("sync_id", syncId);
  if (error) throw new Error(`更新單字失敗：${error.message}`);
}

export async function softDeleteVocabRemote(syncId: string): Promise<void> {
  const now = Date.now();
  const { error } = await supabase
    .from("vocab_entries")
    .update({ deleted_at: now, updated_at: now })
    .eq("sync_id", syncId);
  if (error) throw new Error(`刪除單字失敗：${error.message}`);
}

export async function submitReviewRemote(params: {
  userId: string;
  vocab: VocabEntryRow;
  rating: ReviewRating;
}): Promise<{ updatedVocab: VocabEntryRow; schedule: SrsScheduleResult }> {
  const now = Date.now();
  const schedule = calculateNextSrs(params.vocab, params.rating, now);

  const patch = {
    ease_factor: schedule.easeFactor,
    interval_days: schedule.intervalDays,
    repetitions: schedule.repetitions,
    next_review_at: schedule.nextReviewAt,
    last_reviewed_at: now,
    mastery_state: schedule.masteryState,
    updated_at: now,
  };

  const { error: vocabError } = await supabase
    .from("vocab_entries")
    .update(patch)
    .eq("sync_id", params.vocab.sync_id)
    .eq("user_id", params.userId);
  if (vocabError) throw new Error(`更新複習進度失敗：${vocabError.message}`);

  const { error: logError } = await supabase.from("review_logs").insert({
    sync_id: crypto.randomUUID(),
    user_id: params.userId,
    vocab_sync_id: params.vocab.sync_id,
    rating: params.rating,
    reviewed_at: now,
    updated_at: now,
    deleted_at: null,
  });
  if (logError) throw new Error(`寫入複習紀錄失敗：${logError.message}`);

  return {
    updatedVocab: { ...params.vocab, ...patch },
    schedule,
  };
}
