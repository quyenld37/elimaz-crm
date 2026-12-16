# Dựng index.html "Hiện tại / Đề xuất" cho mockup ux-ctv: python3 trang.py (chạy trong thư mục này).
import html

S = [
  dict(id="danh-sach", n="1", t="Danh sách CTV", now="hien-tai/ctv-{w}-thuong.png", new="anh/1-danh-sach-{w}.png",
    lead="Nhân viên vào để duyệt người mới đăng ký và xem ai đang mang đơn về.",
    doi=["4 ô số trên cùng: Chờ duyệt (vàng, bấm để lọc), Đang hoạt động, Hoa hồng chờ chi, Doanh thu qua CTV tháng này; 5 ô đếm trạng thái cũ thành tab có số.",
         "Gộp “Đã xác thực” và “Hồ sơ nhận tiền” thành một cột “Nhận tiền” nói thẳng thiếu gì (Sẵn sàng, Chưa xác thực, Thiếu tài khoản).",
         "Bỏ cột Chờ duyệt, Được duyệt (xem trong hồ sơ); thêm Đơn 30 ngày, Doanh thu đã giao, Chờ chi. Thêm sắp xếp, lọc nhóm.",
         "Mỗi dòng có ảnh chữ cái đầu, mã, 4 số cuối SĐT, ngày đăng ký; tên dài cắt “…”."],
    hv=["Bấm dòng hoặc nút xem mở hộp thoại hồ sơ, không chuyển sang trang riêng như bây giờ.",
        "Danh sách chỉ hiện 4 số cuối SĐT (bây giờ hiện đủ).",
        "CTV không có nút xóa (còn lịch sử tiền). Dừng hẳn dùng “Đóng CTV” trong hồ sơ, như bây giờ."],
    sv=["Mỗi CTV: số đơn 30 ngày, doanh thu đã giao, hoa hồng chờ chi; số CTV theo từng trạng thái; tổng chờ chi; doanh thu qua CTV tháng này và tháng trước (ước 0,5 ngày)."]),
  dict(id="ho-so", n="2", t="Hồ sơ CTV (hộp thoại)", now="hien-tai/ctv_id-{w}-thuong.png", new="anh/2-ho-so-{w}.png",
    lead="Nhân viên vào để biết CTV này có nhận tiền được chưa, thiếu gì, và có bao nhiêu tiền ở mỗi giai đoạn.",
    doi=["Băng vàng trên cùng nói việc cần làm (thiếu tài khoản ngân hàng, tiền sẽ dồn kỳ nếu chưa nhập) kèm nút làm luôn.",
         "4 ô tiền nối bằng mũi tên: Dự kiến › Chờ duyệt › Chờ chi › Đã trả, mỗi ô có câu giải thích.",
         "Danh sách “Sẵn sàng nhận tiền” 4 dòng có dấu ✓ thay cho các dòng chữ rời.",
         "Tab trong hộp thoại: Thông tin, Nhận tiền, Link, Đơn, Sổ. Việc hiếm (tạm dừng, đổi mã, đóng CTV, xóa dữ liệu cá nhân) vào nút ⋯."],
    hv=["Hồ sơ mở bằng hộp thoại trên danh sách (điện thoại: tràn màn hình); đóng là về đúng chỗ đang xem.",
        "SĐT che, bấm “Hiện” mới thấy đủ (ghi nhật ký như khi xem số tài khoản).",
        "Các nút Tạm dừng, Đổi mã, Đóng CTV, Xóa dữ liệu cá nhân chuyển vào ⋯."],
    sv=["Không cần: dùng số dư, hồ sơ nhận tiền, link, đơn máy chủ đang trả."]),
  dict(id="so", n="3", t="Sổ hoa hồng", now="hien-tai/ctv_so-{w}-thuong.png", new="anh/3-so-hoa-hong-{w}.png", extra=("Khung Hướng dẫn và tab Cần xem", "anh/3b-so-huong-dan-{w}.png"),
    lead="Kế toán vào để biết tiền hoa hồng đang ở đâu và xử lý đơn bị giữ.",
    doi=["4 ô nối mũi tên là đường đi của tiền, bấm ô nào lọc giai đoạn đó.",
         "Băng đỏ chỉ hiện khi đối soát đêm lệch (kỳ chi bị khóa, phải xử lý ngay), có nút “Xem chỗ lệch”.",
         "Mỗi dòng có chữ phụ: vì sao ở giai đoạn đó và ngày tự chuyển tiếp (tự duyệt 19/12, khách hoàn hàng…). Món bị hoàn hiện số bị trừ.",
         "Tab Cần xem: đơn bị giữ (trùng địa chỉ CTV, nhiều đơn một SĐT nhận) với hai nút Tính / Không tính ngay trên dòng.",
         "Nút “? Hướng dẫn” mở khung bên phải giải thích 4 giai đoạn, hoàn một phần, đơn bị giữ."],
    hv=["Bấm ô số để lọc theo giai đoạn.",
        "Thêm nút “Xuất Excel” cho sổ (bây giờ chỉ kỳ chi có xuất file).",
        "Tab Cần xem duyệt ngay trên dòng (bây giờ mở từng đơn). “Không tính” hỏi lý do; cả hai nút có Hoàn tác vài giây.", "Giai đoạn “Chờ duyệt” của hoa hồng đổi tên thành “Chờ hết đổi trả” (để không trùng với CTV chờ duyệt, quy tắc chờ duyệt)."],
    sv=["Tổng tiền và số món theo 4 giai đoạn (ước 0,25 ngày).", "Xuất Excel sổ hoa hồng (ước 0,25 ngày)."]),
  dict(id="ky-chi", n="4", t="Kỳ chi", now="hien-tai/ctv_ky-chi-{w}-thuong.png", new="anh/4-ky-chi-{w}.png",
    lead="Kế toán vào để lập kỳ tháng mới và làm nốt kỳ đang dở.",
    doi=["Ô vàng đầu tiên là việc đang dở: kỳ đã duyệt còn người chưa chuyển khoản; các ô sau: chờ chi kỳ tới, dồn kỳ sau, đã chi trong năm.",
         "Nút chính ghi rõ tháng sẽ lập (“Lập kỳ tháng 12”).",
         "Cột Đã chuyển là thanh tiến độ “14 / 23 người” thay cho “1.800.000 / 7”; thêm người lập, người duyệt."],
    hv=["Bấm ô “chờ chuyển khoản” mở thẳng kỳ đang dở."],
    sv=["Mỗi kỳ: số người bị chặn, tên người lập và người duyệt; tổng đã chi và thuế trong năm (ước 0,25 ngày)."]),
  dict(id="ky-chi-chi-tiet", n="5", t="Chi tiết kỳ chi", now="hien-tai/ctv_ky-chi_id-{w}-thuong.png", new="anh/5-ky-chi-chi-tiet-{w}.png",
    lead="Kế toán vào để chuyển khoản cho từng CTV và ghi đã trả.",
    doi=["Thanh 5 bước (Lập, Kiểm, Duyệt, Chuyển khoản, Đóng) cho biết kỳ đang ở đâu.",
         "4 ô: tổng thực nhận (kèm trước thuế, thuế), đã ghi đã trả có thanh tiến độ, bị chặn (vàng), chuyển lỗi (đỏ: tiền CTV đang treo).",
         "Tab theo việc: Chờ chuyển, Chuyển lỗi, Đã trả, Bị chặn, Dồn kỳ sau. Mỗi dòng có tài khoản nhận che 4 số cuối, nút “Đã chuyển” và nút ✕ chuyển lỗi.",
         "Dòng phụ giải thích số lạ (trừ 7.200 ₫ hoàn kỳ trước). Chân bảng ghi tổng còn phải chuyển."],
    hv=["“Đã chuyển” mở hộp thoại hỏi mã giao dịch ngân hàng, có nút “Lưu và sang người sau”; “Chuyển lỗi” hỏi lý do.", "Người bị chặn nằm ngoài số người của kỳ, có tab riêng; bỏ tab “Dồn kỳ sau” khỏi kỳ này.",
        "Làm mới số và Hủy kỳ chuyển vào nút ⋯ (ít dùng, dễ bấm nhầm)."],
    sv=["Mỗi khoản chi: tên ngân hàng, 4 số cuối tài khoản, tên chủ tài khoản (che) (ước 0,25 ngày)."]),
  dict(id="quy-tac", n="6", t="Quy tắc hoa hồng", now="hien-tai/ctv_quy-tac-{w}-thuong.png", new="anh/6-quy-tac-{w}.png",
    lead="Chủ shop vào để đặt mức hoa hồng và biết một món sẽ tính theo quy tắc nào.",
    doi=["4 ô: mức mặc định, số quy tắc đang áp theo loại, chờ duyệt (vàng), sắp hết hạn.",
         "Dải “Thứ tự áp” trả lời: món khớp nhiều quy tắc thì tính theo cái nào.",
         "Tab Đang áp, Chờ duyệt, Sắp áp, Đã ngừng thay một bảng lẫn lộn. Tỷ lệ in lớn; hiệu lực có chip “còn 5 ngày”.",
         "Cột cuối 3 nút icon: xem, tạo bản mới, ngừng (đỏ). Hết chữ bị cắt “Tạo phiên bản …”.",
         "Ô Thử trả lời bằng một câu có lý do và số tiền hoa hồng."],
    hv=["Ngừng quy tắc hỏi lại trước khi ngừng.", "Nút sửa (bút) thay bằng nút “Tạo bản mới” (biểu tượng chép): quy tắc đã duyệt không sửa được.", "Không cho ngừng quy tắc mặc định khi chương trình đang Thử hoặc Mở (máy chủ hiện cho ngừng).",
        "Ô Thử hỏi sản phẩm bằng tên hoặc SKU (bây giờ phải gõ mã biến thể)."],
    sv=["Số đơn đã áp 30 ngày của mỗi quy tắc, tên người duyệt (ước 0,25 ngày).", "Chặn ngừng quy tắc mặc định khi đang Thử hoặc Mở (ước 0,25 ngày, nếu OK)."]),
  dict(id="bao-cao", n="7", t="Báo cáo CTV", now="hien-tai/ctv_bao-cao-{w}-thuong.png", new="anh/7-bao-cao-{w}.png",
    lead="Chủ shop vào để biết CTV nào mang về đơn thật và chương trình có lời không.",
    doi=["Chọn kỳ bằng nút 7 ngày, 30 ngày, Tháng này, Tháng trước, Tự chọn; so với kỳ trước.",
         "4 ô: lượt bấm, đơn (tỷ lệ ra đơn, khách mới), doanh thu đã giao (phần của cả shop), hoa hồng (bằng bao nhiêu % doanh thu).",
         "Biểu đồ đơn (cột) và hoa hồng (đường) theo ngày; khung “Đơn đi tới đâu” ra tỷ lệ đơn thành công so với cả shop.",
         "Xếp hạng CTV: hạng, đơn, tỷ lệ ra đơn, tỷ lệ thành công (vàng dưới 60%), doanh thu có thanh so sánh.",
         "Theo nhóm CTV và khung “Cần để ý” (tỷ lệ thành công thấp, CTV im 30 ngày, CTV ra đơn tốt).",
         "Lấy ý từ báo cáo CTV của Nhanh và các nền tảng affiliate lớn (Shopee, AccessTrade)."],
    hv=["Bảng 11 cột (dự kiến, chờ duyệt, đã trả…) chuyển sang file Excel; màn chỉ giữ cột để so CTV."],
    sv=["Hoa hồng theo ngày; số đơn giao xong và hoàn của mỗi CTV; số của kỳ trước để so; doanh thu cả shop cùng kỳ (ước 1 ngày)."]),
  dict(id="cai-dat", n="8", t="Cài đặt CTV", now="hien-tai/ctv_cai-dat-{w}-thuong.png", new="anh/8-cai-dat-{w}.png",
    lead="Chủ shop vào để bật chương trình và đặt luật ghi nhận, duyệt, chi tiền.",
    doi=["Mục lục 6 mục bên trái (điện thoại: hàng chip).",
         "Chế độ Tắt / Thử / Mở là 3 ô chọn to, kèm danh sách 4 việc cần đủ để Mở, dòng thiếu có đường tới chỗ sửa.",
         "Mọi ô số có đơn vị, giới hạn, một câu giải thích; bật/tắt dùng công tắc.",
         "Thanh lưu dính đáy nói rõ đã đổi gì, có “Bỏ thay đổi”."],
    hv=["Đổi chế độ Tắt / Thử / Mở luôn hỏi lại và nói rõ hệ quả; ô Mở bấm không được khi còn thiếu việc.", "Vẫn một nút Lưu cho cả trang, thêm “Bỏ thay đổi”."],
    sv=["Không cần: mọi trường đã có."]),
]

