"""Mockup ux-1212: luồng xử lý đơn "làm trọn tại chỗ" bằng 3 component dùng chung. Chạy: python3 build.py.

Dùng lại khung (menu, thanh trên, thanh dưới, ảnh món) của ../ux-0312/build.py. Dữ liệu minh họa có ca khó: tên khách
và tên món rất dài, đơn 6 món, chọn lẫn đơn ở nhiều trạng thái.
"""
import pathlib
import sys

HERE = pathlib.Path(__file__).parent
sys.path.insert(0, str(HERE.parent / "ux-0312"))
import build as base  # noqa: E402  (chạy build.py của ux-0312 sẽ ghi lại 3 trang của nó; nội dung không đổi)

ico, side, top, tabbar, TONES = base.ico, base.side, base.top, base.tabbar, base.TONES
base.SUBS["Kho"] = [("Tồn kho", None), ("Đóng gói", "pack"), ("Nhận hàng hoàn", None), ("Phiếu kho", None)]
ICON_X = '<path d="M6 6l12 12M18 6 6 18"/>'
ICON_L = '<path d="m15 6-6 6 6 6"/>'
base.ICONS.update({"x": ICON_X, "left": ICON_L})


def page(title, group, sub, crumbs, phone_title, tab, body, panel=""):
    cls = "app has-wp" if panel else "app"
    return f"""<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title} · mockup ux-1212</title><link rel="stylesheet" href="../ux-0312/he-thong.css">
<style>.phone-only{{display:none}}@media (max-width:999px){{.phone-only{{display:inline-flex}}}}</style>
<link rel="stylesheet" href="../ux-0312/diu.css"><link rel="stylesheet" href="mau.css"></head>
<body><div class="{cls}">{side(group, sub)}<div class="stack" style="--gap:0">{top(crumbs, phone_title)}
<main class="main">{body}</main>{tabbar(tab)}</div>{panel}</div></body></html>"""


def img(i, cls="ph-img"):
    return f'<span class="{cls}" style="background:{TONES[i % len(TONES)]}"></span>'


# ------------------------------------------------------------------ dữ liệu
# (mã, nguồn, khách, sđt, trạng thái (tông, chữ), tiền, thanh toán)
CONFIRM = [
    ("DH0000018", "Facebook · Live", "Nguyễn Thị Thu Trang", "0912 345 678", ("new", "Mới"), "1.250.000 đ", "COD"),
    ("DH0000017", "Facebook · Tin nhắn", "Trần Ngọc Bảo Châu Nguyễn Hoàng Phương Linh", "0987 112 908", ("danger", "Chờ duyệt giảm giá"), "2.380.000 đ", "COD"),
    ("DH0000016", "Website", "Lê Mai Anh", "0903 556 221", ("new", "Mới"), "690.000 đ", "Chuyển khoản"),
    ("DH0000015", "Website", "Võ Thanh Hương", "0938 004 517", ("", "Đã xác nhận"), "3.120.000 đ", "COD"),
    ("DH0000014", "Facebook · Live", "Đặng Thu Hà", "0976 803 144", ("warn", "Chờ khách xác nhận"), "1.540.000 đ", "COD"),
    ("DH0000012", "Tại quầy", "Bùi Minh Châu", "0868 220 931", ("off", "Nháp"), "459.000 đ", "Chuyển khoản"),
]
PACK = [
    ("DH0000011", "Facebook · Live", "Phạm Hoàng Yến Nhi", "0352 779 006", ("", "Chưa gửi hãng"), "820.000 đ", "COD"),
    ("DH0000010", "Website", "Khách demo 1", "0900 000 011", ("", "Chưa gửi hãng"), "526.000 đ", "COD"),
    ("DH0000009", "Website", "Nguyễn Hoàng Bảo Ngọc Trâm Anh (shop sỉ Hà Đông)", "0900 000 681", ("", "Chờ in nhãn"), "400.500 đ", "COD"),
    ("DH0000008", "Facebook · Tin nhắn", "Lý Thu Thảo", "0965 418 220", ("", "Đã in nhãn"), "1.090.000 đ", "Chuyển khoản"),
    ("DH0000007", "Facebook · Live", "Hồ Ngọc Diệp", "0917 552 303", ("ok", "Đã đóng gói"), "760.000 đ", "COD"),
]
ITEMS = [
    ("Đầm suông cổ vuông tay phồng vải đũi Hàn cao cấp phối nơ lưng — bản giới hạn mùa lễ hội", "Đen · M", 1, "689.000 đ"),
    ("Chân váy xếp ly dáng dài", "Kem · S", 2, "398.000 đ"),
    ("Áo sơ mi lụa tay bồng", "Trắng · M", 1, "359.000 đ"),
    ("Quần ống rộng cạp cao", "Be · L", 1, "329.000 đ"),
    ("Áo len cổ lọ", "Nâu · Free", 1, "299.000 đ"),
    ("Khăn lụa vuông", "Họa tiết", 1, "149.000 đ"),
]


