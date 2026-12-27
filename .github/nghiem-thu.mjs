// TẠM (nhánh ci/nghiem-thu-coupon-2712, không gộp): bấm thử mọi luồng Coupon trên trình duyệt. Khung chép từ nhánh nghiệm thu Kho.
import { chromium, webkit, devices } from "playwright";
import { mkdirSync } from "node:fs";
const BASE = process.env.BASE ?? "http://localhost:4192";
const GIA = process.env.GIA === "1";
const OUT = process.env.OUT ?? "anh"; mkdirSync(OUT, { recursive: true });
const token = async (local) => GIA ? {} : { "Cf-Access-Jwt-Assertion": (await (await fetch(`http://127.0.0.1:4195/token?email=${local}@thu.elimaz.invalid`)).text()).trim() };
let hong = 0, n = 0;
const dung = (ok, what) => { if (!ok) throw new Error(what); };
const so = (s) => s.replace(/\s+/g, " ").trim();
async function mo(engine, local, opt) {
  const browser = await engine.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const ctx = await browser.newContext({ baseURL: BASE, locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh", extraHTTPHeaders: await token(local), ...opt });
  const page = await ctx.newPage(); page.setDefaultTimeout(12000);
  const loi = []; const goi = []; page.on("request", (q) => { if (q.url().includes("/api/")) goi.push(Date.now()); });
  const nhip = async () => { while (!GIA && goi.filter((t) => t > Date.now() - 60000).length > 150) await nghi(1000); };
  page.on("pageerror", (e) => loi.push(`JS: ${e.message.slice(0, 200)}`));
  page.on("response", (r) => { if (r.status() >= 400 && r.url().includes("/api/")) loi.push(`${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`); });
  const buoc = async (ten, f, choPhep = /^$/) => {
    await nhip(); n += 1; const stt = String(n).padStart(2, "0"); loi.length = 0; const t = Date.now();
    try { const note = await f(); const la = loi.filter((l) => !choPhep.test(l)); if (la.length) throw new Error(`lỗi ngầm: ${la.join("; ")}`); console.log(`ĐẠT  ${stt} ${ten}${note ? ` — ${note}` : ""} (${Date.now() - t} ms)`); }
    catch (e) { hong += 1; console.log(`HỎNG ${stt} ${ten} — ${so(String(e.message)).slice(0, 600)} ${loi.length ? `[${loi.join("; ")}]` : ""}`); }
    await page.screenshot({ path: `${OUT}/${stt}.png` }).catch(() => {});
  };
  const api = (path) => page.evaluate(async (p) => { const r = await fetch(p); if (!r.ok) throw new Error(`${r.status} ${p}`); return r.json(); }, path);
  return { browser, ctx, page, buoc, api };
}
const nghi = (ms) => new Promise((r) => setTimeout(r, ms));
const doi = async (ten, f, giay = 40) => { for (let i = 0; i < giay; i += 2) { const x = await f(); if (x) return x; await nghi(2000); } throw new Error(`chờ ${giay} s không thấy: ${ten}`); };
const HANG = process.env.HANG ?? "http://127.0.0.1:4194";
const hop = (page) => page.getByRole("dialog").last();
const chon = async (page, id, ten) => { await page.locator(`#${id}`).click(); await page.getByRole("option", { name: ten, exact: true }).click(); };
const ngay = async (page, id, sau) => {
  await page.locator(`#${id}`).click(); const lich = page.locator('[data-slot="calendar"]'); await lich.waitFor();
  if (sau) { await lich.getByRole("button").nth(1).click(); await lich.locator("td:not([data-outside]) button", { hasText: /^15$/ }).click(); }
  else await lich.locator('td[data-today] button, [data-today="true"] button').first().click();
  await lich.waitFor({ state: "hidden" });
};
const moForm = async (page) => { await page.goto("/ma-giam-gia"); await page.getByRole("button", { name: /Thêm mới/ }).click(); await page.getByRole("menuitem", { name: "Thêm Coupon" }).click(); await page.locator("#km-ten").waitFor(); };
const luu = (page) => hop(page).getByRole("button", { name: "Lưu", exact: true }).click();
const tim = async (page, ten) => { await page.goto("/ma-giam-gia"); await page.getByPlaceholder("Tên chương trình").fill(ten); await page.getByRole("button", { name: `Thao tác ${ten}`, exact: true }).waitFor(); };
const thaoTac = async (page, ten, viec) => { await page.getByRole("button", { name: `Thao tác ${ten}`, exact: true }).click(); await page.getByRole("menuitem", { name: viec, exact: true }).click(); };
const oSo = async (page, nhan) => so(await hop(page).locator("div.px-4.py-3", { hasText: nhan }).first().innerText()).replace(nhan, "").trim();
const moXem = async (page, ten) => { await tim(page, ten); await page.getByRole("link", { name: ten, exact: true }).click(); await hop(page).getByText("Doanh số mang về").waitFor(); };
const ba = async (page) => [await oSo(page, "Đã sử dụng"), await oSo(page, "Còn lại")].map((x) => x.replace(" lượt", ""));
const ky = (process.env.KY ?? String(Date.now())).slice(-6);
const tab = async (page, ten) => { const t = page.getByRole("tab", { name: new RegExp(`^${ten}`) }); await t.locator("span").last().waitFor(); return Number((await t.innerText()).replace(/\D/g, "")); };
const khongTran = async (page) => { const r = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]); dung(r[0] <= r[1], `trang cuộn ngang ${r[0]}/${r[1]}`); };