def esc(s): return html.escape(s, quote=True)
def fig(cap, src):
    return f'<figure><figcaption>{esc(cap)}</figcaption><img loading="lazy" src="{esc(src)}" alt="{esc(cap)}"></figure>'

secs = []
for s in S:
    extra = ""
    if "extra" in s:
        cap, src = s["extra"]
        extra = f'<div class="cmp one">{fig(cap + " · laptop", src.format(w=1512))}</div>'
    hv = "".join(f"<li>{esc(x)}</li>" for x in s["hv"])
    secs.append(f'''<section id="{s["id"]}"><div class="w">
<h2>{s["n"]} · {esc(s["t"])}</h2><p class="lead">{esc(s["lead"])}</p>
<div class="cmp">{fig("Hiện tại · laptop", s["now"].format(w=1512))}{fig("Đề xuất · laptop", s["new"].format(w=1512))}</div>
{extra}
<div class="row3"><div class="ph">{fig("Đề xuất · điện thoại", s["new"].format(w=390))}</div>
<div class="txt"><h3>Đổi gì</h3><ul>{"".join(f"<li>{esc(x)}</li>" for x in s["doi"])}</ul>
<div class="ok"><h3>Đổi hành vi, cần anh/chị OK riêng</h3><ol>{hv}</ol></div>
<h3>Máy chủ cần thêm số</h3><ul>{"".join(f"<li>{esc(x)}</li>" for x in s["sv"])}</ul></div></div>
</div></section>''')

