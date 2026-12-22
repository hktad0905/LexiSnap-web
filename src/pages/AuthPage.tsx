import React, { useEffect, useState } from "react";
import { BookOpen } from "lucide-react";
import { supabase } from "../lib/supabase";

const GoogleIcon: React.FC = () => (
  <svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.14-4.06 1.14-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.28 14.28A7.22 7.22 0 0 1 4.9 12c0-.79.14-1.56.38-2.28v-3.1H1.28a12 12 0 0 0 0 10.76l4-3.1z"
    />
    <path
      fill="#EA4335"
      d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.62l4 3.1c.95-2.84 3.6-4.95 6.72-4.95z"
    />
  </svg>
);

export const AuthPage: React.FC = () => {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);

  // 讀取 Google OAuth 回呼若發生錯誤或取消時的提示訊息
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const errDesc = params.get("error_description") || params.get("error");
    if (errDesc) {
      setIsError(true);
      if (errDesc.toLowerCase().includes("access_denied")) {
        setMessage("已取消 Google 帳號登入。");
      } else if (errDesc.toLowerCase().includes("provider is not enabled")) {
        setMessage("雲端尚未啟用 Google 登入，請先至 Supabase 後台開啟 Google Provider。");
      } else {
        setMessage(`Google 登入失敗：${errDesc}`);
      }
      window.history.replaceState({}, document.title, `${window.location.pathname}${window.location.hash}`);
    }
  }, []);

  const handleGoogleSignIn = async () => {
    if (busy || googleBusy) return;
    setGoogleBusy(true);
    setMessage(null);
    setIsError(false);

    try {
      const redirectTo = `${window.location.origin}${window.location.pathname}`;
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo,
          queryParams: {
            prompt: "select_account",
          },
        },
      });
      if (error) throw error;
    } catch (err) {
      setIsError(true);
      const raw = err instanceof Error ? err.message : "無法啟動 Google 登入";
      if (raw.toLowerCase().includes("provider is not enabled")) {
        setMessage("雲端尚未啟用 Google 登入，請先至 Supabase 後台開啟 Google Provider。");
      } else {
        setMessage(raw);
      }
      setGoogleBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || googleBusy) return;
    setBusy(true);
    setMessage(null);
    setIsError(false);

    try {
      const cleanedEmail = email.trim();
      if (mode === "signin") {
        const { error } = await supabase.auth.signInWithPassword({
          email: cleanedEmail,
          password,
        });
        if (error) throw error;
      } else {
        const { data, error } = await supabase.auth.signUp({
          email: cleanedEmail,
          password,
        });
        if (error) throw error;
        if (!data.session) {
          setMessage(`已寄出驗證信至 ${cleanedEmail}，請至信箱點擊驗證連結後再回來登入。`);
        }
      }
    } catch (err) {
      setIsError(true);
      const raw = err instanceof Error ? err.message : "認證失敗";
      if (raw.includes("Invalid login credentials")) {
        setMessage("帳號或密碼不正確，請重新確認。");
      } else if (raw.includes("Email not confirmed")) {
        setMessage("此 Email 尚未驗證，請先至信箱完成驗證。");
      } else if (raw.includes("User already registered")) {
        setMessage("此 Email 已經註冊過，請切換為「登入」。");
      } else {
        setMessage(raw);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20 }}>
          <div className="brand-badge">
            <BookOpen size={22} />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: "1.35rem" }}>LexiSnap 書影字彙</h1>
            <p style={{ margin: 0, fontSize: "0.86rem", color: "var(--text-muted)" }}>
              網頁版 ↔ Android 手機即時雲端同步
            </p>
          </div>
        </div>

        <button
          type="button"
          className="btn btn-google"
          onClick={() => void handleGoogleSignIn()}
          disabled={busy || googleBusy}
        >
          {googleBusy ? (
            <>
              <span className="spinner" style={{ width: 16, height: 16, borderWidth: 2 }} />
              正在前往 Google 登入...
            </>
          ) : (
            <>
              <GoogleIcon />
              使用 Google 帳號繼續（Gmail）
            </>
          )}
        </button>

        <div className="auth-divider">
          <span>或使用 Email 與密碼</span>
        </div>

        <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
          <button
            type="button"
            className={`btn ${mode === "signin" ? "btn-primary" : "btn-outline"}`}
            style={{ flex: 1 }}
            onClick={() => {
              setMode("signin");
              setMessage(null);
            }}
          >
            登入帳號
          </button>
          <button
            type="button"
            className={`btn ${mode === "signup" ? "btn-primary" : "btn-outline"}`}
            style={{ flex: 1 }}
            onClick={() => {
              setMode("signup");
              setMessage(null);
            }}
          >
            註冊新帳號
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <label>
            <div style={{ fontSize: "0.86rem", fontWeight: 600, marginBottom: 6 }}>
              Email（可使用 Gmail）
            </div>
            <input
              type="email"
              className="input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="yourname@gmail.com"
              required
            />
          </label>
          <label>
            <div style={{ fontSize: "0.86rem", fontWeight: 600, marginBottom: 6 }}>
              密碼（至少 6 碼）
            </div>
            <input
              type="password"
              className="input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={6}
              required
            />
          </label>

          {message && (
            <div
              style={{
                padding: "10px 12px",
                borderRadius: 10,
                fontSize: "0.88rem",
                background: isError ? "var(--danger-soft)" : "var(--primary-soft)",
                color: isError ? "var(--danger)" : "var(--primary-on-soft)",
              }}
            >
              {message}
            </div>
          )}

          <button
            type="submit"
            className="btn btn-primary"
            disabled={busy || googleBusy}
            style={{ padding: "11px 16px" }}
          >
            {busy ? "處理中..." : mode === "signin" ? "登入開始閱讀" : "建立同步帳號"}
          </button>
        </form>

        <p style={{ marginTop: 18, marginBottom: 0, fontSize: "0.82rem", color: "var(--text-muted)" }}>
          提示：在 Android App 與網頁版登入同一個 Google（Gmail）帳號，即可雙向同步所有書籍、重點整理、書頁縮圖與單字庫。
        </p>
      </div>
    </div>
  );
};