const LE = `Nghiệm thu mã lẻ ${ky}`, DOT = `Nghiệm thu đợt ${ky}`, SINH = `Nghiệm thu máy sinh ${ky}`;
const MA = `LE${ky}`, M1 = `DA${ky}`, M2 = `DB${ky}`;
let sku, donMa, don1, don2;
const nhapDon = async (page, ma) => {
  await page.goto("/don?moi=1"); await page.locator("#khach-sdt").fill(`09${ky}${String(Math.floor(Math.random() * 90) + 10)}`); await page.keyboard.press("Tab");
  await page.getByLabel("Tên khách hàng").fill("Khách nghiệm thu"); await page.getByLabel("Địa chỉ", { exact: true }).fill("1 Đường Thử");
  for (const [o, go, ten] of [["Tỉnh, thành phố", "Hồ Chí", /Hồ Chí Minh/], ["Xã, phường", "Sài Gòn", GIA ? /./ : /Phường Sài Gòn/]]) { await page.getByLabel(o).click(); await page.keyboard.type(go); await page.getByRole("option", { name: ten }).first().click(); }
  await page.locator("#don-san-pham").fill(sku); await page.getByRole("option").filter({ hasText: sku }).first().click(); await page.getByLabel(/^Số lượng /).waitFor();
  await page.locator("#don-ma").fill(ma); await page.locator("#don-ma").press("Enter");
};
const luuDon = async (page) => {
  // Bấm nhanh hơn người thì form nhắc "Đang tính phí ship, chờ rồi bấm Lưu lại": chờ rồi bấm lại.
  const t = page.getByText(/^Đã lưu đơn /).first();
  for (let i = 0; i < 3; i += 1) { await page.waitForTimeout(1200); await luu(page); if (await t.waitFor({ timeout: 4000 }).then(() => true, () => false)) break; }
  await t.waitFor({ timeout: 1000 }); return (await t.innerText()).replace("Đã lưu đơn ", "").trim(); };

