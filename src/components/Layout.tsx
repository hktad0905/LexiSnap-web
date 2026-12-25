import React, { useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import {
  BookOpen,
  GraduationCap,
  Library,
  LogOut,
  Moon,
  RefreshCw,
  ScanLine,
  Sun,
  Volume2,
} from "lucide-react";
import { getTtsConfig, setTtsConfig, speakEnglish, type TtsAccent } from "../lib/tts";

interface LayoutProps {
  userEmail: string;
  dueCount: number;
  mathDueCount: number;
  commDueCount: number;
  isRefreshing: boolean;
  onRefresh: () => void;
  onSignOut: () => void;
  children: React.ReactNode;
}

export const Layout: React.FC<LayoutProps> = ({
  userEmail,
  dueCount,
  mathDueCount,
  commDueCount,
  isRefreshing,
  onRefresh,
  onSignOut,
  children,
}) => {
  const location = useLocation();
  const [dark, setDark] = useState<boolean>(
    () => localStorage.getItem("lexisnap_theme") === "dark"
  );
  const [accent, setAccent] = useState<TtsAccent>(() => getTtsConfig().accent);
  const [rate, setRate] = useState<number>(() => getTtsConfig().rate);

  const totalDueCount = dueCount + mathDueCount + commDueCount;

  const isLibraryActive =
    location.pathname === "/" ||
    location.pathname.startsWith("/books/") ||
    location.pathname.startsWith("/math/courses/") ||
    location.pathname.startsWith("/comm/courses/");

  const isScanActive =
    location.pathname === "/scan" || location.pathname.startsWith("/scan/");

  const isStudyActive =
    location.pathname === "/study" ||
    location.pathname.startsWith("/study/") ||
    location.pathname.startsWith("/math/problems/") ||
    location.pathname.startsWith("/comm/problems/");

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
    localStorage.setItem("lexisnap_theme", dark ? "dark" : "light");
  }, [dark]);

  const handleAccentChange = (next: TtsAccent) => {
    setAccent(next);
    setTtsConfig(next, rate);
  };

  const handleRateChange = (next: number) => {
    setRate(next);
    setTtsConfig(accent, next);
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-header">
          <div className="brand-badge">
            <BookOpen size={21} />
          </div>
          <div>
            <h1 className="brand-title">LexiSnap 書影字彙</h1>
            <p className="brand-sub">多學科網頁版 ↔ 手機同步</p>
          </div>
        </div>

        <nav className="nav-list" aria-label="主導覽">
          <NavLink
            to="/"
            className={() => `nav-link ${isLibraryActive ? "active" : ""}`}
          >
            <Library size={18} />
            <span style={{ flex: 1 }}>我的書庫</span>
          </NavLink>
          <NavLink
            to="/scan"
            className={() => `nav-link ${isScanActive ? "active" : ""}`}
          >
            <ScanLine size={18} />
            <span style={{ flex: 1 }}>掃描與翻譯</span>
          </NavLink>
          <NavLink
            to="/study"
            className={() => `nav-link ${isStudyActive ? "active" : ""}`}
          >
            <GraduationCap size={18} />
            <span style={{ flex: 1 }}>複習與字庫</span>
            {totalDueCount > 0 && <span className="badge badge-cefr">{totalDueCount}</span>}
          </NavLink>
        </nav>

        <div className="sidebar-footer">
          <div className="tts-mini-box">
            <div className="tts-mini-row">
              <span style={{ fontWeight: 600, display: "flex", alignItems: "center", gap: 4 }}>
                <Volume2 size={15} /> 語音口音
              </span>
              <div style={{ display: "flex", gap: 4 }}>
                <button
                  type="button"
                  className={`chip ${accent === "en-US" ? "active" : ""}`}
                  style={{ padding: "3px 8px", fontSize: "0.75rem" }}
                  onClick={() => handleAccentChange("en-US")}
                >
                  美式
                </button>
                <button
                  type="button"
                  className={`chip ${accent === "en-GB" ? "active" : ""}`}
                  style={{ padding: "3px 8px", fontSize: "0.75rem" }}
                  onClick={() => handleAccentChange("en-GB")}
                >
                  英式
                </button>
              </div>
            </div>
            <div className="tts-mini-row">
              <span>語速 {rate.toFixed(1)}x</span>
              <input
                type="range"
                min={0.7}
                max={1.3}
                step={0.1}
                value={rate}
                onChange={(e) => handleRateChange(Number(e.target.value))}
                style={{ width: 96 }}
              />
              <button
                type="button"
                className="icon-btn"
                title="試聽發音"
                onClick={() =>
                  speakEnglish("Habits are the compound interest of self-improvement.")
                }
              >
                <Volume2 size={15} />
              </button>
            </div>
          </div>

          <div style={{ display: "flex", gap: 6 }}>
            <button
              type="button"
              className="btn btn-outline"
              style={{ flex: 1 }}
              onClick={onRefresh}
              disabled={isRefreshing}
            >
              <RefreshCw size={15} />
              {isRefreshing ? "同步中" : "同步資料"}
            </button>
            <button
              type="button"
              className="icon-btn"
              title={dark ? "切換亮色閱讀紙張模式" : "切換夜間護眼模式"}
              onClick={() => setDark((v) => !v)}
            >
              {dark ? <Sun size={18} /> : <Moon size={18} />}
            </button>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              fontSize: "0.8rem",
              color: "var(--text-muted)",
              padding: "2px 4px",
            }}
          >
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {userEmail}
            </span>
            <button type="button" className="icon-btn" title="登出帳號" onClick={onSignOut}>
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>

      <header className="mobile-topbar">
        <div className="mobile-topbar-row">
          <strong style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "0.98rem" }}>
            <BookOpen size={18} color="var(--primary)" /> LexiSnap
          </strong>
          <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
            <button
              type="button"
              className="icon-btn"
              onClick={onRefresh}
              disabled={isRefreshing}
              title="重新同步"
            >
              <RefreshCw size={16} />
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setDark((v) => !v)}
              title={dark ? "切換亮色模式" : "切換夜間模式"}
            >
              {dark ? <Sun size={16} /> : <Moon size={16} />}
            </button>
            <button type="button" className="icon-btn" onClick={onSignOut} title="登出">
              <LogOut size={16} />
            </button>
          </div>
        </div>

        <nav className="mobile-topbar-nav" aria-label="行動主導覽">
          <NavLink
            to="/"
            className={() => `mobile-nav-pill ${isLibraryActive ? "active" : ""}`}
          >
            <Library size={15} />
            <span>書庫</span>
          </NavLink>
          <NavLink
            to="/scan"
            className={() => `mobile-nav-pill ${isScanActive ? "active" : ""}`}
          >
            <ScanLine size={15} />
            <span>掃描翻譯</span>
          </NavLink>
          <NavLink
            to="/study"
            className={() => `mobile-nav-pill ${isStudyActive ? "active" : ""}`}
          >
            <GraduationCap size={15} />
            <span>複習{totalDueCount > 0 ? `(${totalDueCount})` : ""}</span>
          </NavLink>
        </nav>
      </header>

      <main className="main-content">{children}</main>
    </div>
  );
};
