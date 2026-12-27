// TẠM (nhánh ci/nghiem-thu-don-2712, không gộp): bấm thử trọn luồng Đơn hàng trên trình duyệt. Khung chép từ nhánh nghiệm thu Coupon.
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
  const nhip = async () => { while (!GIA && goi.filter((t) => t > Date.now() - 60000).length > 150) await new Promise((x) => setTimeout(x, 1000)); };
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
const hop = (page) => page.getByRole("dialog").last();

const HANG = process.env.HANG ?? "http://127.0.0.1:4194";
const ky = String(Date.now()).slice(-6);
const nghi = (ms) => new Promise((r) => setTimeout(r, ms));
const thongBao = (page, re) => page.getByText(re).first().waitFor();
const khongTran = async (page) => { const r = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]); dung(r[0] <= r[1], `trang cuộn ngang ${r[0]}/${r[1]}`); };
const chu = async (page) => so(await hop(page).innerText());
const moDon = async (page, id, tab) => { await page.goto(`/don?ky=all&don=${id}`); await page.getByRole("button", { name: /Thao tác/ }).or(page.getByText("Khách trả lại hàng")).first().waitFor(); if (tab) { await page.getByRole("tab", { name: tab }).click(); } };
const viec = async (page, ten) => { await hop(page).getByRole("button", { name: /^Thao tác/ }).click(); await page.getByRole("menuitem", { name: ten, exact: true }).click(); };
const doi = async (ten, f, giay = 40) => { let cuoi; for (let i = 0; i < giay; i += 2) { cuoi = await f(); if (cuoi) return cuoi; await nghi(2000); } throw new Error(`chờ ${giay} s không thấy: ${ten}`); };
const chonO = async (page, nhan, re) => { await page.getByLabel(nhan).click(); await page.keyboard.type(re.go).catch(() => {}); const o = page.getByRole("option", { name: re.ten }).first(); await o.waitFor(); const t = so(await o.innerText()); await o.click(); return t; };

