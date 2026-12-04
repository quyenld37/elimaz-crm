"""Dựng 3 trang mockup ux-0312 (Danh sách đơn, Chi tiết đơn, Tồn kho) dùng chung khung. Chạy: python3 build.py.

Dữ liệu là dữ liệu minh họa (tên, SĐT, số tiền bịa nhưng giống thật), có ca khó: tên khách rất dài, nhiều trạng thái,
số đếm 99+, sản phẩm ngừng bán.
"""
import pathlib

HERE = pathlib.Path(__file__).parent

ICONS = {
    "home": '<path d="M3 10.5 12 3l9 7.5V21H3z"/><path d="M9 21v-6h6v6"/>',
    "chat": '<path d="M4 5h16v11H8l-4 4z"/>',
    "bag": '<path d="M5 8h14l-1 13H6z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
    "truck": '<path d="M2 6h12v10H2z"/><path d="M14 10h4l3 3v3h-7"/><circle cx="6" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
    "video": '<path d="M3 6h12v12H3z"/><path d="m15 10 6-3v10l-6-3"/>',
    "shirt": '<path d="M8 3 3 6l2 4 2-1v12h10V9l2 1 2-4-5-3a4 4 0 0 1-8 0z"/>',
    "box": '<path d="m12 3 9 5v8l-9 5-9-5V8z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
    "user": '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    "tag": '<path d="M3 3h8l10 10-8 8L3 11z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
    "globe": '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    "card": '<path d="M3 6h18v12H3z"/><path d="M3 10h18"/>',
    "chart": '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    "gear": '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>',
    "search": '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
    "bell": '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
    "menu": '<path d="M4 6h16M4 12h16M4 18h16"/>',
    "plus": '<path d="M12 5v14M5 12h14"/>',
    "dots": '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
    "chev": '<path d="m6 9 6 6 6-6"/>',
    "right": '<path d="m9 6 6 6-6 6"/>',
    "alert": '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17v.5"/>',
    "filter": '<path d="M3 5h18l-7 8v6l-4-2v-4z"/>',
    "check": '<path d="m5 12 5 5 9-10"/>',
}


def ico(name, extra=""):
    return f'<svg class="ico {extra}" viewBox="0 0 24 24" aria-hidden="true">{ICONS[name]}</svg>'


NAV = [
    (None, [("home", "Tổng quan", None, False), ("chat", "Hộp chat", ("21", False), False),
            ("bag", "Đơn hàng", ("7", False), True), ("truck", "Giao hàng", ("3", True), False),
            ("video", "Live", None, False)]),
    ("Hàng hóa", [("shirt", "Sản phẩm", None, False), ("box", "Kho", None, False)]),
    ("Khách và bán", [("user", "Khách hàng", None, False), ("tag", "Khuyến mãi", None, False),
                      ("globe", "Website", None, False)]),
    ("Tiền và số liệu", [("card", "Tiền COD", None, False), ("chart", "Báo cáo", None, False)]),
]

SUBS = {
    "Đơn hàng": [("Danh sách đơn", "don"), ("Đơn trùng", None), ("Yêu cầu về đơn hàng", None)],
    "Kho": [("Tồn kho", "kho"), ("Đóng gói", None), ("Nhận hàng hoàn", None), ("Phiếu kho", None), ("Kiểm kho", None), ("Nhà cung cấp", None)],
}