def rows(data, selected=(), open_code=None):
    out = []
    for i, (code, src, name, phone, (tone, st), money, pay) in enumerate(data):
        ck = "ck-box on" if code in selected else "ck-box"
        cls = ' class="open"' if code == open_code else ""
        out.append(
            f'<tr{cls}><td class="ck"><span class="{ck}"></span></td>'
            f'<td><div class="two"><a href="#" class="num" style="font-weight:600">{code}</a><span class="small muted">{src}</span></div></td>'
            f'<td style="max-width:220px"><div class="two"><span class="ell" title="{name}">{name}</span><span class="small muted num">{phone}</span></div></td>'
            f'<td><span class="chip {tone}">{st}</span></td>'
            f'<td class="r"><div class="two"><span class="num" style="font-weight:600">{money}</span><span class="small muted">{pay}</span></div></td></tr>'
        )
    return "".join(out)


def cards(data, selected=()):
    out = []
    for code, src, name, phone, (tone, st), money, pay in data:
        ck = "ck-box on" if code in selected else "ck-box"
        out.append(
            f'<div class="ocard"><div class="row spread"><span class="row"><span class="{ck}"></span><b class="num">{code}</b></span><span class="chip {tone}">{st}</span></div>'
            f'<div class="ell" title="{name}">{name}</div>'
            f'<div class="row spread"><span class="small muted num">{phone} · {src}</span><b class="num">{money}</b></div></div>'
        )
    return "".join(out)


TABS = [("Xác nhận", "6"), ("Đóng gói", "5"), ("Đang chuyển", "46"), ("Thành công", ""), ("Chuyển hoàn", "3"), ("Hủy", ""), ("Tất cả", "")]


def head(tab):
    t = "".join(f'<a class="{"on" if n == tab else ""}" href="#">{n}{f" <span class=cnt>{c}</span>" if c else ""}</a>' for n, c in TABS)
    return (
        '<div class="ph"><div class="ph-row"><h1>Đơn hàng</h1>'
        f'<div class="btns"><button class="btn btn-primary">{ico("plus")}Lên đơn</button></div></div>'
        '<p class="ph-meta">Cập nhật 12:14 · tự làm mới mỗi 20 giây</p></div>'
        f'<div class="stack" style="--gap:var(--space-md)"><nav class="tabs">{t}</nav>'
        f'<div class="filters"><div class="field period">7 ngày qua<span class="chev">{ico("chev")}</span></div>'
        f'<div class="field grow">{ico("search")}Mã đơn, SĐT hoặc 4 số cuối, tên khách</div>'
        f'<button class="btn">{ico("filter")}Bộ lọc</button></div>'
    )


def table(data, selected=(), open_code=None, count=""):
    return (
        '<div class="tbl"><table><thead><tr><th class="ck"><span class="ck-box"></span></th><th>Đơn</th><th>Khách</th>'
        '<th>Trạng thái</th><th class="r">Thu khách</th></tr></thead>'
        f'<tbody>{rows(data, selected, open_code)}</tbody></table><div class="cards">{cards(data, selected)}</div>'
        f'<div class="foot"><span>{count}</span></div></div></div>'
    )