nav = "".join(f'<a href="#{s["id"]}">{s["n"]} {esc(s["t"])}</a>' for s in S)
CRIT = open("soat.html", encoding="utf-8").read() if __import__("os").path.exists("soat.html") else ""
page = f'''<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Màn CTV: hiện tại và đề xuất</title>
<meta name="claude:search" content="Trang so sánh ảnh hiện tại và ảnh đề xuất cho 8 màn quản lý cộng tác viên (affiliate) trong CRM bán hàng: danh sách, hồ sơ, sổ hoa hồng, kỳ chi, quy tắc hoa hồng, báo cáo, cài đặt. Mỗi màn có ảnh laptop và điện thoại, danh sách thay đổi, đổi hành vi cần duyệt và phần máy chủ cần thêm.">
<link href="https://fonts.googleapis.com/css2?family=Mulish:wght@700;800&display=swap" rel="stylesheet">
<style>
:root{{color-scheme:light dark;--bg:light-dark(#fff,#111318);--ink:light-dark(#1f2937,#e5e7eb);--mut:light-dark(#646b78,#9aa1ad);--rule:light-dark(#e5e7eb,#2a2e37);--sur:light-dark(#f5f6f8,#1a1d24);--acc:light-dark(#4f46e5,#8b85f0);--accs:light-dark(#eef0ff,#23224a);--warn:light-dark(#fbf1dc,#3a2e12);--warnt:light-dark(#8a5a00,#f2c66d)}}
:root[data-theme=light]{{color-scheme:light}}:root[data-theme=dark]{{color-scheme:dark}}
*{{box-sizing:border-box;min-width:0}}
body{{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;overflow-x:clip}}
header{{background:#4f46e5;color:#fff;padding:40px 16px 32px}}
.w{{max-width:1240px;margin:0 auto;padding:0 16px}}
h1,h2{{font-family:Mulish,Arial,sans-serif;line-height:1.1;margin:0}}
h1{{font-size:clamp(30px,4vw,46px);font-weight:800}}
header p{{max-width:70ch;margin:12px 0 0;font-size:17px}}
.sum{{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin-top:24px}}
.sum div{{background:rgba(255,255,255,.14);border-radius:12px;padding:14px 16px}}
.sum b{{display:block;font-family:Mulish,Arial,sans-serif;font-size:26px}}
nav.scroll{{display:flex;gap:8px;overflow-x:auto;padding:12px 16px;border-bottom:1px solid var(--rule);background:var(--bg)}}
@media(min-width:900px){{nav.scroll{{position:sticky;top:0;z-index:2}}}}
nav a{{flex:none;color:var(--acc);text-decoration:none;font-weight:600;font-size:14px;padding:6px 12px;border-radius:999px;background:var(--accs)}}
html{{scroll-padding-top:72px}}
section{{padding:40px 0;border-bottom:1px solid var(--rule)}}
h2{{font-size:30px;font-weight:800}}
.lead{{color:var(--mut);margin:6px 0 20px;font-size:17px}}
.cmp{{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}}.cmp.one{{grid-template-columns:minmax(0,1fr);max-width:760px;margin-top:16px}}
figure{{margin:0;display:grid;gap:8px;align-content:start}}
figcaption{{font-size:13px;font-weight:700;color:var(--mut)}}
img{{width:100%;height:auto;border:1px solid var(--rule);border-radius:12px;display:block;background:#fff}}
.row3{{display:grid;grid-template-columns:minmax(0,300px) minmax(0,1fr);gap:24px;margin-top:24px;align-items:start}}
.ph img{{max-height:1100px;object-fit:cover;object-position:top}}
.txt h3{{font-size:15px;margin:0 0 6px}}.txt ul,.txt ol{{margin:0 0 18px;padding-left:20px}}.txt li{{margin:4px 0}}
.ok{{background:var(--warn);color:var(--warnt);border-radius:12px;padding:14px 16px 2px;margin-bottom:18px}}
.ok li,.ok h3{{color:var(--warnt)}}
.q{{background:var(--sur);border-radius:16px;padding:24px;margin:40px 0}}.q ol{{padding-left:22px}}.q li{{margin:10px 0}}.q h2{{margin-bottom:8px}}
.crit table{{border-collapse:collapse;width:100%;font-size:14px}}.crit td,.crit th{{border-bottom:1px solid var(--rule);padding:8px;text-align:left;vertical-align:top}}
@media(max-width:760px){{.cmp,.row3{{grid-template-columns:minmax(0,1fr)}}h2{{font-size:24px}}}}
</style></head><body>
<header><div class="w"><h1>8 màn CTV: hiện tại và đề xuất</h1>
<p>Mockup ngày 17/12 cho module Cộng tác viên của CRM, vẽ trong khung CRM thật (menu, thanh trên lấy từ app). Mỗi màn có ảnh laptop 1512 và điện thoại 390. Anh/chị chốt hoặc sửa từng màn; mỗi dòng “đổi hành vi” cần OK riêng. Số liệu trong ảnh là số mẫu. Mẫu đã qua soát impeccable (2 agent: đánh giá thiết kế và bộ dò tự động), đã sửa các lỗi nặng và vừa.</p>
<div class="sum"><div><b>8 màn</b>chỉ dùng màu, cỡ chữ, bo góc của DESIGN.md</div><div><b>~3 ngày công</b>máy chủ thêm số cho Danh sách, Sổ, Kỳ chi, Quy tắc, Báo cáo (ước, chưa đo)</div><div><b>Chưa code</b>giao diện tới khi anh/chị chốt</div></div></div></header>
<nav class="scroll">{nav}<a href="#soat">Kết quả soát</a></nav>
{"".join(secs)}
<section id="soat"><div class="w crit">{CRIT}</div></section>
</body></html>'''
open("index.html", "w", encoding="utf-8").write(page)
print("index.html", len(page))