def side(active_group, active_sub):
    out = ['<aside class="side"><div class="logo">ELIMAZ<small>CRM</small></div>']
    for head, items in NAV:
        out.append('<nav class="nav">')
        if head:
            out.append(f'<div class="nav-h">{head}</div>')
        for icon, label, cnt, _ in items:
            on = " on" if label == active_group and not SUBS.get(label) else ""
            c = ""
            if cnt:
                c = f'<span class="cnt{" hot" if cnt[1] else ""}">{cnt[0]}</span>'
            out.append(f'<a class="{on.strip()}" href="#">{ico(icon)}<span>{label}</span>{c}</a>')
            if label == active_group and label in SUBS:
                for sl, key in SUBS[label]:
                    cls = "sub on" if key == active_sub else "sub"
                    extra = '<span class="cnt">7</span>' if sl == "Yêu cầu về đơn hàng" else ""
                    out.append(f'<a class="{cls}" href="#"><span>{sl}</span>{extra}</a>')
        out.append("</nav>")
    out.append(f'<nav class="nav"><a href="#">{ico("gear")}<span>Cài đặt</span><span class="cnt hot">2</span></a></nav>')
    out.append("</aside>")
    return "".join(out)


def top(crumbs, phone_title):
    parts = []
    for i, (label, link) in enumerate(crumbs):
        if i:
            parts.append('<span class="hide-s">/</span>')
        parts.append(f'<a class="hide-s" href="#">{label}</a>' if link else f'<b class="hide-s">{label}</b>')
    return (
        '<header class="top">'
        f'<button class="iconbtn phone-only" aria-label="Mở menu">{ico("menu")}</button>'
        f'<div class="crumb">{"".join(parts)}<span class="phone-only">{phone_title}</span></div>'
        f'<div class="search">{ico("search")}<span>Tìm đơn, khách, mã sản phẩm</span><kbd>⌘K</kbd></div>'
        f'<button class="iconbtn" aria-label="Thông báo">{ico("bell")}<span class="dot"></span></button>'
        "</header>"
    )


def tabbar(active):
    items = [("home", "Tổng quan", None), ("chat", "Chat", "21"), ("bag", "Đơn", "7"), ("truck", "Giao", "3"), ("menu", "Thêm", None)]
    out = ['<nav class="tabbar">']
    for icon, label, cnt in items:
        c = f'<span class="cnt{" hot" if label == "Giao" else ""}">{cnt}</span>' if cnt else ""
        out.append(f'<a class="{"on" if label == active else ""}" href="#">{ico(icon)}{label}{c}</a>')
    out.append("</nav>")
    return "".join(out)


def page(title, group, sub, crumbs, phone_title, tab, body):
    return f"""<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title} · mockup ux-0312</title><link rel="stylesheet" href="he-thong.css">
<style>.phone-only{{display:none}}@media (max-width:999px){{.phone-only{{display:inline-flex}}}}</style></head>
<body><div class="app">{side(group, sub)}<div class="stack" style="--gap:0">{top(crumbs, phone_title)}
<main class="main">{body}</main>{tabbar(tab)}</div></div></body></html>"""


TONES = ["#d8c6b6", "#8d8079", "#e9e1d8", "#b9a294", "#59504b", "#cfd3cc", "#c9b7a9"]


def thumbs(n, start=0, size=""):
    shown = min(n, 2)
    t = "".join(f'<span class="thumb {size}" style="background:{TONES[(start + i) % len(TONES)]}"></span>' for i in range(shown))
    more = f'<span class="more">+{n - shown}</span>' if n > shown else ""
    return f'<span class="thumbs">{t}{more}</span>'


# ---------------------------------------------------------------- Danh sách đơn
ORDERS = [
    ("DH24120318", "Facebook · Live", "Nguyễn Thị Thu Trang", "0912 345 678", None, 3, ("", "Đang xác nhận"), "1.250.000 đ", "COD", "Lan", "14:20"),
    ("DH24120317", "Facebook · Tin nhắn", "Trần Ngọc Bảo Châu Nguyễn Hoàng Phương Linh", "0987 112 908", "Hay hoàn", 2, ("danger", "Chờ duyệt giảm giá"), "2.380.000 đ", "COD", "Lan", "14:05"),
    ("DH24120316", "Website", "Lê Mai Anh", "0903 556 221", None, 1, ("warn", "Chờ khách xác nhận"), "690.000 đ", "Đã chuyển khoản", "Hoa", "13:48"),
    ("DH24120315", "Website", "Võ Thanh Hương", "0938 004 517", None, 4, ("new", "Mới"), "3.120.000 đ", "COD", "Chưa ai nhận", "13:31"),
    ("DH24120314", "Facebook · Live", "Đặng Thu Hà", "0976 803 144", None, 2, ("danger", "Hết hàng"), "1.540.000 đ", "COD", "Hoa", "12:10"),
    ("DH24120313", "Tại quầy", "Bùi Minh Châu", "0868 220 931", None, 1, ("", "Đang xác nhận"), "459.000 đ", "Đã chuyển khoản", "Lan", "11:52"),
    ("DH24120312", "Facebook · Tin nhắn", "Phạm Hoàng Yến Nhi", "0352 779 006", None, 1, ("off", "Nháp"), "820.000 đ", "COD", "Hoa", "10:37"),
]