def bulk(n, actions, more=False):
    """actions: (chữ, làm được, tổng | None, ẩn trên điện thoại)."""
    btns = []
    for label, ok, total, hide in actions:
        of = f' <span class="of num">{ok}/{total}</span>' if total and ok != total else ""
        cls = "btn hide-phone" if hide else "btn"
        btns.append(f'<button class="{cls}">{label}{of}</button>')
    hidden = more or any(a[3] for a in actions)
    cls_more = "btn btn-sq" if more else "btn btn-sq phone-only"
    more = f'<button class="{cls_more}" aria-label="Thao tác khác">{ico("dots")}</button>' if hidden else ""
    return (
        f'<div class="bulk" role="toolbar"><span class="bulk-n">{n} đơn đã chọn</span>'
        f'<span class="bulk-acts">{"".join(btns)}{more}</span><button class="btn btn-text end">Bỏ chọn</button></div>'
    )


def steps(names, now):
    out = []
    for i, n in enumerate(names):
        if i:
            out.append("<hr>")
        cls = "done" if i < now else ("now" if i == now else "")
        mark = "✓" if i < now else str(i + 1)
        out.append(f'<span class="{cls}"><i>{mark}</i>{n}</span>')
    return f'<div class="steps">{"".join(out)}</div>'


def lines_block(n_show, total):
    ls = "".join(
        f'<div class="line">{img(i)}<span class="nm"><span class="ell" title="{nm}">{nm}</span>'
        f'<span class="small muted">{v} · SL {q}</span></span><span class="num">{p}</span></div>'
        for i, (nm, v, q, p) in enumerate(ITEMS[:n_show])
    )
    more = f'<a href="#" class="lines-more">Xem thêm {total - n_show} món</a>' if total > n_show else ""
    return f'<div class="lines">{ls}{more}</div>'


def panel(code, chip, pos, step_names, now, sections, foot, name="Nguyễn Thị Thu Trang", phone="0912 345 678"):
    return f"""<aside class="wp" aria-label="Làm việc với đơn {code}">
<div class="wp-top"><button class="btn btn-text phone-only" aria-label="Về danh sách">{ico("left")}Danh sách</button>
<span class="pos">{pos}</span><div class="end">
<button class="btn btn-sq" aria-label="Đơn trước">{ico("left")}</button><button class="btn btn-sq" aria-label="Đơn sau">{ico("right")}</button>
<button class="btn btn-text btn-sq" aria-label="Thêm">{ico("dots")}</button>
<button class="btn btn-text btn-sq hide-phone" aria-label="Đóng">{ico("x")}</button></div></div>
<div class="wp-head"><div class="row spread"><h2 class="num">{code}</h2><span class="chip {chip[0]}">{chip[1]}</span></div>
<p class="small ell" title="{name}"><b>{name}</b> · <span class="num">{phone}</span></p>
{steps(step_names, now)}</div>
<div class="wp-body">{sections}</div>
<div class="wp-foot">{foot}</div></aside>"""


def sec(title, body, now=False, action=""):
    a = f'<button class="btn btn-text">{action}</button>' if action else ""
    return f'<section class="wp-sec{" now" if now else ""}"><h3>{title}{a}</h3>{body}</section>'


ADDR = '<p>Số 12 ngõ 45 Trần Duy Hưng, phường Trung Hòa, Hà Nội</p><p class="small muted">Giao giờ hành chính · gọi trước khi giao</p>'


def money(total="1.250.000 đ", cod="1.250.000 đ"):
    return (
        '<dl class="sum"><dt>Tiền hàng</dt><dd class="num">1.220.000 đ</dd><dt>Phí giao khách trả</dt><dd class="num">30.000 đ</dd>'
        f'<dt class="total">Thu khách (COD)</dt><dd class="total num">{cod}</dd></dl>'
    )


