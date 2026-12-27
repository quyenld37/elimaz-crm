// TẠM (nhánh ci/nghiem-thu-ctv-2812, không gộp): bấm trọn luồng CTV trên trình duyệt với máy chủ và database thật, dữ liệu giả.
// [API]: việc làm qua API vì không có màn (website) hoặc không thuộc CTV (kho, giao hàng). Không ghi SQL nào; thời gian đi
// tới bằng cách vặn đồng hồ của máy CI (doiGio). Không in token, SĐT, CCCD, số tài khoản.
import { chromium, devices } from "playwright";
import { mkdirSync, readFileSync } from "node:fs";
import { execFileSync, execSync } from "node:child_process";
import { randomUUID, createHash } from "node:crypto";
const BASE = "http://localhost:4192", API = "http://127.0.0.1:4197", OUT = process.env.OUT ?? "anh";
mkdirSync(OUT, { recursive: true });
const KHOA = /ek_[\w-]+/u.exec(readFileSync(process.env.KHOA_WEB, "utf8"))[0];
const nghi = (ms) => new Promise((r) => setTimeout(r, ms));
const so = (s) => s.replace(/\s+/gu, " ").trim();
const che = (s) => so(String(s)).replace(/\+?\d{9,}/gu, "[số]").replace(/ek_\S+/gu, "[khóa]");
const dung = (ok, what) => { if (!ok) throw new Error(what); };
const bang = (co, muon, ten) => dung(co === muon, `${ten}: có ${co}, muốn ${muon}`);
const tien = (n) => n.toLocaleString("vi-VN");
const doi = async (ten, f, giay = 60) => { const het = performance.now() + giay * 1000; for (;;) { const r = await f(); if (r) return r; if (performance.now() > het) throw new Error(`chờ ${giay} s không thấy: ${ten}`); await nghi(1500); } };