def order_rows():
    rows = []
    for i, (code, src, name, phone, tag, n, (tone, st), money, pay, who, at) in enumerate(ORDERS):
        t = f' <span class="tag">{tag}</span>' if tag else ""
        rows.append(
            f'<tr><td class="ck"><span class="ck-box"></span></td>'
            f'<td><div class="two"><a href="#" class="num" style="font-weight:700">{code}</a><span class="small muted">{src}</span></div></td>'
            f'<td style="max-width:280px"><div class="two"><span class="row" style="--gap:6px"><span class="ell" title="{name}">{name}</span>{t}</span><span class="small muted num">{phone}</span></div></td>'
            f"<td>{thumbs(n, i)}</td>"
            f'<td><span class="chip {tone}">{st}</span></td>'
            f'<td class="r"><div class="two"><b class="num">{money}</b><span class="small muted">{pay}</span></div></td>'
            f'<td class="{"muted" if who == "Chưa ai nhận" else ""}">{who}</td>'
            f'<td class="num muted">{at}</td>'
            f'<td class="r" style="width:52px"><button class="btn btn-text btn-sq" aria-label="Thao tác">{ico("dots")}</button></td></tr>'
        )
    return "".join(rows)


def order_cards():
    out = []
    for i, (code, src, name, phone, tag, n, (tone, st), money, pay, who, at) in enumerate(ORDERS):
        t = f'<span class="tag">{tag}</span>' if tag else ""
        out.append(
            '<div class="ocard">'
            f'<div class="row spread"><b class="num">{code}</b><span class="chip {tone}">{st}</span></div>'
            f'<div class="row" style="--gap:6px"><span class="ell" title="{name}">{name}</span>{t}</div>'
            f'<div class="row spread"><span class="small muted num">{phone} · {n} món · {at}</span><b class="num">{money}</b></div>'
            "</div>"
        )
    return "".join(out)


don_body = f"""
<div class="ph"><div class="ph-row"><h1>Đơn hàng</h1>
<div class="btns"><button class="btn btn-primary">{ico("plus")}Lên đơn</button></div></div>
<p class="ph-meta">Cập nhật 14:22 · tự làm mới mỗi 30 giây</p></div>
<div class="stack" style="--gap:var(--space-md)">
<nav class="tabs"><a class="on" href="#">Xác nhận <span class="cnt">12</span></a><a href="#">Đóng gói <span class="cnt">8</span></a><a href="#">Đang chuyển <span class="cnt">46</span></a><a href="#">Thành công</a><a href="#">Chuyển hoàn <span class="cnt">3</span></a><a href="#">Hủy</a><a href="#">Tất cả</a></nav>
<div class="filters"><div class="field period">7 ngày qua<span class="chev">{ico("chev")}</span></div>
<div class="field grow">{ico("search")}Mã đơn, SĐT hoặc 4 số cuối, tên khách</div>
<button class="btn">{ico("filter")}Bộ lọc</button></div>
<div class="quick"><span class="qchip on">Tất cả <span class="cnt">12</span></span><span class="qchip">Chờ duyệt giảm giá <span class="cnt">1</span></span><span class="qchip">Hết hàng <span class="cnt">1</span></span><span class="qchip">Chờ khách <span class="cnt">3</span></span><span class="qchip">Nháp <span class="cnt">2</span></span></div>
<div class="tbl"><table><thead><tr><th class="ck"><span class="ck-box"></span></th><th>Đơn</th><th>Khách</th><th>Món</th><th>Trạng thái</th><th class="r">Thu khách</th><th>Phụ trách</th><th>Lúc</th><th></th></tr></thead>
<tbody>{order_rows()}</tbody></table><div class="cards">{order_cards()}</div>
<div class="foot"><span>7 trên 12 đơn</span><a href="#">Xem thêm</a></div></div></div>
"""