NEXT = '<label class="next"><span class="box on"></span>Xong thì mở đơn kế tiếp</label>'
STEPS = ["Xác nhận", "Gửi hãng", "Đóng gói", "Giao xong"]

# ------------------------------------------------------------------ A. Xác nhận
p_confirm = panel(
    "DH0000018", ("new", "Mới"), "1/6 trong Xác nhận", STEPS, 0,
    sec("Giao tới", ADDR, action="Sửa")
    + sec("Sản phẩm · 6 món", lines_block(3, 6), action="Sửa")
    + sec("Thanh toán", money()),
    f'<button class="btn btn-primary">Xác nhận đơn</button><button class="btn">Hủy đơn</button>{NEXT}',
)
a_sel = ("DH0000018", "DH0000016", "DH0000015", "DH0000017")
a_body = (
    head("Tất cả")
    + bulk(4, [("Xác nhận", 2, 4, False), ("Giao cho…", 4, 4, False)])
    + table(CONFIRM, a_sel, "DH0000018", "6 đơn")
)
(HERE / "a-xac-nhan.html").write_text(
    page("Xác nhận", "Đơn hàng", "don", [("Đơn hàng", 1), ("Danh sách đơn", 0)], "Đơn hàng", "Đơn", a_body, p_confirm), "utf-8")
(HERE / "a-chon-nhieu.html").write_text(
    page("Chọn nhiều", "Đơn hàng", "don", [("Đơn hàng", 1), ("Danh sách đơn", 0)], "Đơn hàng", "Đơn", a_body), "utf-8")

# ------------------------------------------------------------------ B. Gửi SPX: kiểm trước khi gửi, sửa ngay tại chỗ
def check(rows):
    return '<dl class="chk">' + "".join(
        f'<dt>{k}</dt><dd>{v}</dd><dd class="act">{f"<button class=\'btn btn-text\'>{a}</button>" if a else ""}</dd>'
        for k, v, a in rows) + "</dl>"


SHIP_CHECK = check([
    ("Người nhận", '<b>Khách demo 1</b> · <span class="num">0900 000 011</span>', "Sửa"),
    ("Địa chỉ", "Số 12 ngõ 45 Trần Duy Hưng, phường Trung Hòa, Hà Nội", "Sửa"),
    ("Thu hộ", '<span class="num">526.000 đ</span> <span class="small muted">= tổng đơn</span>', "Sửa"),
    ("Cân nặng", '<span class="num">500 g</span>', "Sửa"),
    ("Phí SPX", '<span class="num">32.000 đ</span> <span class="small muted">· shop trả</span>', ""),
])
p_ship = panel(
    "DH0000010", ("", "Chưa gửi hãng"), "2/5 trong Đóng gói", STEPS, 1,
    sec("Kiểm trước khi gửi SPX", SHIP_CHECK, now=True)
    + sec("Sản phẩm · 1 món", lines_block(1, 1)),
    f'<button class="btn btn-primary">Gửi SPX · 32.000 đ</button>{NEXT}',
    name="Khách demo 1", phone="0900 000 011",
)
b_sel = ("DH0000011", "DH0000010", "DH0000009", "DH0000008", "DH0000007")
b_body = (
    head("Đóng gói")
    + bulk(5, [("Gửi SPX", 2, 5, False), ("In nhãn", 2, 5, False), ("Đã đóng gói", 1, 5, True)], more=True)
    + table(PACK, b_sel, "DH0000010", "5 đơn")
)
(HERE / "b-gui-hang.html").write_text(
    page("Gửi SPX", "Đơn hàng", "don", [("Đơn hàng", 1), ("Danh sách đơn", 0)], "Đơn hàng", "Đơn", b_body, p_ship), "utf-8")

