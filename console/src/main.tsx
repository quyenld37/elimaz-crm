// Điểm vào của màn hình. Phông chữ tự chứa trong bản dựng (CSP default-src 'self' chặn Google Fonts, docs/RUNBOOK.md):
// IBM Plex Sans 400/500/600 cho cả chữ, số, mã (chủ shop chốt 18/12, docs/yeu-cau/2026-12-18-lam-lai-giao-dien.md).
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { installApiClient } from "./app/apiClient";
import { App } from "./shell/App";
import "./app.css";
import "./styles.css";

installApiClient();
const root = document.getElementById("root");
if (root === null) throw new Error("index.html thiếu #root");
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
