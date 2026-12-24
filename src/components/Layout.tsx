import React, { useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import {
  Activity,
  BookOpen,
  BookOpenCheck,
  BookMarked,
  GraduationCap,
  LogOut,
  Moon,
  Radio,
  RefreshCw,
  Sigma,
  Sun,
  Upload,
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

  const isMathReviewActive = location.pathname.startsWith("/math/review");
  const isMathLecturesActive =
    location.pathname === "/math" ||
    (location.pathname.startsWith("/math/") && !isMathReviewActive);

  const isCommReviewActive = location.pathname.startsWith("/comm/review");
  const isCommLecturesActive =
    location.pathname === "/comm" ||
    (location.pathname.startsWith("/comm/") && !isCommReviewActive);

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

        <nav className="nav-list">
          <div className="nav-section-label">英文閱讀</div>
          <NavLink to="/" end className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
            <BookOpen size={18} />
            我的書架
          </NavLink>
          <NavLink
            to="/vocab"
            className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
          >
            <BookMarked size={18} />
            全域單字庫
          </NavLink>
          <NavLink
            to="/review"
            className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
          >
            <GraduationCap size={18} />
            <span style={{ flex: 1 }}>單字測驗</span>
            {dueCount > 0 && <span className="badge badge-cefr">{dueCount}</span>}
          </NavLink>
          <NavLink
            to="/upload"
            className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
          >
            <Upload size={18} />
            書頁辨識
          </NavLink>

          <div className="nav-divider" />
          <div className="nav-section-label">數學專區</div>
          <NavLink
            to="/math"
            className={() => `nav-link ${isMathLecturesActive ? "active" : ""}`}
          >
            <Sigma size={18} />
            數學講義
          </NavLink>
          <NavLink
            to="/math/review"
            className={() => `nav-link ${isMathReviewActive ? "active" : ""}`}
          >
            <BookOpenCheck size={18} />
            <span style={{ flex: 1 }}>數學複習</span>
            {mathDueCount > 0 && <span className="badge badge-cefr">{mathDueCount}</span>}
          </NavLink>

          <div className="nav-divider" />
          <div className="nav-section-label">通訊導論</div>
          <NavLink
            to="/comm"
            className={() => `nav-link ${isCommLecturesActive ? "active" : ""}`}
          >
            <Radio size={18} />
            通訊講義
          </NavLink>
          <NavLink
            to="/comm/review"
            className={() => `nav-link ${isCommReviewActive ? "active" : ""}`}
          >
            <Activity size={18} />
            <span style={{ flex: 1 }}>通訊複習</span>
            {commDueCount > 0 && <span className="badge badge-cefr">{commDueCount}</span>}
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
        <strong style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <BookOpen size={18} color="var(--primary)" /> LexiSnap
        </strong>
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <NavLink to="/" end className={({ isActive }) => `chip ${isActive ? "active" : ""}`}>
            書架
          </NavLink>
          <NavLink to="/vocab" className={({ isActive }) => `chip ${isActive ? "active" : ""}`}>
            字庫
          </NavLink>
          <NavLink to="/review" className={({ isActive }) => `chip ${isActive ? "active" : ""}`}>
            測驗{dueCount > 0 ? `(${dueCount})` : ""}
          </NavLink>
          <NavLink to="/upload" className={({ isActive }) => `chip ${isActive ? "active" : ""}`}>
            辨識
          </NavLink>
          <NavLink
            to="/math"
            className={() => `chip ${isMathLecturesActive ? "active" : ""}`}
          >
            數學
          </NavLink>
          <NavLink
            to="/math/review"
            className={() => `chip ${isMathReviewActive ? "active" : ""}`}
          >
            數學複習{mathDueCount > 0 ? `(${mathDueCount})` : ""}
          </NavLink>
          <NavLink
            to="/comm"
            className={() => `chip ${isCommLecturesActive ? "active" : ""}`}
          >
            通訊
          </NavLink>
          <NavLink
            to="/comm/review"
            className={() => `chip ${isCommReviewActive ? "active" : ""}`}
          >
            通訊複習{commDueCount > 0 ? `(${commDueCount})` : ""}
          </NavLink>
          <button type="button" className="icon-btn" onClick={onRefresh} title="重新同步">
            <RefreshCw size={16} />
          </button>
          <button type="button" className="icon-btn" onClick={() => setDark((v) => !v)}>
            {dark ? <Sun size={16} /> : <Moon size={16} />}
          </button>
          <button type="button" className="icon-btn" onClick={onSignOut} title="登出">
            <LogOut size={16} />
          </button>
        </div>
      </header>

      <main className="main-content">{children}</main>
    </div>
  );
};