# B2. Hộp hỏi lại khi gửi nhiều đơn
dlg = (
    '<div class="dlg-bg"><div class="dlg" role="dialog" aria-label="Gửi SPX 2 đơn"><h2>Gửi SPX 2 đơn?</h2>'
    '<dl class="sum"><dt><span class="num">DH0000011</span> · Phạm Hoàng Yến Nhi</dt><dd class="num">32.000 đ</dd>'
    '<dt><span class="num">DH0000010</span> · Khách demo 1</dt><dd class="num">32.000 đ</dd>'
    '<dt class="total">Tổng phí ước</dt><dd class="total num">64.000 đ</dd></dl>'
    '<p class="small muted">3 đơn còn lại đã có vận đơn nên bỏ qua. Gửi nhầm vẫn hủy được khi SPX chưa lấy hàng.</p>'
    '<div class="btns end"><button class="btn">Thôi</button><button class="btn btn-primary">Gửi 2 đơn</button></div></div></div>'
)
(HERE / "b2-hoi-lai.html").write_text(
    page("Hỏi lại", "Đơn hàng", "don", [("Đơn hàng", 1), ("Danh sách đơn", 0)], "Đơn hàng", "Đơn", b_body + dlg), "utf-8")

# ------------------------------------------------------------------ C. Đã gửi: in nhãn, đóng gói, hủy vận đơn ngay tại chỗ
shipped = (
    '<dl class="sum"><dt>Mã vận đơn SPX</dt><dd class="num">SPXVN04 1849 2203</dd>'
    '<dt>Phí</dt><dd class="num">32.000 đ</dd><dt>Nhãn</dt><dd>Chưa in</dd></dl>'
    '<p class="small muted">Gửi nhầm? <a href="#">Hủy vận đơn</a> — được khi SPX chưa lấy hàng; thông tin đơn giữ nguyên để gửi lại.</p>'
)
p_pack = panel(
    "DH0000009", ("", "Chờ in nhãn"), "3/5 trong Đóng gói", STEPS, 2,
    sec("In nhãn và đóng gói", shipped, now=True)
    + sec("Sản phẩm cần nhặt · 6 món", lines_block(6, 6))
    + sec("Giao tới", ADDR),
    f'<button class="btn btn-primary">In nhãn</button><button class="btn">Đã đóng gói</button>{NEXT}',
    name="Nguyễn Hoàng Bảo Ngọc Trâm Anh (shop sỉ Hà Đông)", phone="0900 000 681",
)
result = (
    '<div class="result" role="status"><div class="result-h">'
    f'{ico("alert")}<span><b>Đã gửi SPX 2 đơn.</b> 1 đơn chưa rõ kết quả.</span>'
    '<button class="btn btn-text">Đóng</button></div>'
    '<ul><li><a href="#" class="num">DH0000011</a><span>SPX chưa trả lời. CRM đang tra lại, không tự gửi lần nữa để tránh trùng vận đơn.</span></li></ul></div>'
)
c_body = head("Đóng gói") + result + table(PACK, (), "DH0000009", "5 đơn")
(HERE / "c-dong-goi.html").write_text(
    page("Đóng gói", "Đơn hàng", "don", [("Đơn hàng", 1), ("Danh sách đơn", 0)], "Đơn hàng", "Đơn", c_body, p_pack), "utf-8")

# ------------------------------------------------------------------ E. Vừa hủy vận đơn: quay về bước gửi, mọi thứ giữ nguyên
p_redo = panel(
    "DH0000010", ("", "Chưa gửi hãng"), "2/5 trong Đóng gói", STEPS, 1,
    '<div class="result ok" role="status"><div class="result-h">' + ico("check")
    + '<span><b>Đã hủy vận đơn SPXVN04 1849 2203.</b> Thông tin giữ nguyên — sửa chỗ sai rồi gửi lại.</span></div></div>'
    + sec("Kiểm trước khi gửi SPX", SHIP_CHECK, now=True)
    + sec("Sản phẩm · 1 món", lines_block(1, 1)),
    f'<button class="btn btn-primary">Gửi lại SPX · 32.000 đ</button>{NEXT}',
    name="Khách demo 1", phone="0900 000 011",
)
(HERE / "e-gui-lai.html").write_text(
    page("Gửi lại", "Đơn hàng", "don", [("Đơn hàng", 1), ("Danh sách đơn", 0)], "Đơn hàng", "Đơn",
         head("Đóng gói") + table(PACK, (), "DH0000010", "5 đơn"), p_redo), "utf-8")

