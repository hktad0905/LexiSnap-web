import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Cloud,
  Eye,
  EyeOff,
  Lock,
  LogIn,
  Mail,
  ShieldCheck,
  UserPlus,
} from "lucide-react";
import { AuthShowcase } from "../components/AuthShowcase";
import { supabase } from "../lib/supabase";

interface AuthPageProps {
  onAuthSuccess?: (message: string) => void;
}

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

export const AuthPage: React.FC<AuthPageProps> = ({ onAuthSuccess }) => {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);

  const isSignUp = mode === "signup";
  const passwordMinOk = password.length >= 6;
  const confirmEntered = confirmPassword.length > 0;
  const passwordMatches = confirmEntered && confirmPassword === password;
  const passwordMismatch = confirmEntered && confirmPassword !== password;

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
        setMessage("驗證連結已過期或已被使用，請直接嘗試登入，或重新註冊取得新帳號。");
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

    const cleanedEmail = email.trim();
    if (!cleanedEmail || !cleanedEmail.includes("@")) {
      setIsError(true);
      setMessage("請輸入有效的 Email 帳號。");
      return;
    }
    if (password.length < 6) {
      setIsError(true);
      setMessage("密碼長度至少需要 6 碼。");
      return;
    }
    if (isSignUp && password !== confirmPassword) {
      setIsError(true);
      setMessage("兩次輸入的密碼不一致，請重新確認。");
      return;
    }

    setBusy(true);
    setMessage(null);
    setIsError(false);

    try {
      if (mode === "signin") {
        const { error } = await supabase.auth.signInWithPassword({
          email: cleanedEmail,
          password,
        });
        if (error) throw error;
        onAuthSuccess?.("歡迎回來！已完成登入。");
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

        // Supabase 若後台仍開啟 Confirm email 且重複註冊同一 Email，會回傳空 identities 陣列
        if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
          setMode("signin");
          setConfirmPassword("");
          setIsError(false);
          setMessage("此 Email 已經註冊過，已為你切換至登入畫面，請直接輸入密碼登入。");
          return;
        }

        if (data.session) {
          // 方案二（後台關閉 Confirm email）：註冊成功即刻生效並自動進入主畫面
          onAuthSuccess?.("註冊成功！已為你自動登入 LexiSnap。");
        } else {
          // 若後台尚未關閉 Confirm email，自動切回登入頁並保留已填 Email，避免停留在註冊分頁
          setMode("signin");
          setConfirmPassword("");
          setIsError(false);
          setMessage(
            `帳號已建立，已為你切換至登入畫面！若尚未於 Supabase 後台關閉「Confirm email」，請先至 ${cleanedEmail} 信箱完成驗證後再登入。`
          );
        }
      }
    } catch (err) {
      const raw = err instanceof Error ? err.message : "認證失敗";
      if (raw.includes("User already registered")) {
        setMode("signin");
        setConfirmPassword("");
        setIsError(false);
        setMessage("此 Email 已經註冊過，已為你切換至登入畫面，請直接輸入密碼登入。");
      } else if (raw.includes("Invalid login credentials")) {
        setIsError(true);
        setMessage("帳號或密碼不正確，請重新確認。");
      } else if (raw.includes("Email not confirmed")) {
        setIsError(true);
        setMessage("此 Email 尚未完成驗證，請至信箱驗證，或於 Supabase 後台關閉「Confirm email」即可直接登入。");
      } else {
        setIsError(true);
        setMessage(raw);
      }
    } finally {
      setBusy(false);
    }
  };

  const switchMode = (next: "signin" | "signup") => {
    setMode(next);
    setConfirmPassword("");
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
              <span className="auth-brand-tagline">英文閱讀・微積分・通訊導論學習本</span>
            </div>
          </div>

          <div className="auth-panel-head">
            <div className="auth-subject-pills" aria-label="支援科目">
              <span className="auth-subject-pill">英文書籍</span>
              <span className="auth-subject-pill">微積分講義</span>
              <span className="auth-subject-pill">通訊導論</span>
            </div>
            <h1 className="auth-panel-title">
              {isSignUp ? "建立你的學習帳號" : "歡迎回到 LexiSnap"}
            </h1>
            <p className="auth-panel-subtitle">
              {isSignUp
                ? "填寫 Email 與密碼立即建立帳號，免收驗證信馬上開始學習與同步"
                : "登入即可接續手機與電腦的英文書架、微積分與通訊講義進度"}
            </p>
          </div>

          <section className="auth-card" aria-label="帳號登入與註冊表單">
            <div className="auth-segmented" role="tablist" aria-label="帳號模式切換">
              <button
                type="button"
                role="tab"
                id="tab-auth-signin"
                aria-selected={!isSignUp}
                aria-controls="panel-auth-form"
                className={`auth-segmented-tab ${!isSignUp ? "active" : ""}`}
                onClick={() => switchMode("signin")}
              >
                <LogIn size={15} aria-hidden="true" />
                登入帳號
              </button>
              <button
                type="button"
                role="tab"
                id="tab-auth-signup"
                aria-selected={isSignUp}
                aria-controls="panel-auth-form"
                className={`auth-segmented-tab ${isSignUp ? "active" : ""}`}
                onClick={() => switchMode("signup")}
              >
                <UserPlus size={15} aria-hidden="true" />
                註冊新帳號
              </button>
            </div>

            <form
              id="panel-auth-form"
              role="tabpanel"
              aria-labelledby={isSignUp ? "tab-auth-signup" : "tab-auth-signin"}
              className="auth-form"
              onSubmit={handleSubmit}
            >
              <label className="auth-field">
                <span className="auth-field-label">Email 帳號</span>
                <div className="auth-input-wrap">
                  <Mail size={17} className="auth-input-icon" aria-hidden="true" />
                  <input
                    type="email"
                    className="auth-input auth-input-with-icon"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="yourname@gmail.com"
                    inputMode="email"
                    autoComplete="email"
                    required
                  />
                </div>
              </label>

              <label className="auth-field">
                <span className="auth-field-label">
                  {isSignUp ? "設定密碼（至少 6 碼）" : "密碼"}
                </span>
                <div className="auth-input-wrap">
                  <Lock size={17} className="auth-input-icon" aria-hidden="true" />
                  <input
                    type={showPassword ? "text" : "password"}
                    className="auth-input auth-input-with-icon auth-input-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={isSignUp ? "請輸入至少 6 碼密碼" : "請輸入密碼"}
                    autoComplete={isSignUp ? "new-password" : "current-password"}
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

              {isSignUp && (
                <>
                  <label className="auth-field">
                    <span className="auth-field-label">確認密碼</span>
                    <div className="auth-input-wrap">
                      <ShieldCheck size={17} className="auth-input-icon" aria-hidden="true" />
                      <input
                        type={showConfirmPassword ? "text" : "password"}
                        className={`auth-input auth-input-with-icon auth-input-password ${
                          passwordMismatch ? "is-invalid" : ""
                        }`}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="請再次輸入相同密碼"
                        autoComplete="new-password"
                        minLength={6}
                        required
                      />
                      <button
                        type="button"
                        className="auth-eye-btn"
                        aria-label={showConfirmPassword ? "隱藏確認密碼" : "顯示確認密碼"}
                        onClick={() => setShowConfirmPassword((prev) => !prev)}
                      >
                        {showConfirmPassword ? (
                          <EyeOff size={18} aria-hidden="true" />
                        ) : (
                          <Eye size={18} aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </label>

                  <div className="auth-password-checks" aria-live="polite">
                    <span className={`auth-check-pill ${passwordMinOk ? "is-ok" : ""}`}>
                      <Check size={13} aria-hidden="true" />
                      至少 6 碼
                    </span>
                    <span
                      className={`auth-check-pill ${
                        passwordMatches ? "is-ok" : passwordMismatch ? "is-warn" : ""
                      }`}
                    >
                      <Check size={13} aria-hidden="true" />
                      {passwordMismatch ? "兩次密碼不一致" : "兩次密碼一致"}
                    </span>
                  </div>
                </>
              )}

              {message && (
                <div
                  role="alert"
                  className={`auth-feedback ${isError ? "is-error" : "is-info"}`}
                >
                  {isError ? (
                    <AlertCircle size={17} className="auth-feedback-icon" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 size={17} className="auth-feedback-icon" aria-hidden="true" />
                  )}
                  <span>{message}</span>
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
                ) : isSignUp ? (
                  <>
                    立即註冊並登入
                    <ArrowRight size={17} aria-hidden="true" />
                  </>
                ) : (
                  <>
                    登入開始學習
                    <ArrowRight size={17} aria-hidden="true" />
                  </>
                )}
              </button>
            </form>

            <div className="auth-switch-hint">
              <span>{isSignUp ? "已經有帳號了？" : "第一次使用 LexiSnap？"}</span>
              <button
                type="button"
                className="auth-switch-link"
                onClick={() => switchMode(isSignUp ? "signin" : "signup")}
                disabled={busy || googleBusy}
              >
                {isSignUp ? "切換至登入帳號" : "免費建立新帳號"}
              </button>
            </div>
          </section>

          <div className="auth-divider">
            <span>或使用 Google 快速繼續</span>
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
              手機與網頁登入同一組帳號，即可即時雙向同步英文書架、微積分與通訊導論講義、原頁縮圖及複習測驗進度。
            </p>
          </aside>
        </div>
      </main>
    </div>
  );
};