# ---------------------------------------------------------------- Chi tiết đơn
LINES = [
    ("Đầm suông cổ vuông tay phồng", "Màu kem · size M · DAM0412-KEM-M", "890.000 đ", 1, "890.000 đ", 0),
    ("Chân váy chữ A xếp ly dáng dài qua gối vải tuyết mưa cao cấp", "Màu đen · size S · CV0233-DEN-S", "650.000 đ", 2, "1.300.000 đ", 4),
    ("Áo sơ mi lụa cổ đức", "Màu trắng · size M · SM0118-TRA-M", "540.000 đ", 1, "540.000 đ", 2),
]


def line_rows():
    return "".join(
        f'<tr><td><div class="row" style="--gap:var(--space-ms)"><span class="thumb lg" style="background:{TONES[t]}"></span>'
        f'<div class="two" style="min-width:0"><span class="ell" style="font-weight:600" title="{n}">{n}</span><span class="small muted">{v}</span></div></div></td>'
        f'<td class="r num">{p}</td><td class="r num">{q}</td><td class="r num"><b>{s}</b></td></tr>'
        for n, v, p, q, s, t in LINES
    )


def line_cards():
    return "".join(
        f'<div class="ocard"><div class="row" style="--gap:var(--space-ms);align-items:flex-start"><span class="thumb lg" style="background:{TONES[t]}"></span>'
        f'<div class="two" style="flex:1;min-width:0"><span class="ell" style="font-weight:600">{n}</span><span class="small muted">{v}</span>'
        f'<div class="row spread"><span class="small muted num">{p} × {q}</span><b class="num">{s}</b></div></div></div></div>'
        for n, v, p, q, s, t in LINES
    )