# ------------------------------------------------------------------ D. Kho › Đóng gói dùng lại cùng component
KHO = [
    ("DH0000009", "SPXVN04 1849 551", "Nguyễn Hoàng Bảo Ngọc Trâm Anh (shop sỉ Hà Đông)", "6 món", ("", "Chưa in nhãn"), "400.500 đ", "SPX"),
    ("DH0000008", "SPXVN04 5512 22", "Lý Thu Thảo", "2 món", ("", "Đã in nhãn"), "1.090.000 đ", "SPX"),
    ("DH0000006", "SPXVN04 1849 102", "Mai Phương Thảo", "1 món", ("", "Đang đóng gói"), "359.000 đ", "SPX"),
    ("DH0000005", "SPXVN04 1849 087", "Trịnh Kim Chi", "3 món", ("", "Chưa in nhãn"), "1.180.000 đ", "SPX"),
]


def kho_rows(selected, open_code):
    out = []
    for code, wb, name, items, (tone, st), cod, carrier in KHO:
        ck = "ck-box on" if code in selected else "ck-box"
        cls = ' class="open"' if code == open_code else ""
        out.append(
            f'<tr{cls}><td class="ck"><span class="{ck}"></span></td>'
            f'<td><div class="two"><a href="#" class="num" style="font-weight:600">{code}</a><span class="small muted num">{wb}</span></div></td>'
            f'<td style="max-width:220px"><div class="two"><span class="ell" title="{name}">{name}</span><span class="small muted">{carrier} · {items}</span></div></td>'
            f'<td><span class="chip {tone}">{st}</span></td><td class="r num">{cod}</td></tr>'
        )
    return "".join(out)


def kho_cards(selected):
    return "".join(
        f'<div class="ocard"><div class="row spread"><span class="row"><span class="{"ck-box on" if c in selected else "ck-box"}"></span><b class="num">{c}</b></span><span class="chip {t}">{s}</span></div>'
        f'<div class="ell">{n}</div><div class="row spread"><span class="small muted">{ca} · {it}</span><b class="num">{cod}</b></div></div>'
        for c, wb, n, it, (t, s), cod, ca in KHO
    )


k_sel = ("DH0000009", "DH0000008", "DH0000005")
k_body = (
    '<div class="ph"><div class="ph-row"><h1>Đóng gói</h1></div><p class="ph-meta">Vận đơn chờ hãng lấy · Kho Hà Nội</p></div>'
    f'<div class="stack" style="--gap:var(--space-md)"><div class="filters"><div class="field period">Kho Hà Nội<span class="chev">{ico("chev")}</span></div>'
    f'<div class="field grow">{ico("search")}Mã đơn, mã vận đơn</div></div>'
    + bulk(3, [("In nhãn", 2, 3, False), ("Đã đóng gói", 3, 3, False)], more=True)
    + '<div class="tbl"><table><thead><tr><th class="ck"><span class="ck-box"></span></th><th>Đơn · vận đơn</th><th>Khách</th><th>Đóng gói</th><th class="r">Thu hộ</th></tr></thead>'
    f'<tbody>{kho_rows(k_sel, "DH0000009")}</tbody></table><div class="cards">{kho_cards(k_sel)}</div>'
    '<div class="foot"><span>4 vận đơn</span></div></div></div>'
)
(HERE / "d-kho-dong-goi.html").write_text(
    page("Kho · Đóng gói", "Kho", "pack", [("Kho", 1), ("Đóng gói", 0)], "Đóng gói", "Thêm", k_body,
         p_pack.replace("3/5 trong Đóng gói", "1/4 vận đơn chờ lấy")), "utf-8")
print("ok")
