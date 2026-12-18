// Điểm vào của trang mẫu kiểu dáng (Task 715): mau-1812.html?huong=a|b|c&man=don|khach|sp&tt=thuong|rong|loi|tai.
// Chỉ chạy trên Vite dev (vite build chỉ dựng index.html), không nằm trong bản dựng của app.
import "@fontsource-variable/inter/index.css";
import "@fontsource-variable/geist-mono/index.css";
import "@fontsource/be-vietnam-pro/400.css";
import "@fontsource/be-vietnam-pro/500.css";
import "@fontsource/be-vietnam-pro/600.css";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "./mau.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { MauApp, readMau, readParams } from "./MauApp";

const params = readParams(window.location.search);
document.documentElement.dataset.huong = params.huong;
const mau = readMau(window.location.search);
document.documentElement.dataset.mau = mau;
const root = document.getElementById("root");
if (root === null) throw new Error("mau-1812.html thiếu #root");
createRoot(root).render(
  <StrictMode>
    <MauApp {...params} />
  </StrictMode>,
);