// ===== Máy tính, chủ shop
{
  const { browser, page, buoc, api } = await mo(chromium, "chu", { viewport: { width: 1512, height: 900 } });
  await page.goto("/ma-giam-gia");
  const sp = (await api("/api/v1/catalog/products?include=variants&limit=50&status=active")).items.flatMap((p) => p.variants);
  sku = (sp.find((v) => (v.stock?.available ?? v.stock?.onHand ?? 0) > 5) ?? sp[0]).sku;
  console.log(`sản phẩm thử ${sku}`);
  let d0;
  await buoc("Danh sách mở được, có số đếm từng tab", async () => { d0 = { tat: await tab(page, "Tất cả"), chay: await tab(page, "Đang khuyến mại"), nghi: await tab(page, "Chưa kích hoạt") }; return JSON.stringify(d0); });
  await buoc("Thêm: bỏ trống thì báo từng ô, không lưu", async () => { await moForm(page); await luu(page); await page.getByText("Chưa lưu được coupon").first().waitFor(); const n = await hop(page).locator('[data-slot="field-error"]').count(); dung(n >= 4, `chỉ ${n} ô báo`); return `${n} ô báo chữ đỏ`; });
  await buoc("Thêm mã lẻ: giảm 10%, tối đa 30.000, dùng 2 lần", async () => {
    await page.locator("#km-ten").fill(LE); await ngay(page, "km-tu", false); await ngay(page, "km-den", true); await page.getByRole("tab", { name: "Tự nhập mã" }).click(); await page.locator("#km-ma").fill(MA);
    await chon(page, "km-kieu", "Chiết khấu %"); await page.locator("#km-gia-tri").fill("10"); await page.locator("#km-toi-da").fill("30000"); await page.locator("#km-so-lan").fill("2"); await luu(page);
    await page.getByText(`Đã tạo ${LE}`).first().waitFor(); await page.getByRole("link", { name: LE, exact: true }).waitFor(); });
  await buoc("Trùng mã thì báo ngay ở ô mã", async () => {
    await moForm(page); await page.locator("#km-ten").fill("Trùng"); await ngay(page, "km-tu", false); await ngay(page, "km-den", true); await page.getByRole("tab", { name: "Tự nhập mã" }).click(); await page.locator("#km-ma").fill(MA.toLowerCase()); await page.locator("#km-gia-tri").fill("10000"); await luu(page);
    const e = hop(page).getByText(/đã có/i).first(); await e.waitFor(); return so(await e.innerText()); }, /^409 POST/);
  await buoc("Đóng form đang dở thì hỏi lại", async () => { await hop(page).getByRole("button", { name: "Hủy", exact: true }).click(); await page.getByText("Coupon có thay đổi chưa lưu").first().waitFor(); });
  await buoc("Thêm đợt 2 mã tự nhập: giảm 20.000, mỗi mã 1 lần", async () => {
    await moForm(page); await page.locator("#km-ten").fill(DOT); await ngay(page, "km-tu", false); await ngay(page, "km-den", true); await page.getByRole("tab", { name: "Tự nhập mã" }).click(); await page.locator("#km-ma").fill(`${M1}\n${M2}`); await page.locator("#km-gia-tri").fill("20000"); await luu(page);
    await page.getByRole("link", { name: DOT, exact: true }).waitFor(); });
  await buoc("Thêm đợt 100 mã máy sinh, xem trang 2 của các mã", async () => {
    await moForm(page); await page.locator("#km-ten").fill(SINH); await ngay(page, "km-tu", false); await ngay(page, "km-den", true); await page.locator("#km-tien-to").fill("NT"); await page.locator("#km-so-luong").fill("100"); await page.locator("#km-gia-tri").fill("15000"); await luu(page);
    await page.getByRole("link", { name: SINH, exact: true }).click(); await hop(page).getByText("Các mã trong đợt (100)").waitFor(); const hang = hop(page).locator("tbody tr"); await hang.first().waitFor(); const a = await hang.first().innerText();
    await hop(page).getByRole("button", { name: /Sau/ }).click(); await page.waitForFunction((x) => { const r = [...document.querySelectorAll('[role="dialog"] tbody tr')][0]; return r && r.innerText !== x; }, a); return `mã đầu ${so(a).split(" ")[0]}, trang 2 ${so(await hang.first().innerText()).split(" ")[0]}`; });
  await buoc("Số đếm tab tăng đúng 3", async () => { await page.goto("/ma-giam-gia"); const t = await tab(page, "Tất cả"), c = await tab(page, "Đang khuyến mại"); dung(t === d0.tat + 3 && c === d0.chay + 3, `Tất cả ${d0.tat}→${t}, Đang ${d0.chay}→${c}`); return `${d0.tat}→${t}`; });
  await buoc("Tìm theo mã nằm trong đợt", async () => { await page.getByPlaceholder("ID, mã coupon").fill(M2); await page.getByText("1 - 1").first().waitFor(); await page.getByRole("link", { name: DOT, exact: true }).waitFor(); });
  await buoc("Lên đơn có mã của đợt, form trừ 20.000", async () => { await nhapDon(page, M1); await page.getByText(/−\s*20\.000/).first().waitFor(); await page.screenshot({ path: `${OUT}/10a-form-don.png` }); donMa = await luuDon(page); return `đơn ${donMa}`; });
  await buoc("Đợt: đã dùng 1, còn 1; mã đó Đã sử dụng, kèm số đơn", async () => { await moXem(page, DOT); const b = await ba(page); dung(b.join() === "1,1", `đã dùng, còn lại: ${b}`); const r = hop(page).locator("tbody tr", { hasText: M1 }); const s = so(await r.innerText()); dung(s.includes("Đã sử dụng") && s.includes(donMa), s); return s; });
  await buoc("Mã đã hết lượt thì đơn khác không dùng được", async () => { await nhapDon(page, M1); const e = page.locator('[data-slot="field"]', { has: page.locator("#don-ma") }).locator('[data-slot="field-error"]'); await e.waitFor(); return so(await e.innerText()); });
  await buoc("Hủy đơn thì mã được trả lại lượt", async () => {
    await page.goto(`/don?ky=all`); const o = (await api(`/api/v1/orders?q=${encodeURIComponent(donMa)}&limit=5`)).items.find((x) => x.code === donMa); don1 = o; await page.goto(`/don?ky=all&don=${o.id}`);
    await hop(page).getByRole("button", { name: /Thao tác/ }).click(); await page.getByRole("menuitem", { name: /^Hủy/ }).first().click(); await hop(page).getByRole("radiogroup", { name: "Lý do" }).getByRole("radio").first().click(); await hop(page).getByRole("button", { name: "Hủy đơn", exact: true }).click(); await page.getByText(`Đã hủy đơn ${donMa}`).first().waitFor();
    await moXem(page, DOT); const b = await ba(page); dung(b.join() === "0,2", `đã dùng, còn lại: ${b}`); await hop(page).locator("tbody tr", { hasText: M1 }).getByRole("button", { name: "Xem lượt dùng" }).click(); await hop(page).getByText("Đã trả lại lượt").waitFor(); return "0 đã dùng, 2 còn lại, lượt ghi Đã trả lại"; });
  await buoc("Sửa đợt đã có người dùng: khóa mức giảm, đổi được tên", async () => { await tim(page, DOT); await thaoTac(page, DOT, "Sửa"); await page.locator("#km-ten").waitFor(); dung(await page.locator("#km-gia-tri").isDisabled(), "ô mức giảm chưa khóa"); await page.locator("#km-ten").fill(`${DOT} B`); await luu(page); await page.getByText(`Đã lưu ${DOT} B`).first().waitFor(); });
  await buoc("Tắt đợt, tab Chưa kích hoạt tăng 1", async () => { const T = `${DOT} B`; await tim(page, T); await thaoTac(page, T, "Tắt chương trình"); await hop(page).getByRole("button", { name: "Tắt chương trình" }).click(); await page.getByText(`Đã tắt ${T}`).first().waitFor(); await page.goto("/ma-giam-gia"); const x = await tab(page, "Chưa kích hoạt"); dung(x === d0.nghi + 1, `${d0.nghi}→${x}`); });
  await buoc("Đợt đã tắt thì đơn mới không dùng được mã", async () => { await nhapDon(page, M2); const e = page.locator('[data-slot="field"]', { has: page.locator("#don-ma") }).locator('[data-slot="field-error"]'); await e.waitFor(); return so(await e.innerText()); });
  await buoc("Bật lại rồi dùng được mã", async () => { const T = `${DOT} B`; await tim(page, T); await thaoTac(page, T, "Bật lại"); await page.getByText(`Đã bật lại ${T}`).first().waitFor(); await nhapDon(page, M2); await page.getByText(/−\s*20\.000/).first().waitFor(); donMa = await luuDon(page); await moXem(page, T); const b = await ba(page); dung(b.join() === "1,1", `đã dùng, còn lại: ${b}`); return `đơn ${donMa}`; });
  const T = `${DOT} B`; const layDon = (id) => api(`/api/v1/orders/${id}`); const tien = (x) => String(x).replace(/\B(?=(\d{3})+$)/g, ".");
  don2 = (await api(`/api/v1/orders?q=${encodeURIComponent(donMa)}&limit=5`)).items.find((x) => x.code === donMa);
  if (!GIA) await buoc("Mở lại đơn đã hủy thì đơn dùng lại đúng mã đó", async () => {
    await page.goto(`/don?ky=all&don=${don1.id}`); await hop(page).getByRole("button", { name: /^Thao tác/ }).click(); await page.getByRole("menuitem", { name: "Xác nhận đơn hàng", exact: true }).click(); await hop(page).getByText(`Dùng lại mã giảm giá ${M1}`).waitFor(); await hop(page).getByRole("button", { name: "Mở lại đơn" }).click(); await page.getByText(`Đã mở lại đơn ${don1.code}`).first().waitFor();
    await moXem(page, T); const b = await ba(page); dung(b.join() === "2,0", `đã dùng, còn lại: ${b}`); return "2 đã dùng, 0 còn lại"; });
  await buoc("Gửi hãng, giao xong thì doanh số hiện trên màn", async () => {
    await page.goto(`/don?ky=all&don=${don2.id}`); await page.getByRole("tab", { name: "Gửi vận chuyển" }).click(); const nut = hop(page).getByRole("button", { name: "Gửi hãng vận chuyển" }).last(); await doi("nút gửi bật", () => nut.isEnabled(), 30); await nut.click(); await hop(page).getByRole("button", { name: "Gửi SPX" }).click(); await page.getByText(/^(Đã gửi SPX đơn|Chưa rõ SPX)/).first().waitFor({ timeout: 25000 });
    const ma = GIA ? "" : await doi("có mã vận đơn", async () => { const o = await layDon(don2.id); return o.currentShipmentId ? (await api(`/api/v1/shipments/${o.currentShipmentId}`)).trackingCode : null; });
    for (const [to, nhan] of [[GIA ? "shipping" : "picked_up", "shipping"], ["delivered", "delivered"]]) {
      if (GIA) await page.evaluate((b) => fetch("/api/v1/gia/hang", { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() }, body: JSON.stringify(b) }), { orderId: don2.id, to });
      else { const x = await (await fetch(`${HANG}/admin/parcels/${ma}/advance`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ to }) })).json(); dung(x.webhookStatus === 200, `webhook ${JSON.stringify(x).slice(0, 200)}`); }
      await doi(`đơn ${nhan}`, async () => (await layDon(don2.id)).label === nhan);
    }
    const o = await layDon(don2.id); await page.goto(`/don?ky=all&don=${don2.id}`); await hop(page).getByText(`Mã giảm giá ${o.couponCode}`).first().waitFor(); const mong = o.subtotal - o.discountTotal; dung(o.couponDiscount === 20000 && mong > 0, `đơn: ${o.subtotal}, ${o.discountTotal}, ${o.couponDiscount}`); await moXem(page, T); const ds = await oSo(page, "Doanh số mang về"); if (!GIA) dung(ds.startsWith(`${tien(mong)}đ`), `màn ghi ${ds}, tính tay ${tien(mong)}`); return `tiền hàng ${tien(o.subtotal)} trừ ${tien(o.discountTotal)} = ${ds.split("đ")[0]}, không cộng phí ship`; });
  await buoc("Hai người cùng sửa: người sau bị chặn, có nút tải bản mới", async () => {
    await tim(page, LE); await thaoTac(page, LE, "Sửa"); await page.locator("#km-ten").waitFor(); const p2 = await page.context().newPage(); await tim(p2, LE); await thaoTac(p2, LE, "Sửa"); await p2.locator("#km-so-lan").fill("5"); await luu(p2); await p2.getByText(`Đã lưu ${LE}`).first().waitFor(); await p2.close();
    await page.locator("#km-ten").fill(`${LE} X`); await luu(page); await hop(page).getByRole("button", { name: "Bỏ phần đang sửa, tải bản mới" }).click(); await page.waitForFunction(() => document.querySelector("#km-so-lan")?.value === "5"); }, /^409 PATCH/);
  await buoc("Xóa đợt chưa ai dùng", async () => { await tim(page, SINH); await thaoTac(page, SINH, "Xóa"); await hop(page).getByRole("button", { name: "Xóa", exact: true }).click(); await page.getByText(`Đã xóa ${SINH}`).first().waitFor(); await page.goto("/ma-giam-gia"); const t = await tab(page, "Tất cả"); dung(t === d0.tat + 2, `Tất cả ${t}`); });
  await browser.close();
}
// ===== Vai trò khác
for (const [local, ten] of GIA ? [] : [["manager", "Quản lý"], ["sale", "Bán hàng"], ["warehouse", "Kho"], ["accountant", "Kế toán"]]) {
  const { browser, page, buoc } = await mo(chromium, local, { viewport: { width: 1512, height: 900 } });
  // Bảng quyền chép Nhanh (functions.tsv): Coupon chỉ tích sẵn cho Kiểm soát viên và Trưởng nhóm CSKH; năm tài khoản thử không có hai nhóm này.
  await buoc(`Tài khoản ${ten}: không vào được Coupon, menu không có Khuyến mãi, máy chủ từ chối`, async () => { await page.goto("/ma-giam-gia"); await page.getByText("Bạn không có quyền truy cập trang này").waitFor(); dung(await page.getByText("Khuyến mãi", { exact: true }).count() === 0, "menu còn Khuyến mãi"); const ma = await page.evaluate(async () => (await fetch("/api/v1/promotion/programs?limit=5")).status); dung(ma === 403, `máy chủ trả ${ma}`); return "máy chủ trả 403"; }, /^403 GET .*promotion.programs$/);
  await browser.close();
}
// Xếp hai tài khoản thử vào hai nhóm được tích sẵn quyền Coupon.
if (!GIA) {
  const c = await mo(chromium, "chu", { viewport: { width: 1512, height: 900 } }); await c.page.goto("/ma-giam-gia"); const ds = await c.api("/api/v1/identity/users"); const nguoi = ds.items ?? ds;
  for (const [local, roleKey] of [["warehouse", "controller"], ["accountant", "cs_lead"]]) { const u = nguoi.find((x) => x.email === `${local}@thu.elimaz.invalid`); const ma = await c.page.evaluate(async ([id, b]) => { const r = await fetch(`/api/v1/identity/staff/${id}/access`, { method: "PUT", headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() }, body: JSON.stringify(b) }); return `${r.status} ${r.ok ? "" : await r.text()}`; }, [u.id, { roleKey, warehouseIds: null, version: u.version }]); console.log(`xếp ${local} vào ${roleKey}: ${ma}`); }
  await c.browser.close();
  for (const [local, ten, ma] of [["warehouse", "Kiểm soát viên", "KS"], ["accountant", "Trưởng nhóm CSKH", "TN"]]) {
    const { browser, page, buoc } = await mo(chromium, local, { viewport: { width: 1512, height: 900 } });
    await buoc(`Nhóm ${ten}: thấy menu, xem đợt, thêm, tắt được coupon`, async () => { const t = `Nghiệm thu ${ma} ${ky}`; await moXem(page, `${DOT} B`); await moForm(page); await page.locator("#km-ten").fill(t); await ngay(page, "km-tu", false); await ngay(page, "km-den", true); await page.getByRole("tab", { name: "Tự nhập mã" }).click(); await page.locator("#km-ma").fill(`${ma}${ky}`); await page.locator("#km-gia-tri").fill("10000"); await luu(page); await page.getByRole("link", { name: t, exact: true }).waitFor(); await thaoTac(page, t, "Tắt chương trình"); await hop(page).getByRole("button", { name: "Tắt chương trình" }).click(); await page.getByText(`Đã tắt ${t}`).first().waitFor(); });
    await browser.close();
  }
}
// ===== Điện thoại
for (const [engine, dev, ten] of process.env.CHROME ? [[chromium, "Pixel 7", "Android"]] : [[webkit, "iPhone 13", "iPhone"], [chromium, "Pixel 7", "Android"]]) {
  if (!GIA) await nghi(30000); // các ngữ cảnh dùng chung tài khoản chủ: chờ giới hạn gọi hồi lại
  const { browser, page, buoc } = await mo(engine, "chu", { ...devices[dev] });
  await buoc(`${ten}: danh sách và chi tiết`, async () => { await page.goto("/ma-giam-gia"); await page.locator("main li").first().waitFor(); await khongTran(page); await page.getByPlaceholder("Tên chương trình").fill(LE); await page.getByRole("link", { name: LE, exact: true }).click(); await hop(page).getByText("Doanh số mang về").waitFor(); await khongTran(page); });
  await buoc(`${ten}: thêm mã lẻ`, async () => { const t = `Nghiệm thu ${ten} ${ky}`; await moForm(page); await page.locator("#km-ten").fill(t); await ngay(page, "km-tu", false); await ngay(page, "km-den", true); await page.getByRole("tab", { name: "Tự nhập mã" }).click(); await page.locator("#km-ma").fill(`${ten.slice(0, 2).toUpperCase()}${ky}`); await page.locator("#km-gia-tri").fill("10000"); await khongTran(page); await page.screenshot({ path: `${OUT}/${ten}-form.png` }); await luu(page); await page.getByRole("link", { name: t, exact: true }).waitFor(); });
  await browser.close();
}
console.log(hong ? `CÒN ${hong}/${n} BƯỚC HỎNG` : `ĐẠT HẾT ${n} BƯỚC`); process.exit(hong ? 1 : 0);
