// Điểm vào của trang khung dùng chung (Task 716): khung-1812.html. Chỉ chạy trên Vite dev (vite build chỉ dựng
// index.html), không nằm trong bản dựng của app. Nạp theme mới src/shared/khung/theme.css, không nạp theme cũ.
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "../shared/khung/theme.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { KhungApp } from "./KhungApp";

const root = document.getElementById("root");
if (root === null) throw new Error("khung-1812.html thiếu #root");
createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <KhungApp />
    </BrowserRouter>
  </StrictMode>,
);
