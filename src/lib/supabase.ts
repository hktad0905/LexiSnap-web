import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || "https://rpxxnhndpeaoersnlcti.supabase.co";
const SUPABASE_PUBLISHABLE_KEY =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  "sb_publishable__xVFV3Q5KR1QOLFG8T7H-w_R4xEQwto";

export const PAGE_IMAGES_BUCKET = "page-images";

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    flowType: "pkce",
  },
});

const signedUrlCache = new Map<string, { url: string; expiresAt: number }>();

export function clearSignedUrlCache(): void {
  signedUrlCache.clear();
}

export async function getPageImageSignedUrl(remotePath: string): Promise<string | null> {
  const cleaned = remotePath.trim().replace(/^\/+/, "");
  if (!cleaned) return null;

  const cached = signedUrlCache.get(cleaned);
  if (cached && cached.expiresAt > Date.now() + 60_000) {
    return cached.url;
  }

  const { data, error } = await supabase.storage
    .from(PAGE_IMAGES_BUCKET)
    .createSignedUrl(cleaned, 3600);

  if (error || !data?.signedUrl) {
    return null;
  }

  signedUrlCache.set(cleaned, {
    url: data.signedUrl,
    expiresAt: Date.now() + 3500 * 1000,
  });
  return data.signedUrl;
}

export async function uploadPageThumbnail(
  userId: string,
  noteSyncId: string,
  jpegBlob: Blob
): Promise<string> {
  const remotePath = `${userId}/${noteSyncId}.jpg`;
  const { error } = await supabase.storage
    .from(PAGE_IMAGES_BUCKET)
    .upload(remotePath, jpegBlob, {
      contentType: "image/jpeg",
      upsert: true,
    });

  if (error) {
    throw new Error(`上傳書頁縮圖失敗：${error.message}`);
  }
  return remotePath;
}