// ---- API
const NV = { chu: "chu", ql: "manager", ch: "warehouse", kt: "accountant", nv: "sale" }; // Chủ shop, Giám đốc, Quản lý cửa hàng, Kế toán, Bán hàng
let the = {};
const token = async (vai) => (the[vai] ??= (await (await fetch(`http://127.0.0.1:4195/token?email=${NV[vai]}@thu.elimaz.invalid`)).text()).trim());
class LoiApi extends Error { constructor(status, body, noi) { super(`${noi} → ${status} ${body?.error ?? ""} ${che(JSON.stringify(body ?? "")).slice(0, 260)}`); this.status = status; this.body = body; } }
async function goi(dau, method, path, body, key = randomUUID()) {
  for (let lan = 0; ; lan += 1) {
    const r = await fetch(API + path, { method, headers: { ...dau, Origin: BASE, ...(method === "GET" ? {} : { "Content-Type": "application/json", "Idempotency-Key": key }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    if ((r.status === 429 || r.status === 503) && lan < 8) { await nghi((Number(r.headers.get("retry-after")) || 3) * 1000); continue; }
    const t = await r.text(); let j = null; try { j = t === "" ? null : JSON.parse(t); } catch { j = { raw: t.slice(0, 200) }; }
    if (!r.ok) throw new LoiApi(r.status, j, `${method} ${path.replace(/[0-9a-f-]{36}/gu, "…")}`);
    return j;
  }
}
const api = async (vai, method, path, body) => goi({ "Cf-Access-Jwt-Assertion": await token(vai) }, method, path, body);
const web = (method, path, body, tk, key) => goi({ Authorization: `Bearer ${KHOA}`, ...(tk === undefined ? {} : { "X-Web-Account-Id": tk }) }, method, `/api/v1/web${path}`, body, key);
const biTuChoi = async (ten, f, status, ma) => { let e = null; try { await f(); } catch (x) { e = x; } dung(e instanceof LoiApi, `${ten}: máy chủ KHÔNG từ chối`); dung(e.status === status && (ma === undefined || e.body?.error === ma), `${ten}: có ${e.message}, muốn ${status} ${ma ?? ""}`); return e.body; };

// ---- bước và trình duyệt
let hong = 0, n = 0; const ketQua = [];
let phien = {};
async function mo(vai, opt = { viewport: { width: 1512, height: 900 } }, ten = vai) {
  if (phien[ten]) return phien[ten].page;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ baseURL: BASE, locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh", acceptDownloads: true, extraHTTPHeaders: { "Cf-Access-Jwt-Assertion": await token(vai) }, ...opt });
  const page = await ctx.newPage(); page.setDefaultTimeout(12000);
  const loi = [];
  page.on("pageerror", (e) => loi.push(`JS: ${e.message.slice(0, 200)}`));
  page.on("console", (m) => { if (m.type() === "error" && !m.text().startsWith("Failed to load resource")) loi.push(`console: ${m.text().slice(0, 200)}`); });
  page.on("response", (r) => { if (r.status() >= 400 && r.url().includes("/api/")) loi.push(`${r.status()} ${r.request().method()} ${new URL(r.url()).pathname.replace(/[0-9a-f-]{36}/gu, "…")}`); });
  phien[ten] = { browser, page, loi };
  return page;
}
const dongHet = async () => { for (const p of Object.values(phien)) await p.browser.close(); phien = {}; the = {}; };
let chup = null; // trang của bước đang chạy
async function buoc(muc, ten, f, choPhep = /^$/u) {
  n += 1; const stt = String(n).padStart(2, "0"); const t = performance.now(); chup = null;
  for (const p of Object.values(phien)) p.loi.length = 0;
  const ngam = () => Object.values(phien).flatMap((p) => p.loi).filter((l) => !choPhep.test(l));
  let dat = true, note = "";
  try { note = (await f()) ?? ""; const la = ngam(); if (la.length) throw new Error(`lỗi ngầm: ${la.join("; ")}`); }
  catch (e) { dat = false; hong += 1; note = `${che(e.message).slice(0, 700)}${ngam().length ? ` [${ngam().join("; ")}]` : ""}`; }
  if (chup !== null) await nghi(700).then(() => chup.screenshot({ path: `${OUT}/${stt}.png` })).catch(() => {});
  console.log(`${dat ? "ĐẠT " : "HỎNG"} ${stt} [${muc}] ${ten}${note ? ` — ${note}` : ""} (${Math.round(performance.now() - t)} ms)`);
  ketQua.push({ muc, dat });
  return dat;
}
const trang = async (vai) => (chup = await mo(vai));
const hop = (page) => page.getByRole("dialog").last();
const nut = (o, ten) => o.getByRole("button", { name: ten, exact: true }).first();
const bam = (page, ten) => nut(hop(page), ten).click();
const bao = (page, re) => page.getByText(re).first().waitFor();
const coChu = async (o, re) => { const s = so(await o.innerText()); dung(re instanceof RegExp ? re.test(s) : s.includes(re), `màn không có "${re}": ${s.slice(0, 500)}`); return s; };
const hoSo = async (page, id, the_) => { await page.goto(`/ctv?ctv=${id}${the_ ? `&the=${the_}` : ""}`); await hop(page).getByRole("tab").first().waitFor(); };
const thaoTac = async (page, ten) => { await hop(page).getByRole("button", { name: /^Thao tác/u }).first().click(); await page.getByRole("menuitem", { name: ten }).click(); };
const khongTran = async (page, ten) => { const r = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]); dung(r[0] <= r[1], `${ten} cuộn ngang ${r[0]}/${r[1]}`); };

// ---- việc của chương trình
const CTV = {}; // ten → id
const chiTiet = (id) => api("ql", "GET", `/api/v1/affiliates/${id}`);
const soDu = async (id) => (await chiTiet(id)).balances;
const ghiNhan = (id) => api("ql", "GET", `/api/v1/affiliate-attributions/by-order/${id}`).catch((e) => { if (e.status === 404) return null; throw e; });
const duocGhi = (id) => doi("đơn được ghi nhận cho CTV", () => ghiNhan(id));
const don = (id) => api("chu", "GET", `/api/v1/orders/${id}`);
let H = {}; let dem = 0; const lan = Date.now().toString(36);
async function datDon({ sdt, ten, duong, hang, sl = 1, ref = {}, tk }) {
  dem += 1; const v = H[hang]; const lines = [{ variantId: v.id, qty: sl, quotedUnitPrice: v.price }];
  const q = await web("POST", "/quote", { lines, shippingFee: 0, customerPhone: sdt });
  bang(q.grandTotal, v.price * sl, "báo giá website");
  const externalRef = `NT-${lan}-${dem}`;
  const o = await web("POST", "/orders", { externalRef, customer: { phone: sdt, name: ten, ...(tk ? { webAccountId: tk } : {}) }, shipAddress: { name: ten, phone: sdt, line: duong, provinceCode: "79", wardCode: "26740" }, lines, shippingFee: 0, quoted: { fingerprint: q.fingerprint, grandTotal: q.grandTotal }, submittedVia: "sync", referralRef: ref }, undefined, externalRef);
  bang(o.grandTotal, v.price * sl, "tổng đơn"); return { id: o.orderId, ma: o.code };
}
async function giao(id) { // [API] xác nhận, tạo vận đơn Tự giao, ghi đã giao
  let o = await don(id);
  if (o.status !== "confirmed") await api("chu", "POST", `/api/v1/orders/${id}/confirm`, { version: o.version });
  const tk = (await api("chu", "GET", `/api/v1/orders/${id}/shipping-accounts`)).items.find((a) => a.carrierKey === "self"); dung(tk, "đơn không có tài khoản Tự giao");
  const s = await api("chu", "POST", `/api/v1/orders/${id}/shipments`, { carrierAccountId: tk.id, weightGrams: 500 });
  for (const to of ["shipping", "delivered"]) await api("chu", "POST", `/api/v1/shipments/${s.id}/manual-status`, { to, at: new Date().toISOString(), reason: "Nghiệm thu", ...(to === "delivered" ? { codCollected: s.codAmount } : {}) });
  await doi("đơn Thành công", async () => (await don(id)).status === "delivered");
}
const soCho = (id, muon, ten) => doi(`${ten} thành ${JSON.stringify(muon)}`, async () => { const b = await soDu(id); return Object.entries(muon).every(([k, v]) => b[k] === v) ? b : null; }).catch(async (e) => { throw new Error(`${e.message}; đang là ${JSON.stringify(await soDu(id))}`); });
async function doiGio(ngay) { // vặn đồng hồ máy CI, mọi container dùng chung đồng hồ này
  await dongHet(); execSync(`sudo date -s '+${ngay} days'`, { stdio: "ignore" }); await nghi(5000); return new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
}
const canXem = (page, ma) => page.locator("li").filter({ has: page.getByRole("button", { name: "Xem các đơn cùng người nhận" }).or(page.getByRole("button", { name: "Ẩn các đơn cùng người nhận" })) }).filter({ has: page.getByText(ma, { exact: true }) }).first();
const deNghi = (page, chu) => page.locator("li").filter({ hasText: chu }).first();

const NHA = "25 Đường Nghiệm Thu"; // nhà của Mẫu
let D = {};
// ===== Nền không thuộc CTV
await buoc("Nền", "[API] sản phẩm giá tròn, nhập kho, tài khoản Tự giao, xếp nhân viên Kho sang Quản lý cửa hàng", async () => {
  const gia = { "QUAN-S": 879_000, "QUAN-M": 879_000, G500: 500_000, G600: 600_000, G700: 700_000, G1TR: 1_000_000, G2TR5: 2_500_000, G5TR: 5_000_000 };
  const p = await api("chu", "POST", "/api/v1/catalog/products", { code: "NTCTV", name: "Quần nghiệm thu", status: "active", variants: Object.entries(gia).map(([sku, price]) => ({ sku, color: "Đen", size: sku, price })) });
  H = Object.fromEntries(p.variants.map((v) => [v.sku, v]));
  const kho = (await api("chu", "GET", "/api/v1/inventory/warehouses")).filter((k) => k.status === "active");
  for (const k of kho) {
    const d = await api("chu", "POST", "/api/v1/inventory/documents", { warehouseId: k.id, kind: "import" });
    const d2 = await api("chu", "PUT", `/api/v1/inventory/documents/${d.id}/lines`, { version: d.version, lines: p.variants.map((v) => ({ variantId: v.id, quantity: 200, unitCost: 100_000 })) });
    await api("chu", "POST", `/api/v1/inventory/documents/${d.id}/post`, { version: d2.version });
    await api("chu", "POST", "/api/v1/carrier-accounts", { carrierKey: "self", mode: "manual", name: "Tự giao", warehouseId: k.id });
  }
  const nv = (await api("chu", "GET", "/api/v1/identity/users")).find((x) => x.email === "warehouse@thu.elimaz.invalid");
  await api("chu", "PUT", `/api/v1/identity/staff/${nv.id}/access`, { roleKey: "store_manager", warehouseIds: null, version: nv.version });
  return `${p.variants.length} mã, ${kho.length} kho`;
});

// ===== A. Dựng nền qua màn
await buoc("A", "Chưa có quy tắc, điều khoản thì chưa chọn được chế độ Thử", async () => {
  const p = await trang("chu"); await p.goto("/ctv/cai-dat"); await p.getByRole("radio", { name: /^Thử/u }).click(); await bao(p, /Chưa chọn được chế độ Thử\. Còn thiếu/u); });
await buoc("A", "Tạo quy tắc mặc định 10% rồi duyệt", async () => {
  const p = await trang("chu"); await p.goto("/ctv/cai-dat?tab=quy-tac"); await nut(p, "Tạo quy tắc").click(); await p.locator("#qt-ten").fill("Mặc định 10%"); const pv = p.locator("#qt-pham-vi"); if (!/Mặc định/u.test(await pv.innerText())) { await pv.click(); await p.getByRole("option", { name: /^Mặc định/u }).click(); }
  await p.locator("#qt-ty-le").fill("10"); await bam(p, "Lưu nháp"); await bao(p, "Đã lưu nháp quy tắc"); await nut(p, "Duyệt").click(); await hop(p).waitFor(); await bam(p, "Duyệt"); await bao(p, "Đã duyệt quy tắc");
  const r = (await api("chu", "GET", "/api/v1/affiliate-commission-rules")).items.find((x) => x.scope === "default"); bang(r.rateBp, 1000, "tỷ lệ"); bang(r.status, "approved", "trạng thái"); return "10%, đã duyệt"; });
await buoc("A", "Soạn và phát hành điều khoản", async () => {
  const p = await trang("chu"); await p.goto("/ctv/cai-dat?tab=dieu-khoan"); await nut(p, "Soạn bản mới").click(); const ban = p.locator("#dk-ban"); if ((await ban.inputValue()) === "") await ban.fill("2026-12-28"); await p.locator("#dk-ten").fill("Điều khoản CTV bản thử"); await p.locator("#dk-noi-dung").fill("Nội dung thử, chỉ dùng để nghiệm thu."); await bam(p, "Lưu nháp"); await p.getByText("Điều khoản CTV bản thử").first().waitFor();
  await nut(p, "Phát hành").click(); await hop(p).waitFor(); await bam(p, "Phát hành"); await p.getByText("Đang dùng", { exact: true }).first().waitFor(); });
await buoc("A", "Đổi mốc giữ sang 2.500.000, lưu, rồi đổi lại 3.000.000 trong 30 ngày", async () => {
  const p = await trang("chu"); await p.goto("/ctv/cai-dat"); const o = p.locator("#cd-moc"); await o.waitFor(); bang(await o.inputValue(), "3.000.000", "mốc mặc định"); bang(await p.locator("#cd-moc-ngay").inputValue(), "30", "số ngày mặc định");
  for (const [go, muon] of [["2500000", 2_500_000], ["3000000", 3_000_000]]) { await o.fill(go); await nut(p, "Lưu").click(); await doi(`mốc ${muon}`, async () => (await api("chu", "GET", "/api/v1/affiliate-settings")).buyerHoldAmount === muon, 15); await nut(p, "Lưu").waitFor({ state: "detached" }); }
  return "2.500.000 → 3.000.000"; });
await buoc("A", "Xác nhận thuế sau khi hỏi kế toán", async () => {
  const p = await trang("chu"); await p.goto("/ctv/cai-dat"); await nut(p, "Xác nhận sau khi hỏi kế toán").click(); await p.locator("#cd-ai").fill("kế toán thử"); await p.locator("#cd-ngay").click(); await p.locator("[data-slot=calendar] button:not([disabled])[data-day], [role=gridcell] button:not([disabled])").last().click(); await bam(p, "Xác nhận"); await bao(p, "Đã xác nhận thuế");
  const s = await api("chu", "GET", "/api/v1/affiliate-settings"); bang(s.tax.rateBp, 1000, "thuế"); bang(s.tax.threshold, 5_000_000, "ngưỡng thuế"); dung(s.tax.confirmedAt, "chưa có ngày xác nhận"); });
await buoc("A", "Bật chế độ Thử", async () => {
  const p = await trang("chu"); await p.goto("/ctv/cai-dat"); await p.getByRole("radio", { name: /^Thử/u }).click(); await bam(p, "Chọn Thử"); await nut(p, "Lưu").click(); await bao(p, "Đã lưu cài đặt"); const c = await web("GET", "/affiliate/config"); dung(c.enabled && c.mode === "pilot", JSON.stringify(c)); return "website thấy chương trình đang mở (pilot)"; });

const dangKy = async (ten, hoTen, sdt) => { const t = await web("GET", "/affiliate/terms/current"); await web("POST", "/affiliate/applications", { fullName: hoTen, phone: sdt, termsId: t.id }, `nt-${ten}`); const a = (await api("ql", "GET", `/api/v1/affiliates?q=${encodeURIComponent(hoTen)}`)).items.find((x) => x.fullName === hoTen); CTV[ten] = a.id; };
const duyetCtv = async (ten, ma) => {
  const p = await trang("ql"); await hoSo(p, CTV[ten]); await nut(hop(p), "Xác thực danh tính").click(); await p.getByRole("radio", { name: "Gọi video" }).click(); await p.locator("#ctv-ghi-chu").fill("Đã gọi video, khuôn mặt khớp"); await bam(p, "Lưu"); await bao(p, "Đã xác thực danh tính");
  await hoSo(p, CTV[ten]); await nut(hop(p), "Duyệt").click(); await p.locator("#ctv-ma").fill(ma); await bam(p, "Duyệt"); await bao(p, /Đã duyệt, CTV đã có mã/u); const a = (await chiTiet(CTV[ten])).affiliate; bang(a.status, "active", "trạng thái"); bang(a.code, ma, "mã"); };
const nhapNhanTien = async (vai, ten, cccd, stk, chuTk) => {
  const p = await trang(vai); await hoSo(p, CTV[ten], "nhan-tien"); await hop(p).getByRole("button", { name: /^(Nhập thông tin|Sửa)$/u }).first().click(); await p.locator("#ctv-cccd").fill(cccd); await p.locator("#ctv-ngan-hang").fill("VCB"); await p.getByRole("option").first().click(); await p.locator("#ctv-stk").fill(stk); await p.locator("#ctv-chu-tk").fill(chuTk); await bam(p, "Lưu"); await doi("hồ sơ nhận tiền đã lưu", async () => { const x = (await chiTiet(CTV[ten])).profile; return x.exists && x.idLast4 === cccd.slice(-4) && x.bankLast4 === stk.slice(-4); }, 15); };
const duyetNhanTien = async (vai, ten) => { const p = await trang(vai); await hoSo(p, CTV[ten], "nhan-tien"); await nut(hop(p), "Duyệt thông tin").click(); await bam(p, "Duyệt"); await doi("hồ sơ nhận tiền đã duyệt", async () => (await chiTiet(CTV[ten])).profile.verified, 15); await hoSo(p, CTV[ten], "nhan-tien"); await coChu(p.locator("[data-payout-status]"), "Đã duyệt"); };

await buoc("A", "[API] CTV Mẫu và Thử đăng ký trên website", async () => { await dangKy("mau", "Trần Thị Mẫu", "0900000101"); await dangKy("thu", "Lê Văn Thử", "0900000102"); });
await buoc("A", "Duyệt CTV Mẫu: xác thực danh tính, cấp mã MAU2812", () => duyetCtv("mau", "MAU2812"));
await buoc("A", "Duyệt CTV Thử: xác thực danh tính, cấp mã THU2812", () => duyetCtv("thu", "THU2812"));
await buoc("A", "Nhân viên thêm CTV Tay bằng tay rồi duyệt", async () => {
  const p = await trang("ql"); await p.goto("/ctv"); await nut(p, "Thêm CTV").click(); await p.locator("#ctv-ten").fill("Phạm Thị Tay"); await p.locator("#ctv-sdt").fill("0900000103"); await bam(p, "Lưu"); await bao(p, "Đã thêm CTV"); CTV.tay = (await api("ql", "GET", `/api/v1/affiliates?q=${encodeURIComponent("Phạm Thị Tay")}`)).items[0].id; await duyetCtv("tay", "TAY2812"); });

// ===== C (hồ sơ nhận tiền) và A
await buoc("C", "Giám đốc nhập tài khoản của Mẫu thì không tự duyệt được, cả màn lẫn API", async () => {
  await nhapNhanTien("ql", "mau", "001000000101", "1000000101", "TRAN THI MAU"); const p = await trang("ql"); await hoSo(p, CTV.mau, "nhan-tien"); await nut(hop(p), "Duyệt thông tin").click(); await bam(p, "Duyệt"); await bao(p, /Người nhập không tự duyệt được/u);
  const v = (await chiTiet(CTV.mau)).profile.version; await biTuChoi("tự duyệt", () => api("ql", "POST", `/api/v1/affiliates/${CTV.mau}/payout-profile/verify`, { version: v }), 403, "self_approval"); bang((await chiTiet(CTV.mau)).profile.verified, false, "đã duyệt"); }, /payout-profile\/verify/u);
await buoc("A", "Chủ shop duyệt thông tin nhận tiền của Mẫu", () => duyetNhanTien("chu", "mau"));
await buoc("A", "Quản lý cửa hàng nhập, Giám đốc duyệt thông tin nhận tiền của Thử", async () => { await nhapNhanTien("ch", "thu", "001000000102", "1000000102", "LE VAN THU"); await duyetNhanTien("ql", "thu"); });
await buoc("D", "CTV Tay dùng CCCD của Mẫu: không duyệt được, báo đúng hồ sơ trùng", async () => {
  await nhapNhanTien("ch", "tay", "001000000101", "1000000101", "PHAM THI TAY"); const p = await trang("ql"); await hoSo(p, CTV.tay, "nhan-tien"); await nut(hop(p), "Duyệt thông tin").click(); await bam(p, "Duyệt"); await bao(p, /CCCD này đã dùng ở hồ sơ MAU2812/u); bang((await chiTiet(CTV.tay)).profile.verified, false, "đã duyệt"); }, /payout-profile\/verify/u);
await buoc("D", "CTV Tay sửa CCCD, vẫn chung tài khoản ngân hàng với Mẫu: chỉ cảnh báo, duyệt được", async () => {
  await nhapNhanTien("ch", "tay", "001000000103", "1000000101", "PHAM THI TAY"); const p = await trang("ql"); await hoSo(p, CTV.tay, "nhan-tien"); await bao(p, "Tài khoản này đang dùng ở hồ sơ khác"); await coChu(hop(p), "MAU2812"); await duyetNhanTien("ql", "tay"); });

// ===== B. Đơn website qua mã CTV
const MAU = { typedCode: "MAU2812" }, THU = { typedCode: "THU2812" };
await buoc("B", "Mẫu tự mua qua mã mình 600.000: không tính", async () => { const o = await datDon({ sdt: "0900000101", ten: "Trần Thị Mẫu", duong: NHA, hang: "G600", ref: MAU, tk: "nt-mau" }); const g = await duocGhi(o.id); bang(`${g.reviewStatus}/${g.reviewReason}`, "rejected/self_purchase", "kết quả"); bang(g.commission, 0, "hoa hồng"); return "0đ"; });
await buoc("B", "Thử mua 879.000 qua mã của Mẫu bằng SĐT của Thử: không tính", async () => { const o = await datDon({ sdt: "0900000102", ten: "Lê Văn Thử", duong: "31 Đường Nghiệm Thu", hang: "QUAN-S", ref: MAU }); const g = await duocGhi(o.id); bang(`${g.reviewStatus}/${g.reviewReason}`, "rejected/buyer_is_affiliate", "kết quả"); bang(g.commission, 0, "hoa hồng"); return "0đ"; });
await buoc("B", "Mẹ của Mẫu mua 600.000, SĐT của mẹ, giao cùng nhà: tính 60.000", async () => { D.me = await datDon({ sdt: "0900000201", ten: "Mẹ Mẫu", duong: NHA, hang: "G600", ref: MAU }); const g = await duocGhi(D.me.id); bang(g.reviewStatus, "ok", "kết quả"); bang(g.commission, 60_000, "hoa hồng"); return "60.000đ"; });
await buoc("B", "Một khách mua 4 lần 500.000 qua Mẫu, lần đầu từ link: tính hết 200.000", async () => {
  D.khach = []; let tong = 0; const clickId = randomUUID(); const c = await web("POST", "/affiliate/clicks", { clickId, code: "MAU2812", landingPath: "/", sessionKeyHash: createHash("sha256").update("nt").digest("hex"), userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36", occurredAt: new Date().toISOString() }); dung(c.valid && c.counted, JSON.stringify(c));
  for (let i = 0; i < 4; i += 1) { const o = await datDon({ sdt: "0900000202", ten: "Khách Quen", duong: "7 Đường Khách Quen", hang: "G500", ref: i === 0 ? { linkCode: "MAU2812", clickId } : MAU }); const g = await duocGhi(o.id); bang(g.reviewStatus, "ok", `đơn ${i + 1}`); if (i === 0) bang(g.sourceType, "link", "nguồn đơn đầu"); tong += g.commission; D.khach.push(o); } bang(tong, 200_000, "tổng hoa hồng"); return "4 đơn, 200.000đ"; });
await buoc("B", "Khách An mua 500.000 qua Mẫu rồi mới đăng ký và được duyệt CTV: đơn cũ vẫn tính 50.000", async () => {
  D.an = await datDon({ sdt: "0900000203", ten: "Ngô Thị An", duong: "9 Đường Của An", hang: "G500", ref: MAU }); bang((await duocGhi(D.an.id)).commission, 50_000, "trước khi làm CTV"); await dangKy("an", "Ngô Thị An", "0900000203"); await duyetCtv("an", "AN2812"); return "xem lại sau lượt duyệt hoa hồng ở mục E"; });
await buoc("B", "An đã là CTV, mua tiếp 500.000 qua Mẫu: không tính", async () => { const o = await datDon({ sdt: "0900000203", ten: "Ngô Thị An", duong: "9 Đường Của An", hang: "G500", ref: MAU }); const g = await duocGhi(o.id); bang(`${g.reviewStatus}/${g.reviewReason}`, "rejected/buyer_is_affiliate", "kết quả"); });
await buoc("B", "Hai khách, mỗi người một đơn 5.000.000 qua Mẫu: đều bị giữ", async () => { for (const [k, sdt, d] of [["lon", "0900000204", "11 Đường Đơn Lớn"], ["nghi", "0900000205", "13 Đường Đơn Nghi"]]) { D[k] = await datDon({ sdt, ten: k === "lon" ? "Khách Lớn" : "Khách Nghi", duong: d, hang: "G5TR", ref: MAU }); const g = await duocGhi(D[k].id); bang(`${g.reviewStatus}/${g.reviewReason}`, "held/buyer_total", "kết quả"); } });
await buoc("C", "Giám đốc thấy đơn bị giữ nhưng không có nút Cho tính; API trả 403", async () => {
  const p = await trang("ql"); await p.goto("/ctv/so?muc=can-xem"); const r = canXem(p, D.lon.ma); await r.waitFor(); bang(await r.getByRole("button", { name: "Cho tính" }).count(), 0, "số nút Cho tính"); bang(await r.getByRole("button", { name: "Không tính" }).count(), 1, "số nút Không tính"); const g = await ghiNhan(D.lon.id); await biTuChoi("cho tính", () => api("ql", "POST", `/api/v1/affiliate-attributions/${g.id}/review`, { version: g.version, release: true }), 403); });
await buoc("B", "Chủ shop xem các đơn cùng người nhận rồi Cho tính đơn 5.000.000: tính 500.000", async () => {
  const p = await trang("chu"); await p.goto("/ctv/so?muc=can-xem"); const r = canXem(p, D.lon.ma); await r.waitFor(); await nut(r, "Xem các đơn cùng người nhận").click(); await r.getByText(/Người nhận này đã mua/u).waitFor(); await p.screenshot({ path: `${OUT}/cung-nguoi-nhan.png` }); await coChu(r, /Người nhận này đã mua 5\.000\.000 ?đ qua CTV này trong 30 ngày\. Mốc giữ là 3\.000\.000 ?đ/u);
  await nut(r, "Cho tính").click(); await bam(p, "Cho tính"); await bao(p, "Đã cho tính"); const g = await ghiNhan(D.lon.id); bang(g.reviewStatus, "ok", "kết quả"); bang(g.commission, 500_000, "hoa hồng"); return "500.000đ"; });
await buoc("B", "Giám đốc bấm Không tính đơn 5.000.000 còn lại: 0đ", async () => {
  const p = await trang("ql"); await p.goto("/ctv/so?muc=can-xem"); const r = canXem(p, D.nghi.ma); await nut(r, "Không tính").click(); await p.locator("#ctv-ly-do-khong-tinh").fill("Gọi người mua, không có ai mua hàng"); await bam(p, "Không tính"); await bao(p, "Đã ghi không tính"); const g = await ghiNhan(D.nghi.id); bang(`${g.reviewStatus}/${g.reviewReason}`, "rejected/manual", "kết quả"); bang(g.commission, 0, "hoa hồng"); });
await buoc("B", "50 quần 879.000 qua Thử, 50 SĐT, giao cùng nhà: 3 đơn đầu tính 263.700, từ đơn 4 giữ", async () => {
  D.quan = []; for (let i = 0; i < 50; i += 1) D.quan.push(await datDon({ sdt: `09000003${String(i).padStart(2, "0")}`, ten: `Người mua ${i + 1}`, duong: "50 Đường Cùng Nhà", hang: "QUAN-S", ref: THU }));
  const kq = []; for (const o of D.quan) kq.push(await duocGhi(o.id)); const dau = kq.slice(0, 3); dung(dau.every((g) => g.reviewStatus === "ok"), `3 đơn đầu: ${dau.map((g) => g.reviewStatus)}`); bang(dau.reduce((s, g) => s + g.commission, 0), 263_700, "hoa hồng 3 đơn đầu"); const giu = kq.slice(3).filter((g) => g.reviewStatus === "held" && g.reviewReason === "buyer_total").length; bang(giu, 47, "số đơn giữ"); return "263.700đ, giữ 47 đơn"; });
await buoc("B", "CTV chỉ thấy đang kiểm tra hay không tính, không thấy vì sao", async () => { const x = (await web("GET", "/affiliate/me/orders?limit=50", undefined, "nt-mau")).items; const d = {}; for (const o of x) { d[o.state] = (d[o.state] ?? 0) + 1; dung(o.reason === "" || o.reason === "not_counted", `lộ lý do ${o.reason}`); } bang(d.not_counted, 4, "đơn không tính"); return JSON.stringify(d); });
await buoc("B", "[API] Đơn của An và của Tay để thử dồn kỳ và bị chặn", async () => { D.anban = await datDon({ sdt: "0900000206", ten: "Khách Của An", duong: "15 Đường Một", hang: "G1TR", ref: { typedCode: "AN2812" } }); D.tayban = await datDon({ sdt: "0900000207", ten: "Khách Của Tay", duong: "17 Đường Hai", hang: "G2TR5", ref: { typedCode: "TAY2812" } }); bang((await duocGhi(D.anban.id)).commission, 100_000, "An"); bang((await duocGhi(D.tayban.id)).commission, 250_000, "Tay"); });

// ===== C. Người thứ hai
await buoc("C", "Quản lý cửa hàng gắn Thử vào đơn của chị Lan: chỉ ra đề nghị, Thử vẫn 0đ ở đơn này", async () => {
  D.lan = await datDon({ sdt: "0900000208", ten: "Chị Lan", duong: "19 Đường Chị Lan", hang: "G700" }); const p = await trang("ch"); await hoSo(p, CTV.thu); await thaoTac(p, "Gắn vào đơn"); await p.locator("#ctv-don").fill(D.lan.ma); await p.getByRole("option").filter({ hasText: D.lan.ma }).first().click(); await p.locator("#ctv-ly-do-gan").fill("Khách quên nhập mã, CTV gửi ảnh chat"); await bam(p, "Gửi duyệt"); await bao(p, /Đã gửi duyệt/u);
  bang(await ghiNhan(D.lan.id), null, "ghi nhận trước khi duyệt"); D.dnGan = (await api("ql", "GET", "/api/v1/affiliate-change-requests?status=open&kind=attribution")).items[0]; }, /^404 GET .*by-order/u);
await buoc("C", "Người đề nghị thấy Chờ người khác duyệt, không có nút Duyệt; API không cho tự duyệt", async () => {
  const p = await trang("ch"); await p.goto("/ctv/so?muc=can-xem"); const r = deNghi(p, D.lan.ma); await r.getByText("Chờ người khác duyệt").waitFor(); bang(await r.getByRole("button", { name: "Duyệt" }).count(), 0, "số nút Duyệt"); await biTuChoi("tự duyệt gắn", () => api("ch", "POST", `/api/v1/affiliate-change-requests/${D.dnGan.id}/decide`, { decision: "approve", version: D.dnGan.version }), 403); });
await buoc("C", "Chủ shop duyệt đề nghị gắn: đơn chị Lan tính cho Thử 70.000", async () => {
  const p = await trang("chu"); await p.goto("/ctv/so?muc=can-xem"); const r = deNghi(p, D.lan.ma); await nut(r, "Duyệt").click(); await bam(p, "Duyệt"); await bao(p, "Đã duyệt đề nghị"); const g = await ghiNhan(D.lan.id); bang(g.sourceType, "staff", "nguồn"); bang(g.affiliateCode, "THU2812", "CTV"); bang(g.commission, 70_000, "hoa hồng"); return "70.000đ"; });
await buoc("C", "Quản lý cửa hàng cộng 100.000 cho Thử: chỉ ra đề nghị, số dư chưa đổi", async () => {
  const t = await soDu(CTV.thu); const p = await trang("ch"); await hoSo(p, CTV.thu); await thaoTac(p, "Điều chỉnh số dư"); await p.getByRole("radio", { name: "Cộng thêm" }).click(); await p.locator("#ctv-tien").fill("100000"); await p.locator("#ctv-ly-do-tien").fill("Thưởng đợt Noel theo bảng"); await bam(p, "Gửi duyệt"); await bao(p, /Đã gửi duyệt/u); const s = await soDu(CTV.thu); bang(s.approved, t.approved, "số dư được duyệt"); bang(s.approved, 0, "số dư được duyệt"); });
await buoc("C", "Giám đốc duyệt: 100.000 vào sổ của Thử", async () => {
  const p = await trang("ql"); await p.goto("/ctv/so?muc=can-xem"); const r = deNghi(p, "Thưởng đợt Noel theo bảng"); await nut(r, "Duyệt").click(); await bam(p, "Duyệt"); await bao(p, "Đã duyệt đề nghị"); bang((await soDu(CTV.thu)).approved, 100_000, "số dư được duyệt"); return "0 → 100.000đ"; });
await buoc("C", "[API] Giám đốc cộng tiền rồi tự duyệt: máy chủ từ chối self_approval; tự hủy được", async () => { const r = await api("ql", "POST", "/api/v1/affiliate-change-requests", { kind: "adjustment", affiliateId: CTV.thu, amount: 90_000, reason: "Thử tự duyệt đề nghị của mình" }); await biTuChoi("tự duyệt cộng tiền", () => api("ql", "POST", `/api/v1/affiliate-change-requests/${r.id}/decide`, { decision: "approve", version: r.version }), 403, "self_approval"); await api("ql", "POST", `/api/v1/affiliate-change-requests/${r.id}/cancel`, { version: r.version }); bang((await soDu(CTV.thu)).approved, 100_000, "số dư"); });
await buoc("C", "Quản lý cửa hàng đề nghị cộng 80.000, Chủ shop bấm Từ chối: số dư không đổi", async () => {
  await api("ch", "POST", "/api/v1/affiliate-change-requests", { kind: "adjustment", affiliateId: CTV.thu, amount: 80_000, reason: "Đề nghị để Chủ shop từ chối" }); const p = await trang("chu"); await p.goto("/ctv/so?muc=can-xem"); const r = deNghi(p, "Đề nghị để Chủ shop từ chối"); await nut(r, "Từ chối").click(); await p.locator("#ctv-ly-do-tu-choi").fill("Không có trong bảng thưởng"); await bam(p, "Từ chối"); await bao(p, "Đã từ chối đề nghị"); bang((await soDu(CTV.thu)).approved, 100_000, "số dư được duyệt"); return "vẫn 100.000đ"; });
await buoc("C", "Chủ shop cộng 5.000.000 cho Mẫu: có hiệu lực ngay", async () => {
  const p = await trang("chu"); await hoSo(p, CTV.mau); await thaoTac(p, "Điều chỉnh số dư"); await p.getByRole("radio", { name: "Cộng thêm" }).click(); await p.locator("#ctv-tien").fill("5000000"); await p.locator("#ctv-ly-do-tien").fill("Thưởng doanh số để thử thuế"); await bam(p, "Lưu"); await bao(p, "Đã điều chỉnh số dư"); bang((await soDu(CTV.mau)).approved, 5_000_000, "số dư được duyệt"); });
await buoc("C", "Nhân viên bán hàng: không có menu CTV, mở thẳng thì không xem được, API trả 403", async () => {
  const p = await trang("nv"); await p.goto("/don?ky=all"); await nghi(2500); bang(await p.locator('a[href^="/ctv"]').count(), 0, "số link CTV"); await p.goto("/ctv"); await nghi(2500); const s = so(await p.locator("body").innerText()); dung(!s.includes("MAU2812") && !s.includes("Thêm CTV"), "nhân viên vẫn thấy CTV"); dung(/không có quyền|chưa có quyền/iu.test(s), `không thấy câu báo quyền: ${s.slice(0, 300)}`);
  for (const [m, d, b] of [["GET", "/affiliates"], ["GET", "/affiliate-payout-runs"], ["GET", "/affiliate-settings"], ["POST", "/affiliate-change-requests", { kind: "adjustment", affiliateId: CTV.thu, amount: 10_000, reason: "Nhân viên thử cộng tiền" }], ["POST", "/affiliate-payout-runs", { period: "2026-11", kind: "trial" }]]) await biTuChoi(`${m} ${d}`, () => api("nv", m, `/api/v1${d}`, b), 403); return "5 đường API đều 403"; }, /^403 GET/u);

// ===== E. Giao hàng, chờ, duyệt
await buoc("E", "[API] Giao xong 13 đơn; hoa hồng sang Chờ duyệt, chưa được duyệt", async () => {
  for (const o of [D.me, ...D.khach, D.an, D.lon, ...D.quan.slice(0, 3), D.lan, D.anban, D.tayban]) await giao(o.id);
  const a = await soCho(CTV.mau, { pending: 810_000, approved: 5_000_000 }, "Mẫu"); const b = await soCho(CTV.thu, { pending: 333_700, approved: 100_000 }, "Thử"); return `Mẫu chờ ${tien(a.pending)}, Thử chờ ${tien(b.pending)}`; });

// ===== F (phần đơn giữ, đơn không tính): giao rồi đổi hàng
const doiHang = async (o, sku) => { const d = await don(o.id); const r = await api("chu", "POST", `/api/v1/orders/${o.id}/returns`, { kind: "exchange", lines: [{ orderItemId: d.items[0].id, qty: 1 }], replacement: { items: [{ variantId: H[sku].id, qty: 1 }] } }); return r.replacementOrderId; };
await buoc("F", "[API] Đơn đang giữ của Thử đem đổi size: đơn đổi cũng giữ, theo đơn gốc", async () => { const goc = D.quan[3]; await giao(goc.id); const moi = await doiHang(goc, "QUAN-M"); const g = await duocGhi(moi); bang(g.sourceType, "exchange", "nguồn"); bang(g.affiliateCode, "THU2812", "CTV"); bang(g.reviewStatus, "held", "kết quả"); D.doiGiu = { id: moi, ma: g.orderCode }; const p = await trang("chu"); await p.goto("/ctv/so?muc=can-xem"); await canXem(p, g.orderCode).waitFor(); return `${goc.ma} → ${g.orderCode}, held`; });
await buoc("F", "Cho tính thẳng đơn đổi thì bị chặn: phải xử lý ở đơn gốc", async () => { const p = await trang("chu"); await p.goto("/ctv/so?muc=can-xem"); const r = canXem(p, D.doiGiu.ma); await nut(r, "Cho tính").click(); await bam(p, "Cho tính"); await bao(p, /xử lý ở đơn gốc/u); bang((await ghiNhan(D.doiGiu.id)).reviewStatus, "held", "đơn đổi"); }, /review$/u);
await buoc("F", "[API] Đơn đã Không tính đem đổi hàng: đơn đổi cũng không tính", async () => { await giao(D.nghi.id); const moi = await doiHang(D.nghi, "G5TR"); await nghi(6000); const g = await ghiNhan(moi); dung(g === null || g.reviewStatus === "rejected", `đơn đổi ${g?.reviewStatus}`); return g === null ? "đơn đổi không gắn CTV" : "rejected"; });

// ===== G. Chụp màn chính
const chupMan = async (vai, rong, opt) => {
  const p = (chup = await mo(vai, opt, `chup-${rong}`)); const man = [["danh-sach", "/ctv"], ["ho-so", `/ctv?ctv=${CTV.mau}`], ["ho-so-don", `/ctv?ctv=${CTV.mau}&the=don`], ["ho-so-so-du", `/ctv?ctv=${CTV.mau}&the=so`], ["ho-so-nhan-tien", `/ctv?ctv=${CTV.mau}&the=nhan-tien`], ["so-hoa-hong", "/ctv/so"], ["can-xem", "/ctv/so?muc=can-xem"], ["ky-chi", "/ctv/ky-chi"], ...(D.ky ? [["ky-chi-chi-tiet", `/ctv/ky-chi?ky=${D.ky}`]] : []), ["cai-dat", "/ctv/cai-dat"], ["cai-dat-quy-tac", "/ctv/cai-dat?tab=quy-tac"], ["cai-dat-dieu-khoan", "/ctv/cai-dat?tab=dieu-khoan"], ["cai-dat-doi-soat", "/ctv/cai-dat?tab=doi-soat"]];
  const tran = []; for (const [ten, d] of man) { await p.goto(d); await nghi(1800); await p.screenshot({ path: `${OUT}/man-${ten}-${rong}.png` }); await khongTran(p, ten).catch((e) => tran.push(e.message)); } dung(tran.length === 0, tran.join("; ")); return `${man.length} màn, không cuộn ngang, không lỗi console`; };

// ===== Qua 14 ngày chờ
await buoc("E", "Vặn đồng hồ tới 15 ngày: hoa hồng qua hạn tự được duyệt, đơn giữ không được duyệt", async () => {
  const luc = await doiGio(15); const a = await soCho(CTV.mau, { pending: 0, approved: 5_810_000 }, "Mẫu", 180); const b = await soCho(CTV.thu, { approved: 433_700 }, "Thử"); await soCho(CTV.an, { approved: 100_000 }, "An"); await soCho(CTV.tay, { approved: 250_000 }, "Tay"); return `${luc}: Mẫu ${tien(a.approved)}, Thử ${tien(b.approved)} (còn chờ ${tien(b.pending)}), An 100.000, Tay 250.000`; });
await buoc("B", "Đơn An mua trước khi làm CTV vẫn được duyệt 50.000", async () => { const g = await ghiNhan(D.an.id); bang(g.reviewStatus, "ok", "kết quả"); bang(g.commission, 50_000, "hoa hồng"); });
await buoc("E", "Tháng chưa hết thì không lập được kỳ", async () => { const ky = new Date().toISOString().slice(0, 7); await biTuChoi("lập kỳ tháng này", () => api("kt", "POST", "/api/v1/affiliate-payout-runs", { period: ky, kind: "trial" }), 422); D.period = ky; return ky; });

// ===== Kỳ chi
const lapKy = async (vai, loai) => { const p = await trang(vai); await p.goto("/ctv/ky-chi"); await nut(p, "Lập kỳ").click(); await hop(p).waitFor(); await p.getByRole("radio", { name: loai, exact: true }).click(); await bam(p, "Lập kỳ"); await bao(p, /^Đã lập kỳ/u); const r = (await api("ql", "GET", "/api/v1/affiliate-payout-runs")).items.find((x) => x.kind === (loai === "Thử" ? "trial" : "real")); D.ky = r.id; return api("ql", "GET", `/api/v1/affiliate-payout-runs/${r.id}`); };
const kiemKy = (d) => {
  const k = Object.fromEntries(d.payouts.map((x) => [x.affiliateCode, x])); const m = k.MAU2812, t = k.THU2812; bang(d.run.period, D.period, "tháng");
  bang(`${m.gross}/${m.taxWithheld}/${m.net}`, "5810000/581000/5229000", "Mẫu tổng/thuế/thực nhận"); bang(`${t.gross}/${t.taxWithheld}/${t.net}`, "433700/0/433700", "Thử tổng/thuế/thực nhận");
  bang(`${m.orderCount}/${m.recipientCount}/${m.staffAssignedCount}/${m.releasedCount}`, "7/4/0/1", "Mẫu bốn số soát"); bang(`${t.orderCount}/${t.recipientCount}/${t.staffAssignedCount}/${t.releasedCount}`, "4/2/1/1", "Thử bốn số soát");
  bang(k.AN2812.status, "carried", "An dưới 200.000"); bang(k.TAY2812.status, "blocked", "Tay chưa chấp nhận điều khoản"); dung(k.TAY2812.blockedReasons.includes("terms_not_accepted"), k.TAY2812.blockedReasons.join()); bang(d.run.netTotal, 5_662_700, "tổng thực nhận"); return "Mẫu 5.810.000 − thuế 581.000 = 5.229.000; Thử 433.700; tổng 5.662.700; An dồn kỳ sau; Tay bị chặn"; };
await buoc("E", "Vặn đồng hồ sang tháng sau; Kế toán lập kỳ thử qua màn, số tiền và bốn số soát đúng", async () => { const luc = await doiGio(21); const d = await lapKy("kt", "Thử"); const kq = kiemKy(d); const p = chup; await hop(p).getByText("MAU2812").first().waitFor(); const s = await coChu(hop(p), "7 đơn, 4 người nhận"); dung(s.includes("4 đơn, 2 người nhận") && s.includes("1 đơn gắn tay") && s.includes("1 đơn từng giữ") && /5\.229\.000/u.test(s) && /581\.000/u.test(s), `màn thiếu số: ${s.slice(0, 600)}`); return `${luc}: ${kq}`; });
await buoc("E", "Chưa đối soát thử xong thì không lập được kỳ thật", async () => { await biTuChoi("kỳ thật", () => api("kt", "POST", "/api/v1/affiliate-payout-runs", { period: D.period, kind: "real" }), 422); });
await buoc("E", "Giám đốc bấm Đối soát thử xong", async () => { const p = await trang("ql"); await p.goto(`/ctv/ky-chi?ky=${D.ky}`); await bam(p, "Đối soát thử xong"); await p.locator("#ky-ket-qua").fill("Khớp với bảng tính tay của kế toán"); await bam(p, "Đối soát thử xong"); await bao(p, "Đã ghi đối soát thử xong"); });
await buoc("E", "Giám đốc lập kỳ thật thì không tự duyệt được, cả màn lẫn API", async () => { const d = await lapKy("ql", "Thật"); const kq = kiemKy(d); const p = chup; await bao(p, /Chưa duyệt được/u); dung(await nut(hop(p), "Duyệt").isDisabled(), "nút Duyệt còn bấm được"); await biTuChoi("tự duyệt kỳ", () => api("ql", "POST", `/api/v1/affiliate-payout-runs/${D.ky}/approve`, { version: d.run.version }), 403, "self_approval"); return kq; });
await buoc("E", "Kế toán không có quyền duyệt kỳ: API 403", async () => { const d = await api("ql", "GET", `/api/v1/affiliate-payout-runs/${D.ky}`); await biTuChoi("kế toán duyệt", () => api("kt", "POST", `/api/v1/affiliate-payout-runs/${D.ky}/approve`, { version: d.run.version }), 403); });
await buoc("E", "Chủ shop (người thứ hai) duyệt kỳ", async () => { const p = await trang("chu"); await p.goto(`/ctv/ky-chi?ky=${D.ky}`); await bam(p, "Duyệt"); await nghi(400); await bam(p, "Duyệt"); await bao(p, "Đã duyệt kỳ"); bang((await api("ql", "GET", `/api/v1/affiliate-payout-runs/${D.ky}`)).run.status, "approved", "trạng thái kỳ"); });
await buoc("E", "Tải Excel bảng chuyển khoản: đủ hai người, đúng số thực nhận", async () => {
  const p = await trang("ql"); await p.goto(`/ctv/ky-chi?ky=${D.ky}`); await bam(p, "Xuất bảng chuyển khoản"); const cho = p.waitForEvent("download"); await bam(p, "Tải tệp Excel"); const f = await cho; const noi = "/tmp/nt-ky-chi.xlsx"; await f.saveAs(noi); await bao(p, "Đã tải bảng chuyển khoản"); const x = execFileSync("unzip", ["-p", noi, "xl/worksheets/*", "xl/sharedStrings.xml"], { encoding: "utf8", maxBuffer: 1e8 }).toString(); for (const s of ["5229000", "433700", "581000", "MAU2812", "THU2812"]) dung(x.includes(s), `tệp thiếu ${s}`); dung(!x.includes("TAY2812"), "tệp có người bị chặn"); return f.suggestedFilename(); });
await buoc("E", "Ghi đã trả hai khoản, kỳ đóng; số dư và thuế đúng", async () => {
  const p = await trang("ql"); await p.goto(`/ctv/ky-chi?ky=${D.ky}`); for (const [i, ma] of ["MAU2812", "THU2812"].entries()) { await nut(hop(p), `Ghi đã trả ${ma}`).click(); await p.locator("#ky-ma-giao-dich").fill(`NTFT00${i + 1}`); await bam(p, "Ghi đã trả"); await doi(`${ma} đã trả`, async () => (await api("ql", "GET", `/api/v1/affiliate-payout-runs/${D.ky}`)).payouts.find((x) => x.affiliateCode === ma).status === "paid", 15); await nghi(1500); }
  bang((await api("ql", "GET", `/api/v1/affiliate-payout-runs/${D.ky}`)).run.status, "closed", "kỳ"); const m = await soDu(CTV.mau), t = await soDu(CTV.thu); bang(`${m.approved}/${m.paid}/${m.taxWithheld}`, "0/5229000/581000", "Mẫu còn/đã trả/thuế"); bang(`${t.approved}/${t.paid}/${t.taxWithheld}`, "0/433700/0", "Thử còn/đã trả/thuế"); bang((await soDu(CTV.an)).approved, 100_000, "An còn"); return "Mẫu đã trả 5.229.000, thuế 581.000, còn 0; Thử đã trả 433.700, còn 0; An còn 100.000"; });
await buoc("E", "CTV Mẫu thấy khoản đã trả trên website", async () => { const x = (await web("GET", "/affiliate/me/payouts", undefined, "nt-mau")).items; bang(x.length, 1, "số khoản"); bang(`${x[0].net}/${x[0].status}`, "5229000/paid", "khoản"); });
await buoc("A", "Đủ kỳ thử và xác nhận thuế: chuyển sang chế độ Mở", async () => { const p = await trang("chu"); await p.goto("/ctv/cai-dat"); await p.getByRole("radio", { name: /^Mở/u }).click(); await bam(p, "Chọn Mở"); await nut(p, "Lưu").click(); await bao(p, "Đã lưu cài đặt"); bang((await api("chu", "GET", "/api/v1/affiliate-settings")).mode, "on", "chế độ"); });

// ===== Trả hàng sau khi đã trả hoa hồng
const phieuTra = async (vai, id) => { const p = await trang(vai); await p.goto(`/don?ky=all&don=${id}`); await hop(p).getByRole("button", { name: /^Thao tác/u }).first().click(); await p.getByRole("menuitem", { name: "Tạo phiếu trả hàng", exact: true }).click(); await bam(p, "Tạo phiếu"); await hop(p).getByRole("checkbox").first().click(); await bam(p, "Lưu phiếu trả"); return p; };
await buoc("Nền", "[API] Chủ shop cấp riêng cho nhân viên bán hàng quyền xem đơn và lập phiếu trả (mặc định chỉ Chủ shop có)", async () => {
  const u = (await api("chu", "GET", "/api/v1/identity/users")).find((x) => x.email === "sale@thu.elimaz.invalid"); const q = await api("chu", "GET", `/api/v1/identity/staff/${u.id}/permissions`); const f = readFileSync(process.env.DONG_QUYEN, "utf8").split("\n").map((d) => d.split("\t")); const dong = (k) => f.find((d) => d[4] === "ready" && (d[5] ?? "").split(/[ ,|]+/u).includes(k))[0];
  await api("chu", "PUT", `/api/v1/identity/staff/${u.id}/permissions`, { ticked: [...new Set([...q.role, dong("order.read"), dong("order.return"), dong("order.return.read")])], version: q.version }); if (phien.nv) { await phien.nv.browser.close(); delete phien.nv; } });
await buoc("E", "Nhân viên bán hàng lập phiếu trả đơn đã trả 500.000 hoa hồng: bị chặn, có câu nói rõ", async () => { const p = await phieuTra("nv", D.lon.id); await bao(p, /Đơn này đã trả 500\.000 ?đ hoa hồng\. Chỉ Chủ shop lập được phiếu hoàn tiền\./u); const d = await don(D.lon.id); const b = await biTuChoi("lập phiếu", () => api("nv", "POST", `/api/v1/orders/${D.lon.id}/returns`, { kind: "customer_return", lines: [{ orderItemId: d.items[0].id, qty: 1 }] }), 409, "affiliate_commission_paid"); bang(b.paidCommissionAmount, 500_000, "số đã trả"); }, /^409 POST/u);
await buoc("E", "Chủ shop lập phiếu trả và nhận hàng: sổ của Mẫu trừ 500.000", async () => {
  const p = await phieuTra("chu", D.lon.id); await bao(p, /^Đã lưu phiếu trả /u); const r = (await api("chu", "GET", `/api/v1/returns?orderId=${D.lon.id}`)).items.find((x) => x.kind === "customer_return");
  await p.goto("/don/tra-hang"); await p.getByRole("button", { name: `Thao tác phiếu ${r.code}` }).click(); await p.getByRole("menuitem", { name: "Nhận hàng" }).click(); await bam(p, "Lưu"); await soCho(CTV.mau, { approved: -500_000 }, "Mẫu"); await hoSo(p, CTV.mau, "so"); await hop(p).getByText(/Thu hồi/u).first().waitFor(); const s = await coChu(hop(p), /Thu hồi · Hoàn hàng/u); dung(s.includes("500.000") && s.includes(D.lon.ma), "sổ thiếu số tiền hoặc mã đơn"); return "0 → −500.000đ, dòng Thu hồi · Hoàn hàng"; });
await buoc("F", "Chủ shop Cho tính đơn gốc đang giữ, rồi đơn đổi của nó cũng tính được", async () => {
  const p = await trang("chu"); const cho = async () => { const g = await ghiNhan(D.quan[3].id); return [`/api/v1/affiliate-attributions/${g.id}/review`, { version: g.version, release: true, reason: "Đã gọi, người mua thật" }]; };
  let lan1 = "được ngay"; try { await api("chu", "POST", ...(await cho())); } catch (e) { if (e.body?.error !== "version_conflict") throw e; lan1 = "lần đầu 409 vì tổng tiền đã đổi, đọc lại rồi bấm lần hai được"; await api("chu", "POST", ...(await cho())); } bang((await ghiNhan(D.quan[3].id)).reviewStatus, "ok", "đơn gốc"); const sau = (await ghiNhan(D.doiGiu.id)).reviewStatus;
  if (sau === "held") { await p.goto("/ctv/so?muc=can-xem"); await nut(canXem(p, D.doiGiu.ma), "Cho tính").click(); await bam(p, "Cho tính"); await bao(p, "Đã cho tính"); } const g = await ghiNhan(D.doiGiu.id); bang(g.reviewStatus, "ok", "đơn đổi"); bang(g.commission, 87_900, "hoa hồng đơn đổi"); return `${lan1}; sau khi Cho tính đơn gốc, đơn đổi là ${sau}; sau cùng ok`; });
await buoc("F", "[API] Đơn đang được tính đem đổi size: đơn đổi vẫn tính cho Thử 87.900", async () => { const moi = await doiHang(D.quan[0], "QUAN-M"); const g = await duocGhi(moi); bang(`${g.sourceType}/${g.affiliateCode}/${g.reviewStatus}`, "exchange/THU2812/ok", "đơn đổi"); bang(g.commission, 87_900, "hoa hồng"); return g.orderCode; });
await buoc("F", "[API] Kho nhận món cũ của đơn đổi: Thử bị trừ đúng 87.900 của đơn gốc đã trả, không hưởng hai lần", async () => {
  const r = (await api("chu", "GET", `/api/v1/returns?orderId=${D.quan[0].id}`)).items.find((x) => x.kind === "exchange"); const t = await soDu(CTV.thu); const d = await don(D.quan[0].id); await api("chu", "POST", `/api/v1/returns/${r.id}/receive`, { version: r.version, lines: [{ orderItemId: d.items[0].id, condition: "sellable", sellable: 1, damaged: 0, missing: 0 }] });
  const b = await soCho(CTV.thu, { approved: t.approved - 87_900 }, "Thử"); bang(b.approved, -87_900, "được duyệt"); bang(b.estimated, 48 * 87_900, "dự kiến (46 đơn giữ chưa giao + 2 đơn đổi)"); return `được duyệt ${tien(b.approved)}, dự kiến ${tien(b.estimated)}`; });
await buoc("E", "Bấm Đối soát ở Cài đặt: sổ khớp, kỳ chi không bị khóa", async () => { const p = await trang("chu"); await p.goto("/ctv/cai-dat?tab=doi-soat"); await p.getByRole("button", { name: /^Đối soát/u }).first().click(); const r = await doi("có lần đối soát mới", async () => (await api("chu", "GET", "/api/v1/affiliate-reconcile-runs")).items?.[0], 60); await nghi(1500); bang((await api("chu", "GET", "/api/v1/affiliate-settings")).payoutsLocked, false, "khóa kỳ chi"); dung((r.findings ?? []).length === 0, `lệch ${JSON.stringify(r.findings)}`); });
await buoc("G", "Màn chính ở 1512", () => chupMan("chu", 1512, { viewport: { width: 1512, height: 900 } }));
await buoc("G", "Màn chính ở 375", () => chupMan("chu", 375, { ...devices["Pixel 7"], viewport: { width: 375, height: 812 } }));

await dongHet();
console.log("--- Theo mục"); for (const m of ["Nền", "A", "B", "C", "D", "E", "F", "G"]) { const x = ketQua.filter((k) => k.muc === m); console.log(`${m}: ${x.filter((k) => k.dat).length}/${x.length} đạt`); }
console.log(hong ? `CÒN ${hong}/${n} BƯỚC HỎNG` : `ĐẠT HẾT ${n} BƯỚC`);
execSync("sudo date -s '-36 days'", { stdio: "ignore" });
process.exit(hong ? 1 : 0);
