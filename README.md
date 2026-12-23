# LexiSnap-web（書影字彙 — 網頁版）

搭配 **LexiSnap Android App** 使用的電腦版閱讀與單字同步網頁，透過 Supabase 與手機端即時雙向同步書籍、重點筆記、書頁照片縮圖與單字庫，並部署於 GitHub Pages：

- 線上網址：https://hktad0905.github.io/LexiSnap-web/

## 主要功能

- **溫暖書紙風雙欄登入介面**：採用 Google Stitch 設計的 Warm Editorial Study 雙欄排版，支援 Email／密碼與 **Google（Gmail）一鍵登入**（完整支援淺色與深色模式）
- **電腦雙欄閱讀工作區**：左側書頁縮圖放大檢視與重點摘要，右側可點擊英文原文即時查義並收錄
- **全域單字庫**：搜尋、依書籍與熟練度篩選、中文難度標籤（入門～精通）、星號收藏、編輯筆記、瀏覽器原生 TTS 朗讀
- **出題測驗式複習**：支援綜合出題、看英選中、看中選英、拼字填空、鍵盤 `1–4` / `Enter` 快捷鍵與自由練習，作答進度即時同步回 Android 手機
- **網頁端上傳圖片／PDF 與 `Ctrl+V` 貼上截圖 AI 辨識**：支援多頁 PDF 電子書／論文在瀏覽器本機解析並自由切換頁碼預覽，經由 Supabase Edge Function `ai-proxy` 安全呼叫 Gemini，不暴露明文 API Key

## 本機開發

```bash
npm install
npm test
npm run build
npm run dev
```

可參考 `.env.example` 建立 `.env.local`（已被 `.gitignore` 忽略）。
