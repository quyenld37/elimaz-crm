// TẠM (nhánh ci/thu-gia-von-2612, không gộp): bấm thử mọi luồng Kho hàng trên trình duyệt.
import { chromium, webkit, devices } from "playwright";
import { mkdirSync, readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
const BASE = process.env.BASE ?? "http://localhost:4192";
const GIA = process.env.GIA === "1";
const OUT = process.env.OUT ?? "anh"; mkdirSync(OUT, { recursive: true });
const token = async (local) => GIA ? {} : { "Cf-Access-Jwt-Assertion": (await (await fetch(`http://127.0.0.1:4195/token?email=${local}@thu.elimaz.invalid`)).text()).trim() };
let hong = 0, n = 0;
const nhan = (v) => console.log(v);
const dung = (ok, what) => { if (!ok) throw new Error(what); };
async function mo(engine, local, opt) {
  const browser = await engine.launch(); const ctx = await browser.newContext({ baseURL: BASE, locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh", extraHTTPHeaders: await token(local), ...opt });
  const page = await ctx.newPage(); page.setDefaultTimeout(12000);
  const loi = [];
  page.on("pageerror", (e) => loi.push(`JS: ${e.message.slice(0, 200)}`));
  page.on("response", (r) => { if (r.status() >= 400 && r.url().includes("/api/")) loi.push(`${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`); });
  const buoc = async (ten, f, choPhep = /^$/) => {
    n += 1; const stt = String(n).padStart(2, "0"); loi.length = 0; const t = Date.now();
    try { const note = await f(); const la = loi.filter((l) => !choPhep.test(l)); if (la.length) throw new Error(`lỗi ngầm: ${la.join("; ")}`); nhan(`ĐẠT  ${stt} ${ten}${note ? ` — ${note}` : ""} (${Date.now() - t} ms)`); }
    catch (e) { hong += 1; nhan(`HỎNG ${stt} ${ten} — ${String(e.message).split("\n").slice(0, 4).join(" | ").slice(0, 500)} ${loi.length ? `[${loi.join("; ")}]` : ""}`); }
    await page.screenshot({ path: `${OUT}/${stt}.png` }).catch(() => {});
  };
  const api = async (path) => { const r = await ctx.request.get(path); dung(r.ok(), `${r.status()} ${path}`); return r.json(); };
  const hang = async (sku) => { const d = await api(`/api/v1/catalog/products?include=variants&limit=5&code=${encodeURIComponent(sku)}&warehouseId=${kho.id}`); const p = d.items[0]; return { p, v: p.variants.find((v) => v.sku === sku) }; };
  return { browser, ctx, page, buoc, api, hang };
}
let kho;
const quet = async (page, code) => { await page.getByLabel("Tìm sản phẩm").pressSequentially(code, { delay: 4 }); await page.keyboard.press("Enter"); };
const chonKho = async (page, ten) => { const s = page.getByRole("dialog").getByRole("combobox", { name: /^Kho/ }).first(); if (!(await s.innerText()).includes(ten)) { await s.click(); await page.waitForTimeout(250); await page.getByRole("option", { name: ten, exact: true }).click({ delay: 60 }); await page.waitForTimeout(250); } };
const khongTran = async (page) => { const r = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]); dung(r[0] <= r[1], `trang cuộn ngang ${r[0]}/${r[1]}`); };
const tranO = (page) => page.evaluate(() => [...document.querySelectorAll("td")].filter((t) => t.scrollWidth > t.clientWidth + 1).map((t) => t.textContent.slice(0, 30)));
const nut = (page, name) => page.getByRole("dialog").last().getByRole("button", { name, exact: true });
const lapPhieu = async (page, chieu) => { await page.goto("/kho/phieu"); await page.getByRole("button", { name: /Thêm mới/ }).click(); await page.getByRole("menuitem", { name: `${chieu} kho` }).click(); await chonKho(page, kho.name); };
const luu = async (page, chieu) => { await nut(page, "Lưu").click(); await page.getByText(`Đã ${chieu} kho`).first().waitFor(); return (await page.getByText(/^Phiếu [A-Z]{2}-?\d+$/).first().innerText()).replace("Phiếu ", ""); };

// ===== Máy tính, chủ shop
{
  const { browser, page, buoc, api, hang } = await mo(chromium, "chu", { viewport: { width: 1512, height: 900 } });
  kho = (await api("/api/v1/inventory/warehouses")).find((w) => w.status === "active");
  const ds = (await api("/api/v1/catalog/products?include=variants&limit=20&status=active")).items.filter((p) => p.variants.length >= 3);
  const [A, B] = [ds[0].variants[0], ds[1].variants[0]]; const C = ds[1].variants[1];
  const ton = async (v) => { const h = await hang(v.sku); return h.v.stock?.onHand ?? 0; };
  nhan(`kho ${kho.name}; mã thử ${A.sku} (vạch ${A.barcode || "không"}), ${B.sku}, ${C.sku}`);
  const vach = A.barcode || A.sku; let maNhap, a0 = await ton(A), b0 = await ton(B);

  await buoc("Danh sách phiếu mở được, không ô nào tràn chữ", async () => { await page.goto("/kho/phieu"); await page.locator("tbody tr").first().waitFor(); const t = await tranO(page); dung(t.length === 0, `ô tràn: ${t.join(", ")}`); });
  await buoc("Lọc Mọi ngày", async () => { await page.getByLabel("Ngày", { exact: true }).click(); const t = Date.now(); const cho = page.waitForResponse((r) => r.url().includes("/inventory/moves?")); await page.getByRole("option", { name: "Mọi ngày" }).click(); await cho; const ms = Date.now() - t; await page.locator("tbody tr").first().waitFor(); return `máy chủ trả sau ${ms} ms`; });
  await buoc("Tab Sản phẩm xuất nhập kho", async () => { await page.getByRole("tab", { name: "Sản phẩm xuất nhập kho" }).click(); await page.locator("tbody tr").first().waitFor(); const t = await tranO(page); dung(t.length === 0, `ô tràn: ${t.join(", ")}`); });
  await buoc("Nhập kho: máy quét 3 lần cùng mã, 1 lần mã khác, nhập giá, lưu", async () => {
    await lapPhieu(page, "Nhập"); for (const c of [vach, vach, B.sku, vach]) await quet(page, c);
    const sl = page.getByRole("dialog").getByLabel(/^Số lượng/); await page.waitForFunction(() => [...document.querySelectorAll('input[aria-label^="Số lượng"]')].map((i) => i.value).join() === "3,1");
    dung(await sl.count() === 2, "không đủ 2 dòng"); await sl.nth(1).fill("5");
    for (const i of [0, 1]) await page.getByLabel(/^Giá nhập/).nth(i).fill("123000");
    await page.screenshot({ path: `${OUT}/04a-form.png` });
    maNhap = await luu(page, "nhập"); const [a1, b1] = [await ton(A), await ton(B)]; dung(GIA || (a1 === a0 + 3 && b1 === b0 + 5), `tồn ${a0}→${a1}, ${b0}→${b1}`); return `${maNhap}, tồn +3 và +5 đúng`; });
  await buoc("Xem chi tiết phiếu vừa nhập", async () => { await page.getByRole("button", { name: "Xem chi tiết phiếu" }).click(); await page.getByRole("heading", { name: `Phiếu ${maNhap}` }).waitFor(); dung((await page.getByRole("dialog").innerText()).replace(/\s/g, "").includes("984.000"), "tổng tiền không phải 984.000"); });
  await buoc("Sửa phiếu: 5 thành 2", async () => { await nut(page, "Sửa phiếu").click(); const sl = page.getByRole("dialog").getByLabel(/^Số lượng/); await sl.nth(1).waitFor(); const gt = await sl.evaluateAll((x) => x.map((i) => i.value)); const i = gt.indexOf("5"); dung(i >= 0, `số điền sẵn ${gt}`); await sl.nth(i).fill("2"); await nut(page, "Lưu").click(); await page.getByText(`Đã sửa phiếu ${maNhap}`).waitFor(); const b1 = await ton(B); dung(GIA || b1 === b0 + 2, `tồn ${b1}, mong ${b0 + 2}`); return "tồn giảm đúng 3"; });
  await buoc("Xuất quá số có thể bán bị chặn đúng dòng", async () => { await lapPhieu(page, "Xuất"); await quet(page, B.sku); const sl = page.getByRole("dialog").getByLabel(/^Số lượng/); await sl.waitFor(); await sl.fill("99999"); await nut(page, "Lưu").click(); await page.getByText(/có thể bán còn/i).first().waitFor(); return (await page.getByRole("alert").first().innerText()).replace(/\s+/g, " ").slice(0, 130); }, /^409 POST .*\/post$/);
  await buoc("Sửa về 1, chọn lý do Hỏng, lưu tiếp được", async () => { await page.getByRole("dialog").getByLabel(/^Số lượng/).fill("1"); const h = nut(page, "Hỏng"); if (await h.isEnabled()) await h.click(); const ma = await luu(page, "xuất"); const b1 = await ton(B); dung(GIA || b1 === b0 + 1, `tồn ${b1}, mong ${b0 + 1}`); return ma; });
  await buoc("Mã lạ báo ngay", async () => { await lapPhieu(page, "Nhập"); await quet(page, "KHONGCO999"); await page.getByText("Không có mã KHONGCO999").waitFor(); });
  await buoc("Chọn nhiều màu, size bằng lưới", async () => { await page.getByLabel("Tìm sản phẩm").fill(ds[1].code); await page.getByRole("option").first().click(); const o = page.getByRole("dialog").last().locator("input"); await o.first().waitFor(); await page.screenshot({ path: `${OUT}/11a-luoi.png` }); return `${await o.count()} ô`; });
  await buoc("Bỏ form đang dở thì hỏi lại", async () => { await lapPhieu(page, "Nhập").catch(() => {}); await page.goto("/kho/phieu?moi=nhap"); await chonKho(page, kho.name); await quet(page, B.sku); await page.getByLabel(/^Số lượng/).waitFor(); await nut(page, "Hủy").click(); await page.getByText("Bỏ thay đổi?").first().waitFor(); });
  await buoc("Xóa phiếu nhập, tồn trả về", async () => { await page.goto(`/kho/phieu?xem=${encodeURIComponent((await api(`/api/v1/inventory/moves?code=${maNhap}`)).items[0].key)}`); await nut(page, "Xóa phiếu").click(); await nut(page, "Xóa").click(); await page.getByText(`Đã xóa phiếu ${maNhap}`).waitFor(); const [a1, b1] = [await ton(A), await ton(B)]; dung(GIA || (a1 === a0 && b1 === b0 - 1), `tồn ${a1}/${a0}, ${b1}/${b0 - 1}`); return "tồn đúng như trước khi nhập, trừ 1 cái đã xuất"; }, /^404 GET .*\/moves\/doc/);
  await buoc("Tab XNK ở chi tiết sản phẩm, bấm mã mở phiếu", async () => { await page.goto(`/san-pham?xem=${ds[1].id}&tab=xnk`); const l = page.getByRole("dialog").getByRole("link", { name: /^(NK|XK|PN|PX)-?\d/ }).first(); await l.waitFor(); await page.screenshot({ path: `${OUT}/14a-xnk.png` }); const ma = await l.innerText(); await l.click(); await page.getByRole("heading", { name: `Phiếu ${ma}` }).waitFor(); return ma; });
  let maKiem;
  await buoc("Kiểm kho: lập phiếu, máy quét bắn 12 lần liên tục", async () => { await page.goto("/kho/kiem-kho"); await page.getByRole("button", { name: /Thêm mới/ }).first().click(); await chonKho(page, kho.name); await nut(page, "Lập phiếu").click(); await page.getByRole("heading", { name: /Phiếu kiểm K/ }).waitFor(); maKiem = (await page.getByRole("heading", { name: /Phiếu kiểm K/ }).innerText()).replace("Phiếu kiểm ", ""); for (let i = 0; i < 12; i += 1) await quet(page, i % 3 === 2 ? B.sku : vach); await page.waitForFunction(([x, y]) => document.querySelector(`input[aria-label="Thực tế ${x}"]`)?.value === "8" && document.querySelector(`input[aria-label="Thực tế ${y}"]`)?.value === "4", [A.sku, B.sku], { timeout: 20000 }); return `${maKiem}, đếm đúng 8 và 4`; });
  await buoc("Kiểm kho: gõ tay số đếm", async () => { const o = page.getByLabel(`Thực tế ${B.sku}`); await o.fill("9"); await o.press("Enter"); await page.waitForTimeout(1500); dung(await o.inputValue() === "9", "số không giữ"); });
  await buoc("Kiểm kho: mã lạ báo, không chặn đếm tiếp", async () => { await quet(page, "KHONGCO999"); await page.getByText(/KHONGCO999/).first().waitFor(); }, /^(404|409|422) PUT|^(404|409|422) POST/);
  await buoc("Kiểm kho: bù trừ, tồn bằng số đếm", async () => { const x = page.getByRole("button", { name: /^Bỏ|Bỏ qua/ }); if (await x.count()) await x.first().click(); await page.getByRole("button", { name: "Bù trừ kiểm kho" }).click(); await nut(page, "Bù trừ").waitFor(); await page.screenshot({ path: `${OUT}/18a-butru.png` }); await nut(page, "Bù trừ").click(); await page.waitForFunction(() => /Đã bù trừ|Đã xong/.test(document.body.innerText)); const h = await hang(A.sku), k = await hang(B.sku); dung(GIA || (h.v.stock.onHand === 8 && k.v.stock.onHand === 9), `tồn ${h.v.stock.onHand}, ${k.v.stock.onHand}`); return `tồn ${A.sku}: ${h.v.stock.onHand}, ${B.sku}: ${k.v.stock.onHand}`; });
  await buoc("Phiếu bù trừ hiện ở Xuất nhập kho", async () => { await page.goto("/kho/phieu"); await page.getByText("Bù trừ kiểm kho").first().waitFor(); });
  await buoc("Kiểm kho: lập phiếu khác rồi hủy", async () => { await page.goto("/kho/kiem-kho"); await page.getByRole("button", { name: /Thêm mới/ }).first().click(); await chonKho(page, kho.name); await nut(page, "Lập phiếu").click(); await page.getByRole("heading", { name: /Phiếu kiểm K/ }).waitFor(); await page.getByRole("button", { name: "Hủy phiếu" }).click(); await page.getByText("Tồn không đổi.").waitFor(); await nut(page, "Hủy phiếu").click(); await page.getByText("Đã hủy").first().waitFor(); });
  await browser.close();
}
// ===== Đủ các nhóm quyền: một tài khoản thử, chủ shop đổi nhóm lần lượt
{
  const dongs = readFileSync(process.env.TSV, "utf8").split("\n").slice(1).map((l) => l.split("\t")).filter((c) => c[0]?.startsWith("kho-hang") && c[4] === "ready");
  const chu = await mo(chromium, "chu", {}); const id = () => ({ "Idempotency-Key": randomUUID(), Origin: BASE });
  const A = (await chu.api("/api/v1/catalog/products?include=variants&limit=20&status=active")).items[6].variants[0];
  const NHOM = [["director", "Giám đốc"], ["controller", "Kiểm soát viên"], ["reconciler", "Đối soát viên"], ["accounting", "Kế toán"], ["store_manager", "Cửa hàng trưởng"], ["cashier", "Thu ngân"], ["cs_lead", "Trưởng nhóm CSKH"], ["cs", "CSKH"], ["purchaser", "Thu mua"], ["sales", "Bán hàng"], ["stock_keeper", "Thủ kho"], ["stock_staff", "Nhân viên kho"], ["data_entry", "Nhập liệu"], ["shipper", "Vận chuyển"]];
  let maGia, keyGia; await chu.buoc("Lập phiếu có giá 777.000đ để thử giấu giá", async () => { await lapPhieu(chu.page, "Nhập"); await quet(chu.page, A.sku); await chu.page.getByLabel(/^Số lượng/).waitFor(); await chu.page.getByLabel(/^Giá nhập/).fill("777000"); maGia = await luu(chu.page, "nhập"); keyGia = (await chu.api(`/api/v1/inventory/moves?code=${maGia}`)).items[0].key; return maGia; });
  const coPhieu = (await chu.api("/api/v1/inventory/moves?limit=5")).items.length; dung(coPhieu > 0, "chưa có phiếu nào để xem");
  for (const [k, ten] of NHOM) {
    const me = (await chu.api("/api/v1/identity/users")); const u = (me.items ?? me).find((x) => x.email.startsWith("accountant@"));
    const r = await chu.ctx.request.put(`/api/v1/identity/staff/${u.id}/access`, { headers: id(), data: { roleKey: k, warehouseIds: null, version: u.version } });
    const { browser, ctx, page, buoc, api } = await mo(chromium, "accountant", { viewport: { width: 1512, height: 900 } });
    await buoc(`Nhóm ${ten}`, async () => {
      dung(r.ok(), `đổi nhóm: ${r.status()} ${await r.text()}`);
      const q = new Set((await api("/api/v1/me")).grants.map((g) => g.permission)); const co = (x) => q.has(x);
      for (const d of dongs) for (const key of d[5].split(/[ ,]+/).filter(Boolean)) if ((d[7] ?? "").split(" ").includes(k)) dung(co(key), `bảng tích có ${key} mà tài khoản không có`);
      const tt = async (path) => (await ctx.request.get(path)).status();
      const kq = [];
      // Xuất nhập kho
      dung((await tt("/api/v1/inventory/moves?limit=5")) === (co("inventory.documents.read") ? 200 : 403), "máy chủ cho xem phiếu không đúng quyền");
      await page.goto("/kho/phieu"); await page.waitForTimeout(3000);
      const hang1 = await page.locator("tbody tr").count(); const them = await page.getByRole("button", { name: /Thêm mới/ }).count();
      dung((hang1 > 0) === co("inventory.documents.read"), `màn phiếu ${hang1} dòng, quyền xem ${co("inventory.documents.read")}`);
      dung((them > 0) === (co("inventory.documents.read") && co("inventory.documents.create") && co("inventory.documents.post")), `nút Thêm phiếu ${them}`);
      kq.push(hang1 ? "xem phiếu" : "không xem phiếu"); if (them) kq.push("lập phiếu");
      const gia = co("catalog.cost.read"); const lo = [];
      for (const [ten2, path] of [["danh sách", `/api/v1/inventory/moves?code=${maGia}`], ["chi tiết", `/api/v1/inventory/moves/${encodeURIComponent(keyGia)}`], ["từng dòng", "/api/v1/inventory/move-lines?limit=50"]]) { const r2 = await ctx.request.get(path); if (r2.ok()) { const thay = (await r2.text()).includes("777000"); dung(thay === gia, `máy chủ ${ten2}: ${thay ? "lộ giá" : "thiếu giá"}, quyền giá ${gia}`); lo.push(ten2); } }
      if (hang1) { const tien = /777\.000/.test(await page.locator("tbody").innerText()); dung(tien === gia, `màn ${tien ? "lộ" : "thiếu"} giá nhập`); await page.goto(`/kho/phieu?xem=${encodeURIComponent(keyGia)}`); await page.getByRole("heading", { name: `Phiếu ${maGia}` }).waitFor(); await page.waitForTimeout(500); const t2 = /777\.000/.test(await page.getByRole("dialog").innerText()); dung(t2 === gia, `chi tiết ${t2 ? "lộ" : "thiếu"} giá nhập`); kq.push(tien ? "thấy giá nhập" : "bị giấu giá nhập"); }
      if (lo.length) kq.push(`đã so ${lo.join(", ")}`);
      await page.screenshot({ path: `${OUT}/nhom-${k}-phieu.png` });
      // Kiểm kho
      const moKiem = await ctx.request.post("/api/v1/inventory/stocktakes", { headers: id(), data: { warehouseId: kho.id } });
      dung(moKiem.ok() === co("inventory.stocktake"), `máy chủ lập phiếu kiểm: ${moKiem.status()}`); if (!moKiem.ok()) dung(moKiem.status() === 403, `mong 403, được ${moKiem.status()}`);
      await page.goto("/kho/kiem-kho"); await page.waitForTimeout(3000);
      const xemKiem = ["inventory.stocktake.read", "inventory.read", "catalog.read"].every(co); const themK = await page.getByRole("button", { name: /Thêm mới/ }).count();
      dung((themK > 0) === (xemKiem && co("inventory.stocktake")), `nút Thêm phiếu kiểm ${themK}`);
      if (!themK) { kq.push(xemKiem ? "chỉ xem kiểm kho" : "không vào kiểm kho"); return kq.join(", "); }
      await page.getByRole("button", { name: /Thêm mới/ }).first().click(); await chonKho(page, kho.name); await nut(page, "Lập phiếu").click(); await page.getByRole("heading", { name: /Phiếu kiểm K/ }).waitFor();
      const dem = 20 + NHOM.findIndex((x) => x[0] === k); await quet(page, A.sku); const o = page.getByLabel(`Thực tế ${A.sku}`); await o.waitFor(); await page.waitForTimeout(700); await o.fill(String(dem)); await o.press("Enter"); await page.waitForTimeout(1200);
      const bt = page.getByRole("button", { name: "Bù trừ kiểm kho" }); dung(((await bt.count()) > 0) === co("inventory.stocktake.apply"), `nút Bù trừ ${await bt.count()}`);
      if (!(await bt.count())) { kq.push("đếm được, không bù trừ"); return kq.join(", "); }
      await bt.click(); { const xong = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/apply")); await nut(page, "Bù trừ").click(); const r = await xong; dung(r.ok(), `bù trừ ${r.status()}`); await page.getByRole("dialog").getByText("Đã bù trừ").first().waitFor(); }
      const h = (await chu.hang(A.sku)).v.stock; dung(h.onHand === dem, `tồn ${h.onHand}, đếm ${dem}`); kq.push(`bù trừ xong, tồn đúng ${dem}`); return kq.join(", ");
    }, /^403 GET/);
    await browser.close();
  }
  await chu.browser.close();
}
// ===== Điện thoại: iPhone (WebKit) và Android (Chromium)
for (const [engine, dev, ten] of [[webkit, "iPhone 13", "iPhone"], [chromium, "Pixel 7", "Android"]]) {
  const { browser, page, buoc, api, hang } = await mo(engine, "chu", { ...devices[dev] });
  const sku = (await api("/api/v1/catalog/products?include=variants&limit=20&status=active")).items[2].variants[0].sku;
  await buoc(`${ten}: danh sách phiếu`, async () => { await page.goto("/kho/phieu"); await page.locator("main li").first().waitFor(); await khongTran(page); });
  await buoc(`${ten}: nhập kho`, async () => { await lapPhieu(page, "Nhập"); await quet(page, sku); await page.getByLabel(/^Số lượng/).waitFor(); await page.getByLabel(/^Số lượng/).fill("2"); await khongTran(page); await page.screenshot({ path: `${OUT}/${ten}-form.png` }); return luu(page, "nhập"); });
  await buoc(`${ten}: kiểm kho`, async () => { await page.goto("/kho/kiem-kho"); await page.getByRole("button", { name: /Thêm mới/ }).first().click(); await chonKho(page, kho.name); await nut(page, "Lập phiếu").click(); await page.getByRole("heading", { name: /Phiếu kiểm K/ }).waitFor(); for (let i = 0; i < 4; i += 1) await quet(page, sku); await page.waitForFunction((x) => document.querySelector(`input[aria-label="Thực tế ${x}"]`)?.value === "4", sku, { timeout: 15000 }); await khongTran(page); });
  await buoc(`${ten}: bù trừ tới cùng`, async () => { await page.getByRole("button", { name: "Bù trừ kiểm kho" }).click(); await nut(page, "Bù trừ").waitFor(); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/${ten}-butru.png` }); { const xong = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/apply")); await nut(page, "Bù trừ").click(); const r = await xong; dung(r.ok(), `bù trừ ${r.status()}`); await page.getByRole("dialog").getByText("Đã bù trừ").first().waitFor(); } const t = (await hang(sku)).v.stock.onHand; dung(t === 4, `tồn ${t}`); await khongTran(page); return "tồn đúng 4"; });
  await buoc(`${ten}: xuất quá số bị chặn, sửa rồi xuất, xóa phiếu`, async () => { const ton = async () => (await hang(sku)).v.stock.onHand; await lapPhieu(page, "Xuất"); await quet(page, sku); const sl = page.getByRole("dialog").getByLabel(/^Số lượng/); await sl.waitFor(); await sl.fill("999"); await nut(page, "Lưu").click(); await page.getByText(/có thể bán còn/i).first().waitFor(); await khongTran(page); await page.screenshot({ path: `${OUT}/${ten}-xuat.png` }); dung(await ton() === 4, "bị chặn mà tồn đổi"); await sl.fill("1"); const ma = await luu(page, "xuất"); dung(await ton() === 3, `sau xuất ${await ton()}`); await page.goto(`/kho/phieu?xem=${encodeURIComponent((await api(`/api/v1/inventory/moves?code=${ma}`)).items[0].key)}`); await nut(page, "Xóa phiếu").click(); await nut(page, "Xóa").click(); await page.getByText(`Đã xóa phiếu ${ma}`).waitFor(); dung(await ton() === 4, `sau xóa ${await ton()}`); return `${ma}: 4 → 3 → 4`; }, /^409 POST .*\/post$|^404 GET .*\/moves\/doc/);
  await buoc(`${ten}: nhập, sửa rồi xóa phiếu`, async () => {
    const ton = async () => (await hang(sku)).v.stock.onHand; await lapPhieu(page, "Nhập"); await quet(page, sku); await page.getByLabel(/^Số lượng/).waitFor(); await page.getByLabel(/^Số lượng/).fill("5"); const ma = await luu(page, "nhập"); dung(await ton() === 9, `sau nhập ${await ton()}`);
    await page.getByRole("button", { name: "Xem chi tiết phiếu" }).click(); await page.getByRole("heading", { name: `Phiếu ${ma}` }).waitFor(); await khongTran(page); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/${ten}-chitiet.png` });
    await nut(page, "Sửa phiếu").click(); const sl = page.getByRole("dialog").getByLabel(/^Số lượng/); await sl.waitFor(); await sl.fill("2"); await nut(page, "Lưu").click(); await page.getByText(`Đã sửa phiếu ${ma}`).waitFor(); dung(await ton() === 6, `sau sửa ${await ton()}`);
    await page.goto(`/kho/phieu?xem=${encodeURIComponent((await api(`/api/v1/inventory/moves?code=${ma}`)).items[0].key)}`); await nut(page, "Xóa phiếu").click(); await nut(page, "Xóa").click(); await page.getByText(`Đã xóa phiếu ${ma}`).waitFor(); dung(await ton() === 4, `sau xóa ${await ton()}`); return `${ma}: 4 → 9 → 6 → 4`; }, /^404 GET .*\/moves\/doc/);
  await browser.close();
}
nhan(hong ? `CÒN ${hong}/${n} BƯỚC HỎNG` : `ĐẠT HẾT ${n} BƯỚC`); process.exit(hong ? 1 : 0);
