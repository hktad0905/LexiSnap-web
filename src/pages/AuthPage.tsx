import React, { useEffect, useState } from "react";
import { BookOpen, Cloud, Eye, EyeOff } from "lucide-react";
import { AuthShowcase } from "../components/AuthShowcase";
import { supabase } from "../lib/supabase";

const GoogleIcon: React.FC = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
    />
    <path
      fill="#34A853"
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
    />
    <path
      fill="#FBBC05"
      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
    />
    <path
      fill="#EA4335"
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
    />
  </svg>
);

export const AuthPage: React.FC = () => {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);

  // 讀取 OAuth 或 Email 驗證回呼若發生錯誤或取消時的提示訊息（兼容 query 與 hash fragment）
  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search);
    const rawHash = window.location.hash.startsWith("#")
      ? window.location.hash.slice(1)
      : window.location.hash;
    const isAuthErrorHash =
      !rawHash.startsWith("/") &&
      (rawHash.includes("error=") || rawHash.includes("error_description=") || rawHash.includes("error_code="));
    const hashParams = isAuthErrorHash ? new URLSearchParams(rawHash) : null;

    const errCode = (searchParams.get("error_code") || hashParams?.get("error_code") || "").toLowerCase();
    const errDesc =
      searchParams.get("error_description") ||
      searchParams.get("error") ||
      hashParams?.get("error_description") ||
      hashParams?.get("error");

    if (errDesc || errCode) {
      setIsError(true);
      const lower = (errDesc || "").toLowerCase();
      if (errCode === "otp_expired" || lower.includes("expired") || lower.includes("invalid or has expired")) {
        setMessage("驗證連結已過期或已被使用，請直接嘗試登入，或重新註冊取得新的驗證信。");
      } else if (lower.includes("access_denied")) {
        setMessage("已取消帳號授權或驗證已失效，請重新嘗試。");
      } else if (lower.includes("provider is not enabled")) {
        setMessage("雲端尚未啟用 Google 登入，請先至 Supabase 後台開啟 Google Provider。");
      } else {
        setMessage(`帳號驗證失敗：${errDesc || errCode}`);
      }
      const nextHash = isAuthErrorHash ? "" : window.location.hash;
      window.history.replaceState({}, document.title, `${window.location.pathname}${nextHash}`);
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
        const emailRedirectTo = `${window.location.origin}${window.location.pathname}`;
        const { data, error } = await supabase.auth.signUp({
          email: cleanedEmail,
          password,
          options: {
            emailRedirectTo,
          },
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
        setMessage("此 Email 已經註冊過，請切換為「登入帳號」。");
      } else {
        setMessage(raw);
      }
    } finally {
      setBusy(false);
    }
  };

  const switchMode = (next: "signin" | "signup") => {
    setMode(next);
    setMessage(null);
    setIsError(false);
  };

  return (
    <div className="auth-split-shell">
      <AuthShowcase />

      <main className="auth-panel">
        <div className="auth-panel-inner">
          <div className="auth-mobile-brand">
            <div className="brand-badge auth-brand-badge">
              <BookOpen size={20} aria-hidden="true" />
            </div>
            <div className="auth-brand-text">
              <span className="auth-brand-name">LexiSnap 書影字彙</span>
              <span className="auth-brand-tagline">跨平台英文閱讀與語境字庫</span>
            </div>
          </div>

          <div className="auth-panel-head">
            <h1 className="auth-panel-title">歡迎回到 LexiSnap 書影字彙</h1>
            <p className="auth-panel-subtitle">
              拍下英文書頁，AI 整理重點與專屬字庫，手機與電腦即時同步
            </p>
          </div>

          <div className="auth-form-block">
            <div className="auth-segmented" role="tablist" aria-label="帳號模式切換">
              <button
                type="button"
                role="tab"
                id="tab-auth-signin"
                aria-selected={mode === "signin"}
                aria-controls="panel-auth-form"
                className={`auth-segmented-tab ${mode === "signin" ? "active" : ""}`}
                onClick={() => switchMode("signin")}
              >
                登入帳號
              </button>
              <button
                type="button"
                role="tab"
                id="tab-auth-signup"
                aria-selected={mode === "signup"}
                aria-controls="panel-auth-form"
                className={`auth-segmented-tab ${mode === "signup" ? "active" : ""}`}
                onClick={() => switchMode("signup")}
              >
                註冊新帳號
              </button>
            </div>

            <form
              id="panel-auth-form"
              role="tabpanel"
              aria-labelledby={mode === "signin" ? "tab-auth-signin" : "tab-auth-signup"}
              className="auth-form"
              onSubmit={handleSubmit}
            >
              <label className="auth-field">
                <span className="auth-field-label">Email（可使用 Gmail）</span>
                <input
                  type="email"
                  className="auth-input"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="yourname@gmail.com"
                  inputMode="email"
                  autoComplete="email"
                  required
                />
              </label>

              <label className="auth-field">
                <span className="auth-field-label">密碼（至少 6 碼）</span>
                <div className="auth-password-wrap">
                  <input
                    type={showPassword ? "text" : "password"}
                    className="auth-input auth-input-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="請輸入密碼"
                    autoComplete={mode === "signin" ? "current-password" : "new-password"}
                    minLength={6}
                    required
                  />
                  <button
                    type="button"
                    className="auth-eye-btn"
                    aria-label={showPassword ? "隱藏密碼" : "顯示密碼"}
                    onClick={() => setShowPassword((prev) => !prev)}
                  >
                    {showPassword ? (
                      <EyeOff size={18} aria-hidden="true" />
                    ) : (
                      <Eye size={18} aria-hidden="true" />
                    )}
                  </button>
                </div>
              </label>

              {message && (
                <div
                  role="alert"
                  className={`auth-feedback ${isError ? "is-error" : "is-info"}`}
                >
                  {message}
                </div>
              )}

              <button
                type="submit"
                className="btn btn-primary auth-submit-btn"
                disabled={busy || googleBusy}
              >
                {busy ? (
                  <>
                    <span className="spinner auth-btn-spinner" />
                    處理中...
                  </>
                ) : mode === "signin" ? (
                  "登入開始閱讀"
                ) : (
                  "註冊並開始閱讀"
                )}
              </button>
            </form>
          </div>

          <div className="auth-divider">
            <span>或使用 Google 帳號快速登入</span>
          </div>

          <button
            type="button"
            className="btn btn-google auth-google-btn"
            onClick={() => void handleGoogleSignIn()}
            disabled={busy || googleBusy}
          >
            {googleBusy ? (
              <>
                <span className="spinner auth-btn-spinner-dark" />
                正在前往 Google 登入...
              </>
            ) : (
              <>
                <GoogleIcon />
                使用 Google 帳號繼續（Gmail）
              </>
            )}
          </button>

          <aside className="auth-sync-note">
            <Cloud size={18} className="auth-sync-icon" aria-hidden="true" />
            <p className="auth-sync-text">
              手機與網頁登入同一個 Google（Gmail）帳號，即可即時雙向同步書籍、筆記、原頁縮圖與單字測驗進度。
            </p>
          </aside>
        </div>
      </main>
    </div>
  );
};
