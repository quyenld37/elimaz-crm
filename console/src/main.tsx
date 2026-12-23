// Điểm vào của màn hình. Phông chữ tự chứa trong bản dựng (CSP default-src 'self' chặn Google Fonts, docs/RUNBOOK.md):
// Be Vietnam Pro 400–700 cho cả chữ, số, mã.
import "@fontsource/be-vietnam-pro/400.css";
import "@fontsource/be-vietnam-pro/500.css";
import "@fontsource/be-vietnam-pro/600.css";
import "@fontsource/be-vietnam-pro/700.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { installApiClient } from "./app/apiClient";
import { App } from "./shell/App";
import "./app.css";

installApiClient();
const root = document.getElementById("root");
if (root === null) throw new Error("index.html thiếu #root");
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