// ===== Máy tính, chủ shop: một đơn đi trọn
{
  const { browser, page, buoc, api } = await mo(chromium, "chu", { viewport: { width: 1512, height: 900 } });
  await page.goto("/don?ky=all");
  const don = (id) => api(`/api/v1/orders/${id}`);
  const theoMa = async (ma) => (await api(`/api/v1/orders?q=${encodeURIComponent(ma)}&limit=5`)).items.find((x) => x.code === ma);
  const lich = async (id) => JSON.stringify(await api(`/api/v1/orders/${id}/timeline`));
  const sp = (await api("/api/v1/catalog/products?include=variants&limit=50&status=active")).items.flatMap((p) => p.variants);
  const v = sp.find((x) => (x.stock?.available ?? x.stock?.onHand ?? 0) > 20) ?? sp[0];
  const sku = v.sku; const sdt = `09${ky}${String(10 + Math.floor(Math.random() * 89))}`;
  let A, tinh, xa, B;
  const lenDon = async (ten, sl) => {
    await page.goto("/don?moi=1"); await page.locator("#khach-sdt").fill(sdt); await page.keyboard.press("Tab");
    const oTen = page.getByLabel("Tên khách hàng"); await nghi(1500); if ((await oTen.inputValue()) === "") await oTen.fill(ten);
    const dc = page.getByLabel("Địa chỉ", { exact: true }); if ((await dc.inputValue()) === "") { await dc.fill("1 Đường Thử"); tinh = await chonO(page, "Tỉnh, thành phố", { go: "Hồ Chí", ten: /Hồ Chí Minh/ }); xa = await chonO(page, "Xã, phường", { go: "Sài Gòn", ten: GIA ? /./ : /Phường Sài Gòn/ }); }
    await page.locator("#don-san-pham").fill(sku); const o = page.getByRole("option").filter({ hasText: sku }).first(); await o.waitFor(); const chuO = so(await o.innerText()); await o.click();
    const sl1 = page.getByLabel(/^Số lượng /).first(); await sl1.fill(String(sl)); await sl1.press("Tab");
    const t = page.getByText(/^Đã lưu đơn /).first();
    for (let i = 0; i < 4; i += 1) { await nghi(1500); await hop(page).getByRole("button", { name: "Lưu", exact: true }).click(); if (await t.waitFor({ timeout: 4000 }).then(() => true, () => false)) break; }
    await t.waitFor({ timeout: 1000 }); const ma = (await t.innerText()).replace("Đã lưu đơn ", "").trim(); return { ma, chuO, id: (await theoMa(ma)).id };
  };
  await buoc("Danh sách đơn mở được", async () => { await page.getByText("DH", { exact: false }).first().waitFor(); });
  await buoc("Lên đơn 2 cái, ô tìm hàng có số bán được", async () => { A = await lenDon("Khách nghiệm thu", 2); return `${A.ma}; dòng tìm: ${A.chuO}`; });
  await buoc("Tìm đơn theo mã, SĐT", async () => { for (const q of [A.ma, sdt]) { await page.goto("/don?ky=all"); await page.getByLabel("Tìm đơn").fill(q); await page.getByText(A.ma).first().waitFor(); } });
  await buoc("Chi tiết đơn có tên xã, tỉnh", async () => { await moDon(page, A.id); await page.waitForTimeout(500); const s = await chu(page); dung(s.includes(xa.replace(/ ?(Phường|Xã).*$/u, "") || xa) || s.includes("Sài Gòn"), `thiếu xã: ${s.slice(0, 400)}`); dung(/Hồ Chí Minh/.test(s), "thiếu tỉnh"); });
  await buoc("Đơn mới: xác nhận bằng nút chính nếu đang chờ", async () => { const o = await don(A.id); if (o.status !== "confirmed") { await hop(page).getByRole("button", { name: "Xác nhận đơn hàng" }).click(); await doi("đơn đã xác nhận", async () => (await don(A.id)).status === "confirmed"); return "vừa xác nhận"; } return "đơn nhân viên lên đã xác nhận sẵn"; });
  await buoc("Mở tab Xác nhận thì ghi Nhận đơn một lần", async () => { await moDon(page, A.id, "Xác nhận"); await page.getByText("Sản phẩm").first().waitFor(); await nghi(1500); await moDon(page, A.id, "Xác nhận"); await nghi(1500); const s = await lich(A.id); const n = (s.match(/claim/g) ?? []).length; dung(n >= 1, `lịch trình không có claim: ${s.slice(0, 300)}`); await moDon(page, A.id, "Lịch trình"); const d = await hop(page).getByText("Nhận đơn", { exact: false }).count(); dung(d === 1, `hiện ${d} dòng Nhận đơn`); });
  await buoc("Tab In & đóng gói: khối lượng, tồn theo kho", async () => { await moDon(page, A.id, "In & đóng gói"); await nghi(1500); const s = await chu(page); const o = await don(A.id); if (o.items[0].weightGrams !== undefined) dung(/\d gram/.test(s), "không hiện khối lượng"); return `weightGrams ${o.items[0].weightGrams ?? "không có"}`; });
  await buoc("Giao nhân viên rồi bỏ về Chưa giao ai", async () => {
    await moDon(page, A.id); const o = hop(page).getByRole("combobox", { name: "Nhân viên bán hàng" });
    if ((await don(A.id)).careBy === undefined) { await o.click(); await page.getByRole("option").first().click(); await thongBao(page, "Đã đổi nhân viên bán hàng"); await doi("có người phụ trách", async () => (await don(A.id)).careBy !== undefined); await moDon(page, A.id); }
    await o.click(); await page.getByRole("option", { name: "Chưa giao ai" }).click(); await doi("bỏ người phụ trách", async () => (await don(A.id)).careBy === undefined); });
  await buoc("Hủy đơn rồi mở lại, đơn về Đã xác nhận", async () => {
    await moDon(page, A.id); await viec(page, "Hủy đơn"); await hop(page).getByRole("radiogroup", { name: "Lý do" }).getByRole("radio").first().click(); await hop(page).getByRole("button", { name: "Hủy đơn", exact: true }).click(); await thongBao(page, `Đã hủy đơn ${A.ma}`);
    await moDon(page, A.id); await viec(page, "Xác nhận đơn hàng"); await hop(page).getByRole("button", { name: "Mở lại đơn" }).click(); await thongBao(page, `Đã mở lại đơn ${A.ma}`); const o = await don(A.id); dung(o.status === "confirmed", o.status); });
  // Hãng giả
  const guiHang = async () => {
    await moDon(page, A.id, "Gửi vận chuyển"); const nut = hop(page).getByRole("button", { name: "Gửi hãng vận chuyển" }).last(); await doi("nút gửi bật", async () => nut.isEnabled(), 30); await nut.click(); await hop(page).getByRole("button", { name: "Gửi SPX" }).click();
    await page.getByText(/^(Đã gửi SPX đơn|Chưa rõ SPX)/).first().waitFor({ timeout: 25000 });
    const s = await doi("có mã vận đơn", async () => { const o = await don(A.id); if (!o.currentShipmentId) return null; const x = await api(`/api/v1/shipments/${o.currentShipmentId}`); return x.trackingCode ? x : null; }); return s; };
  const hangBao = async (ma, to) => { if (GIA) return; const r = await (await fetch(`${HANG}/admin/parcels/${ma}/advance`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ to }) })).json(); dung(r.webhookStatus === 200, `webhook ${JSON.stringify(r).slice(0, 200)}`); };
  let v1, v2;
  if (!GIA) {
    await buoc("Gửi hãng lần một", async () => { v1 = await guiHang(); return v1.trackingCode; });
    await buoc("Báo hãng hủy, hãng đồng ý, đơn hủy", async () => { await moDon(page, A.id); await viec(page, "Báo hãng vận chuyển hủy đơn"); await hop(page).getByRole("radiogroup", { name: "Lý do" }).getByRole("radio").first().click(); await hop(page).getByRole("button", { name: "Báo hãng hủy", exact: true }).click(); await thongBao(page, /^Đã báo hãng hủy đơn/); return await doi("đơn hủy", async () => { const o = await don(A.id); return o.label === "cancelled" ? `${o.label}` : null; }, 60); });
    await buoc("Mở lại đơn hãng hủy rồi gửi hãng lần hai, mã vận đơn mới", async () => {
      await moDon(page, A.id); await nghi(800); await hop(page).getByRole("button", { name: /^Thao tác/ }).click(); const muc = (await page.getByRole("menuitem").allInnerTexts()).map(so); const moLai = muc.find((m) => m === "Xác nhận đơn hàng") ?? muc.find((m) => m === "Gửi sang hãng vận chuyển"); dung(moLai, `menu: ${muc.join(" | ")}`); await page.getByRole("menuitem", { name: moLai, exact: true }).click();
      await hop(page).getByRole("button", { name: "Mở lại đơn" }).click(); await thongBao(page, `Đã mở lại đơn ${A.ma}`); v2 = await guiHang(); dung(v2.trackingCode !== v1.trackingCode, "trùng mã vận đơn cũ"); return `${v1.trackingCode} → ${v2.trackingCode}`; });
    await buoc("Hãng lấy hàng, giao xong, đơn Thành công", async () => { await hangBao(v2.trackingCode, "picked_up"); await doi("đang chuyển", async () => (await don(A.id)).label === "shipping"); await hangBao(v2.trackingCode, "delivered"); await doi("thành công", async () => (await don(A.id)).label === "delivered"); await moDon(page, A.id); });
  }
  let P;
  await buoc("Tạo phiếu trả 1 cái, phí 20.000, Đang chuyển", async () => {
    await moDon(page, A.id); await viec(page, "Tạo phiếu trả hàng"); const tiep = hop(page).getByRole("button", { name: "Tạo phiếu" }); await tiep.click();
    await hop(page).getByRole("checkbox").first().click(); await hop(page).getByLabel("SL trả").first().fill("1"); await page.locator("#tra-phi").fill("20000"); await page.locator("#tra-ghi-chu").fill("Khách đổi ý"); await page.screenshot({ path: `${OUT}/tao-phieu-tra.png` });
    await hop(page).getByRole("button", { name: "Lưu phiếu trả" }).click(); await page.getByText(/^Đã lưu phiếu trả /).first().waitFor(); P = (await api(`/api/v1/returns?orderId=${A.id}&limit=5`)).items.find((r) => r.kind === "customer_return"); dung(P.returnFee === 20000, `phí ${P.returnFee}`); return `${P.code}, đơn trả ${P.returnOrderCode}, cần trả ${P.refundAmount}`; });
  await buoc("Đơn trả: số âm, trỏ về đơn gốc", async () => { const o = await don(P.returnOrderId); await moDon(page, P.returnOrderId); await nghi(800); const s = await chu(page); dung(s.includes(A.ma), "không trỏ về đơn gốc"); dung(/[−-]\s?\d/.test(s), "không có số âm"); await page.goto("/don?ky=all"); await page.getByLabel("Tìm đơn").fill(P.returnOrderCode); await page.getByText(P.returnOrderCode).first().waitFor(); return `${P.returnOrderCode}: thu ${o.collectAmount}, nhãn ${o.label}`; });
  await buoc("Màn Trả hàng: tìm theo phiếu, đơn, tên, đuôi SĐT; đủ tên hàng, SĐT, phí", async () => { for (const q of [P.code, A.ma, P.returnOrderCode, "nghiệm thu", sdt.slice(-5)]) { if (!GIA) await nghi(4000); await page.goto("/don/tra-hang"); await page.getByLabel("Tìm phiếu trả").fill(q); await page.getByText(P.code).first().waitFor(); } const s = so(await page.locator("tbody", { hasText: P.code }).first().innerText()); dung(s.includes(sku) && /20\.000/.test(s) && s.includes("Khách nghiệm thu"), s); return s; });
  await buoc("Nhận hàng trả, ghi hoàn tiền, đơn trả Thành công, tồn tăng 1", async () => {
    const ton = async () => (await api(`/api/v1/catalog/products?include=variants&limit=50&status=active`)).items.flatMap((p) => p.variants).find((x) => x.sku === sku)?.stock; const t0 = await ton();
    await page.goto("/don/tra-hang"); await page.getByRole("button", { name: `Thao tác phiếu ${P.code}` }).click(); await page.getByRole("menuitem", { name: "Nhận hàng" }).click(); await hop(page).getByRole("button", { name: "Lưu", exact: true }).click(); await thongBao(page, `Đã nhận hàng của đơn ${A.ma}`);
    const o = await don(P.returnOrderId); dung(o.label === "delivered", `đơn trả ${o.label}`); const no = GIA ? [] : (await api(`/api/v1/refund-obligations?orderId=${A.id}`)).items.filter((x) => x.returnId === P.id); if (!GIA) dung(no.length === 1 && no[0].amount === P.refundAmount && no[0].paidAmount === no[0].amount && no[0].status === "paid", `khoản hoàn ${JSON.stringify(no.map((x) => [x.status, x.amount, x.paidAmount]))}, cần ${P.refundAmount}`); const t1 = await ton(); dung((t1?.onHand ?? 0) === (t0?.onHand ?? 0) + 1, `tồn ${JSON.stringify(t0)} → ${JSON.stringify(t1)}`); return `tồn ${t0?.onHand}→${t1?.onHand}, khoản hoàn ${no[0]?.paidAmount} ${no[0]?.status}`; });
  await buoc("Phiếu trả đã nhận thì không xóa được", async () => { await page.goto("/don/tra-hang"); await page.getByRole("button", { name: `Thao tác phiếu ${P.code}` }).click(); const x = page.getByRole("menuitem", { name: /^Xóa/ }); dung((await x.getAttribute("aria-disabled")) === "true" || (await x.getAttribute("data-disabled")) !== null, "Xóa còn bấm được"); await page.keyboard.press("Escape"); });
  await buoc("Đơn hai: tạo phiếu trả rồi xóa phiếu, đơn trả Đã hủy", async () => {
    B = await lenDon("Khách nghiệm thu", 1); await moDon(page, B.id); await viec(page, "Tạo phiếu trả hàng"); await hop(page).getByRole("button", { name: "Tạo phiếu" }).click(); await hop(page).getByRole("checkbox").first().click(); await hop(page).getByRole("button", { name: "Lưu phiếu trả" }).click(); await page.getByText(/^Đã lưu phiếu trả /).first().waitFor();
    const r = (await api(`/api/v1/returns?orderId=${B.id}&limit=5`)).items[0]; await page.goto("/don/tra-hang"); await page.getByRole("button", { name: `Thao tác phiếu ${r.code}` }).click(); await page.getByRole("menuitem", { name: "Xóa", exact: true }).click(); await hop(page).getByRole("button", { name: "Xóa phiếu" }).click(); await thongBao(page, `Đã xóa phiếu ${r.code}`); const o = await don(r.returnOrderId); dung(o.label === "cancelled", o.label); return `${B.ma}, ${r.code}`; });
  await buoc("Xóa đơn, mất mạng đúng lúc máy chủ vừa xóa: bấm lại không lỗi", async () => {
    let lan = 0; const khoa = [];
    await page.route("**/api/v1/orders/*/delete", async (r) => { lan += 1; khoa.push(r.request().headers()["idempotency-key"]); if (lan === 1) { await page.context().setOffline(true); const x = await r.fetch(); dung(x.ok(), `máy chủ trả ${x.status()}`); await r.abort("internetdisconnected"); } else await r.continue(); });
    try {
      await moDon(page, B.id); await viec(page, "Xóa"); const nut = hop(page).getByRole("button", { name: "Xóa", exact: true }); await nut.click(); await page.getByText(`Chưa xóa được đơn ${B.ma}`).first().waitFor(); await page.screenshot({ path: `${OUT}/mat-mang-luc-xoa.png` });
      await page.context().setOffline(false); await nut.click({ timeout: 3000 }).catch(() => {}); if (lan > 1) await thongBao(page, "Xóa thành công"); await nghi(1500);
    } finally { await page.context().setOffline(false); await page.unroute("**/api/v1/orders/*/delete"); }
    await page.screenshot({ path: `${OUT}/xoa-lai.png` });
    if (lan === 1) { dung((await hop(page).count()) === 0, "có mạng lại mà hộp Xóa còn mở"); return "có mạng lại thì cửa sổ đơn tự đóng vì đơn đã xóa"; }
    dung(new Set(khoa).size === 1, `gửi ${lan} lần, ${new Set(khoa).size} khóa`); return `gửi ${lan} lần (màn tự thử lại khi mất mạng) cùng một khóa chống trùng, báo Xóa thành công`; }, /^404 GET \/api\/v1\/orders\/[0-9a-f-]+(\/timeline)?$/);
  await buoc("Đơn đã xóa: không còn trong danh sách, có ở Lịch sử sửa xóa một dòng", async () => { dung((await theoMa(B.ma)) === undefined, "còn trong danh sách"); await page.goto("/don/lich-su-sua-xoa"); await page.getByText(B.ma).first().waitFor(); const n = await page.locator("tbody tr", { hasText: B.ma }).count(); dung(n === 1, `${n} dòng`); });
  await browser.close();
}
// ===== Vai trò khác: mở được màn theo quyền, không có lỗi ngầm
for (const [local, ten] of GIA ? [] : [["sale", "Bán hàng"], ["warehouse", "Kho"]]) {
  const { browser, page, buoc } = await mo(chromium, local, { viewport: { width: 1512, height: 900 } });
  await buoc(`Tài khoản ${ten}: danh sách đơn, chi tiết, Trả hàng`, async () => { const kq = []; for (const d of ["/don?ky=all", "/don/tra-hang"]) { await page.goto(d); await nghi(2000); const s = so(await page.locator("body").innerText()); kq.push(`${d}: ${s.includes("Bạn không có quyền") ? "không có quyền" : "mở được"}`); } return kq.join("; "); });
  await browser.close();
}
// ===== Điện thoại
for (const [engine, dev, ten] of process.env.CHROME || GIA ? [[chromium, "Pixel 7", "Android"]] : [[webkit, "iPhone 13", "iPhone"], [chromium, "Pixel 7", "Android"]]) {
  if (!GIA) await nghi(30000); // kịch bản bấm nhanh hơn người: chờ giới hạn gọi hồi lại
  const { browser, page, buoc, api } = await mo(engine, "chu", { ...devices[dev] });
  await buoc(`${ten}: danh sách, chi tiết, Trả hàng không cuộn ngang`, async () => { for (const d of ["/don?ky=all", "/don/tra-hang", "/don/lich-su-sua-xoa"]) { await page.goto(d); await page.locator("main li").first().waitFor(); await khongTran(page); await page.screenshot({ path: `${OUT}/${ten}-${d.replace(/\W/g, "")}.png` }); } const o = (await api("/api/v1/orders?limit=1")).items[0]; await moDon(page, o.id); await khongTran(page); });
  await browser.close();
}
console.log(hong ? `CÒN ${hong}/${n} BƯỚC HỎNG` : `ĐẠT HẾT ${n} BƯỚC`); process.exit(hong ? 1 : 0);
