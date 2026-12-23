import React from "react";
import { BookOpen, Camera, MonitorSmartphone, RefreshCw, Sparkles } from "lucide-react";
import editorialDeskImg from "../assets/editorial_reading_desk.jpg";

interface ShowcaseFeature {
  id: string;
  title: string;
  description: string;
  accent: "primary" | "secondary";
  icon: React.ReactNode;
}

const SHOWCASE_FEATURES: ShowcaseFeature[] = [
  {
    id: "capture-pdf",
    title: "書頁拍照與 PDF 匯入",
    description: "手機拍下實體書頁，或於電腦上傳 PDF 原文檔案。",
    accent: "primary",
    icon: <Camera size={17} aria-hidden="true" />,
  },
  {
    id: "ai-notes",
    title: "AI 重點整理",
    description: "自動提煉段落摘要與關鍵脈絡，保留原書語境。",
    accent: "secondary",
    icon: <Sparkles size={17} aria-hidden="true" />,
  },
  {
    id: "vocab-sync",
    title: "語境單字與測驗同步",
    description: "搭配原句例字複習測驗，手機與網頁即時接續。",
    accent: "primary",
    icon: <RefreshCw size={17} aria-hidden="true" />,
  },
];

export const AuthShowcase: React.FC = () => {
  return (
    <aside className="auth-showcase" aria-label="LexiSnap 產品特色介紹">
      <header className="auth-showcase-header">
        <div className="auth-brand-group">
          <div className="brand-badge auth-brand-badge">
            <BookOpen size={21} aria-hidden="true" />
          </div>
          <div className="auth-brand-text">
            <span className="auth-brand-name">LexiSnap 書影字彙</span>
            <span className="auth-brand-tagline">跨平台英文閱讀與語境字庫</span>
          </div>
        </div>
        <span className="auth-platform-pill">
          <MonitorSmartphone size={14} aria-hidden="true" />
          Android + Web
        </span>
      </header>

      <div className="auth-showcase-body">
        <figure className="auth-hero-frame">
          <div className="auth-hero-media">
            <img
              src={editorialDeskImg}
              alt="溫暖書房木桌上的精裝英文書與陶瓷杯"
              className="auth-hero-img"
            />
          </div>
          <figcaption className="auth-hero-caption">
            <span className="auth-hero-quote">
              “Every page holds a world of words waiting to be kept.”
            </span>
            <span className="auth-hero-room">Study Room</span>
          </figcaption>
        </figure>

        <div className="auth-journey">
          <h2 className="auth-showcase-title">
            把讀過的每一頁英文書，沉澱成帶得走的專屬字庫
          </h2>

          <div className="auth-feature-grid">
            {SHOWCASE_FEATURES.map((item) => (
              <div key={item.id} className="auth-feature-card">
                <div
                  className={`auth-feature-head ${
                    item.accent === "secondary" ? "is-secondary" : "is-primary"
                  }`}
                >
                  <span className="auth-feature-icon">{item.icon}</span>
                  <span className="auth-feature-title">{item.title}</span>
                </div>
                <p className="auth-feature-desc">{item.description}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      <footer className="auth-showcase-footer">
        <span>靜心閱讀 · 語境記憶 · 雙向同步</span>
        <span className="auth-mono-tag">LexiSnap Editorial</span>
      </footer>
    </aside>
  );
};