chi_tiet_body = f"""
<div class="ph"><div class="ph-row"><div class="row" style="--gap:var(--space-ms)"><h1 class="num">DH24120317</h1><span class="chip danger">Chờ duyệt giảm giá</span></div>
<div class="btns"><button class="btn hide-phone">Sửa đơn</button><button class="btn btn-primary">Duyệt giảm giá</button><button class="btn btn-sq" aria-label="Thêm thao tác">{ico("dots")}</button></div></div>
<p class="ph-meta">Tạo 14:05 · 03/12 bởi Lan · Facebook · Tin nhắn</p></div>
<div class="steps"><span class="done"><i>{ico("check")}</i>Tạo đơn</span><hr><span class="now"><i>2</i>Xác nhận</span><hr><span><i>3</i>Gửi hãng</span><hr><span><i>4</i>Giao xong</span></div>
<div class="notice warn">{ico("alert")}<div class="stack" style="--gap:2px"><b>Giảm 15% vượt mức nhân viên được tự duyệt (10%).</b><span>Quản lý duyệt xong thì đơn mới xác nhận được. Lan ghi lý do: khách quen, mua lần thứ 14.</span></div></div>
<div class="detail">
<div class="stack" style="--gap:var(--space-lg)">
<section class="card"><div class="card-h"><h2>Sản phẩm</h2><span class="small muted">3 dòng · 4 món</span></div>
<div class="tbl"><table><thead><tr><th>Sản phẩm</th><th class="r">Đơn giá</th><th class="r">SL</th><th class="r">Thành tiền</th></tr></thead><tbody>{line_rows()}</tbody></table><div class="cards">{line_cards()}</div></div></section>
<section class="card"><h2>Thanh toán</h2><dl class="kv">
<dt>Tạm tính</dt><dd class="num">2.730.000 đ</dd><dt>Giảm 15% (chờ duyệt)</dt><dd class="num">−409.500 đ</dd>
<dt>Phí ship báo khách</dt><dd class="num">35.000 đ</dd><dt>Đã chuyển khoản trước</dt><dd class="num">0 đ</dd>
<dt class="total">Thu khách (COD)</dt><dd class="total num">2.355.500 đ</dd></dl></section>
</div>
<div class="stack" style="--gap:var(--space-lg)">
<section class="card"><div class="card-h"><h2>Khách</h2><a class="small" href="#">Hồ sơ</a></div>
<div class="stack" style="--gap:var(--space-xs)"><b class="ell" title="Trần Ngọc Bảo Châu Nguyễn Hoàng Phương Linh">Trần Ngọc Bảo Châu Nguyễn Hoàng Phương Linh</b>
<div class="row" style="--gap:var(--space-sm)"><span class="small muted num">0987 112 908</span><span class="tag">Hay hoàn</span></div></div>
<div class="mini"><div><span class="label">Đơn</span><b>14</b></div><div><span class="label">Hoàn</span><b>4</b></div><div><span class="label">Tỷ lệ hoàn</span><b>29%</b></div></div>
<p class="small muted">Đã chi 8.450.000 đ · mua gần nhất 21/11</p></section>
<section class="card"><div class="card-h"><h2>Giao tới</h2><a class="small" href="#">Sửa</a></div>
<p>Số 18 ngõ 102 Trường Chinh, Phương Mai, Đống Đa, Hà Nội</p>
<div class="stack" style="--gap:2px"><span class="label">Ghi chú cho hãng</span><span class="small">Gọi trước 30 phút, giờ hành chính.</span></div></section>
<section class="card"><div class="card-h"><h2>Vận chuyển</h2><span class="chip off">Chưa gửi hãng</span></div>
<p class="small muted">Gửi được sau khi đơn xác nhận. Hãng mặc định: Viettel Post.</p></section>
</div></div>
"""

# ---------------------------------------------------------------- Tồn kho
STOCK = [
    ("Đầm suông cổ vuông tay phồng", "DAM0412 · 12 mã", None, 64, 70, 1, 4, 1, 59),
    ("Chân váy chữ A xếp ly dáng dài qua gối vải tuyết mưa cao cấp bản giới hạn", "CV0233 · 8 mã · 2 mã hết", ("warn", "Sắp hết"), 9, 12, 0, 5, 2, 4),
    ("Áo sơ mi lụa cổ đức", "SM0118 · 10 mã", None, 38, 40, 0, 2, 0, 36),
    ("Quần ống rộng cạp cao", "QU0091 · 6 mã · thiếu so với phần giữ", ("danger", "Thiếu 3"), 2, 2, 0, 5, 0, 0),
    ("Áo khoác dạ dáng dài", "AK0007 · 4 mã", ("off", "Ngừng bán"), 0, 0, 0, 0, 0, 0),
]


def stock_rows():
    out = []
    for i, (n, sku, chip, ton, kho, loi, giu, giao, ban) in enumerate(STOCK):
        c = f'<span class="chip {chip[0]}">{chip[1]}</span>' if chip else ""
        out.append(
            f'<tr><td style="width:40px;padding-right:0"><button class="btn btn-text btn-sq" style="height:32px;width:32px" aria-label="Mở các mã">{ico("right")}</button></td>'
            f'<td style="max-width:420px"><div class="row" style="--gap:var(--space-ms)"><span class="thumb" style="background:{TONES[i]}"></span>'
            f'<div class="two" style="min-width:0"><span class="ell" style="font-weight:600" title="{n}">{n}</span><span class="small muted">{sku}</span></div></div></td>'
            f"<td>{c}</td>"
            + "".join(f'<td class="r num">{v}</td>' for v in (ton, kho, loi, giu, giao))
            + f'<td class="r num"><b>{ban}</b></td></tr>'
        )
    return "".join(out)


def stock_cards():
    out = []
    for i, (n, sku, chip, ton, kho, loi, giu, giao, ban) in enumerate(STOCK):
        c = f'<span class="chip {chip[0]}">{chip[1]}</span>' if chip else ""
        out.append(
            f'<div class="ocard"><div class="row" style="--gap:var(--space-ms);align-items:flex-start"><span class="thumb" style="background:{TONES[i]}"></span>'
            f'<div class="two" style="flex:1;min-width:0"><div class="row spread"><span class="ell" style="font-weight:600">{n}</span>{c}</div><span class="small muted">{sku}</span>'
            f'<div class="row spread"><span class="small muted num">Giữ {giu} · Lỗi {loi}</span>'
            f'<span class="num">Có thể bán <b>{ban}</b></span></div></div></div></div>'
        )
    return "".join(out)


kho_body = f"""
<div class="ph"><div class="ph-row"><h1>Tồn kho</h1>
<div class="btns"><button class="btn hide-phone">Kiểm kho</button><button class="btn btn-primary">Tạo phiếu kho</button><button class="btn btn-sq phone-only" aria-label="Thêm thao tác">{ico("dots")}</button></div></div>
<p class="ph-meta">Kho Cầu Giấy · cập nhật 14:22 · <a href="#">Cách tính "Có thể bán"</a></p></div>
<div class="stats"><div class="stat"><span class="label">Có thể bán</span><b>1.284</b><span class="small muted">cái · 312 mã</span></div>
<div class="stat"><span class="label">Tạm giữ cho đơn</span><b>86</b><span class="small muted">cái</span></div>
<div class="stat"><span class="label">Hết hàng</span><b>23</b><span class="small muted">mã</span></div>
<div class="stat warn"><span class="label">Thiếu so với phần giữ</span><b>7</b><span class="small">mã · cần nhập hoặc hủy giữ</span></div></div>
<div class="stack" style="--gap:var(--space-md)">
<nav class="tabs"><a class="on" href="#">Tất cả <span class="cnt">312</span></a><a href="#">Sắp hết <span class="cnt">41</span></a><a href="#">Hết hàng <span class="cnt">23</span></a><a href="#">Thiếu so với phần giữ <span class="cnt">7</span></a></nav>
<div class="filters"><div class="field period">Kho Cầu Giấy<span class="chev">{ico("chev")}</span></div>
<div class="field grow">{ico("search")}SKU, barcode, mã mẫu hoặc tên</div>
<div class="btns"><span class="qchip on">Theo mẫu</span><span class="qchip">Theo mã</span></div></div>
<div class="tbl"><table><thead><tr><th></th><th>Mẫu</th><th></th><th class="r">Tồn</th><th class="r">Trong kho</th><th class="r">Lỗi</th><th class="r">Tạm giữ</th><th class="r">Đang giao</th><th class="r">Có thể bán</th></tr></thead>
<tbody>{stock_rows()}</tbody></table><div class="cards">{stock_cards()}</div>
<div class="foot"><span>5 trên 312 mẫu</span><a href="#">Xem thêm</a></div></div></div>
"""

for fname, args in {
    "don.html": ("Danh sách đơn", "Đơn hàng", "don", [("Đơn hàng", True), ("Danh sách đơn", False)], "Đơn hàng", "Đơn", don_body),
    "don-chi-tiet.html": ("Chi tiết đơn", "Đơn hàng", "don", [("Đơn hàng", True), ("DH24120317", False)], "DH24120317", "Đơn", chi_tiet_body),
    "ton-kho.html": ("Tồn kho", "Kho", "kho", [("Kho", True), ("Tồn kho", False)], "Tồn kho", "Thêm", kho_body),
}.items():
    (HERE / fname).write_text(page(*args), encoding="utf-8")
    print("viết", fname)
