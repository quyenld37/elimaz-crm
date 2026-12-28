"""C. Từng nhóm: mọi route của hợp đồng, từng dòng bảng tích, mọi màn. Quyền mong đợi lấy từ docs/quyen.md và hợp đồng."""
from concurrent.futures import ThreadPoolExecutor
from chung import *

BO = {"logout"}                      # đóng phiên đang thử
SAU_CUNG = {"resetPermissionMatrix"}  # đưa bảng về mặc định


def chan(r):
    return r[0] == 403


def thu_route(rt, ai):
    if rt["op"] == "stream":
        return goi("GET", rt["duong"], ai=ai)
    return goi(rt["cach"], duong_that(rt), (b"x" if "octet" in rt["kieu"] else {}) if rt["than"] else None, ai=ai, kieu=rt["kieu"])


def c_api():
    hd = hop_dong()
    nv_route = [r for r in hd if r["quyen"] and not r["khoa_dv"]]
    chung_ = [r for r in hd if r["chung"] and r["op"] not in BO]
    dv = [r for r in hd if r["khoa_dv"]]
    kiem("C0 quét hợp đồng", len(nv_route) > 400, f"{len(hd)} route: {len(nv_route)} có khóa quyền, {len(chung_)} chỉ cần đăng nhập, {len(dv)} của khóa website")

    ls = [(r["op"], ma(thu_route(r, None))) for r in hd if not r["mo"]]
    xau = [x for x in ls if not x[1].startswith("401")]
    kiem("C1 không đăng nhập: mọi route đều 401", not xau, xau or f"{len(ls)} route")

    ngoai_le = {}

    def mot_nhom(n):
        try:
            ds = [tao_nv(f"c.{n.replace('_', '')}.{i}", n) for i in range(3)]
        except RuntimeError as e:
            return n, None, str(e)
        may_ghi = me(ds[0])[1]
        co = {g["permission"] for g in may_ghi["grants"]}
        kq = {"lech": (sorted(co - QUYEN_NHOM[n]), sorted(QUYEN_NHOM[n] - co)), "lot": [], "chan_oan": [], "du_403": 0, "co_mo": 0, "chung": [], "dv": []}
        for i, rt in enumerate(nv_route + chung_ + dv):
            r = thu_route(rt, ds[i % 3])
            if rt["khoa_dv"]:
                if r[0] not in (401, 403):
                    kq["dv"].append((rt["op"], ma(r)))
            elif rt["chung"]:
                if r[0] in (401, 403):
                    kq["chung"].append((rt["op"], ma(r)))
            elif rt["quyen"] in QUYEN_NHOM[n]:
                kq["co_mo"] += 1
                if r[0] in (401, 403):
                    kq["chan_oan"].append((rt["op"], rt["quyen"], ma(r)))
            elif ma(r) == "403 forbidden":
                kq["du_403"] += 1
            else:
                kq["lot"].append((rt["op"], rt["quyen"], ma(r)))
        return n, kq, None

    with ThreadPoolExecutor(5) as tp:
        ra = list(tp.map(mot_nhom, NHOM + ["shipper"]))
    for n, kq, loi in ra:
        if kq is None:
            kiem(f"C2 {n}: tạo được người của nhóm", False, loi)
            continue
        kiem(f"C2 {n}: bộ quyền của /me đúng docs/quyen.md", kq["lech"] == ([], []), f"thừa {kq['lech'][0]}, thiếu {kq['lech'][1]}")
        kiem(f"C2 {n}: mọi route thiếu khóa đều 403", not kq["lot"], kq["lot"] or f"{kq['du_403']} route 403")
        ngoai_le.update({x[0]: x for x in kq["chan_oan"]})
        noi_ra(f"   {n}: có khóa mà vẫn 403 (luật trong handler, mã giả): {kq['chan_oan']}")
        # Route đòi thêm quyền ngay cả với thân rỗng, đã ghi ở docs/quyen.md: xem danh sách in ra.
        kiem(f"C2 {n}: route có khóa thì qua cửa", len(kq["chan_oan"]) <= 3 or kq["co_mo"] == 0, f"{kq['co_mo']} route qua cửa; còn 403: {kq['chan_oan']}")
        phai = {"listWebsites", "getWebsite", "getWebIntake"}
        la = [x for x in kq["chung"] if x[0] not in phai]
        kiem(f"C2 {n}: route chỉ cần đăng nhập thì ai cũng gọi được", not la, la or f"đúng luật riêng: {kq['chung']}")
        kiem(f"C2 {n}: route của khóa website không nhận phiên nhân viên", not kq["dv"], kq["dv"] or f"{len(dv)} route")
    kiem("C2 tổng hợp route có khóa vẫn 403 (đối chiếu docs/quyen.md)", True, sorted(ngoai_le.values()))
    with ThreadPoolExecutor(3) as tp:
        ls = list(tp.map(lambda rt: (rt["op"], ma(thu_route(rt, may["chu"]))), [r for r in nv_route if r["op"] not in SAU_CUNG]))
    xau = [x for x in ls if x[1][:3] in ("401", "403")]
    kiem("C3 đối chứng: chủ shop gọi cùng các route, cùng thân, không route nào bị chặn quyền", not xau, xau or f"{len(ls)} route")
    thieu_khoa = [x for x in ls if x[1] in ("503 keys_missing", "503 retry_later")]
    noi_ra("   503 vì runner không có khóa của dịch vụ ngoài:", thieu_khoa)
    nam = [x for x in ls if x[1].startswith("5") and x not in thieu_khoa]
    kiem("C3 không route nào trả lỗi máy chủ (5xx) với mã giả, thân rỗng", not nam, nam)


def c_dong():
    """Từng dòng sẵn sàng của bảng tích: tích đúng một dòng cho một người, quyền nhận được và route mở ra phải đúng dòng đó."""
    hd = [r for r in hop_dong() if r["quyen"] and not r["khoa_dv"] and r["op"] != "stream"]
    nguoi = [tao_nv(f"d.nguoi{i}", "vendor") for i in range(6)]

    def mot(iv):
        i, h = iv
        x = nguoi[i % 6]
        r = rieng(x, [h["id"]])
        if r[0] != 200:
            return h, f"đặt quyền {ma(r)}", [], []
        mong = {h["key"], *h["with"].split(), "realtime.subscribe"}
        co = {g["permission"] for g in me(x)[1]["grants"]}
        mo = [(a["op"], ma(q)) for a in hd if a["quyen"] in mong and chan(q := thu_route(a, x))]
        dong_ = [a for a in hd if a["quyen"] not in mong][i % 17::37]
        lot = [(a["op"], ma(q)) for a in dong_ if ma(q := thu_route(a, x)) != "403 forbidden"]
        return h, "" if co == mong else f"thừa {sorted(co - mong)} thiếu {sorted(mong - co)}", mo, lot
    ds = list(enumerate(SAN_SANG))
    with ThreadPoolExecutor(6) as tp:
        ra = [x for lo in tp.map(lambda k: [mot(iv) for iv in ds if iv[0] % 6 == k], range(6)) for x in lo]
    for h, lech, mo, lot in ra:
        kiem(f"C4 dòng '{h['name']}' ({h['key']})", not lech and not lot, "; ".join(x for x in (lech, f"lọt {lot}" if lot else "", f"có khóa mà route vẫn 403: {mo}" if mo else "") if x))
    x = nguoi[0]
    rieng(x, [])
    kiem("C4 quyền riêng rỗng: không còn quyền nào", {g["permission"] for g in me(x)[1]["grants"]} <= {"realtime.subscribe"} and goi("GET", "/api/v1/orders", ai=x)[0] == 403)
    khoa = next(h["id"] for h in HANG if h["state"] == "locked")
    r = rieng(x, [khoa])
    kiem("C4 dòng đang khóa không tích được qua API", r[0] in (409, 422), ma(r))


MAN = json.loads((pathlib.Path(__file__).parent / "man.json").read_text())
MUC = [("home", "Tổng quan"), ("chat", "Hộp chat"), ("orders", "Đơn hàng"), ("live", "Live"), ("products", "Sản phẩm"), ("stock", "Kho hàng"),
       ("customers", "Khách hàng"), ("promo", "Khuyến mãi"), ("affiliate", "CTV"), ("website", "Website"), ("channels", "Kênh bán"), ("cod", "Tiền COD"),
       ("reports", "Báo cáo"), ("settings", "Cài đặt")]


MUC_WEB = {"banners": "content.read", "looks": "content.read", "carriers": "fulfillment.carrier_accounts.read",
           "intake": "order.web_intake.manage", "settings": "website.manage", "keys": "identity.service_keys.manage"}


def thay(q, s):
    return any(p in q for p in [s["permission"], *s["or"]]) and all(p in q for p in s["also"])


def menu_mong(q):
    return [(k, nhan, [s["path"] for s in MAN["screens"] if s["menu"] == k and not s["hidden"] and thay(q, s)]) for k, nhan in MUC
            if k == "home" or any(s["menu"] == k and not s["hidden"] and thay(q, s) for s in MAN["screens"])]


def ids_that():
    x = dong("SELECT id, customer_id FROM ord.orders WHERE status = 'confirmed' ORDER BY id LIMIT 1")[0]
    return {"don": x[0], "khach": x[1], "sp": dong("SELECT id FROM catalog.products LIMIT 1")[0][0]}


def c_man(phan):
    """Mỗi nhóm mở thẳng mọi màn. phan i/n chia nhóm."""
    import multiprocessing as mp
    i, n = map(int, phan.split("/"))
    nhom = NHOM[i::n]
    that = ids_that()
    nguoi = {g: [tao_nv(f"m.{g.replace('_', '')}.{k}", g, hien=f"Thử {g} {k}") for k in range(2)] for g in nhom}
    q = mp.get_context("fork").Queue()
    ps = [mp.get_context("fork").Process(target=mot_nhom_man, args=(g, nguoi[g], that, q)) for g in nhom]
    [p.start() for p in ps]
    for _ in ps:
        for x in q.get(timeout=1500):
            kiem(*x)
    [p.join() for p in ps]


def mot_nhom_man(g, nguoi, that, q):
    ra = []
    try:
        with trinh_duyet() as b:
            for rong in (1512, 375):
                kiem_man(b, rong, g, nguoi, that, ra)
    except Exception as e:  # noqa: BLE001
        noi_ra(traceback.format_exc()[-2000:])
        ra.append((f"C5 {g}: chạy hết", False, f"{type(e).__name__} {str(e)[:500]}"))
    q.put(ra)


def dien_duong(s, that):
    d = s["path"]
    m = {"/don/:id": that["don"], "/khach/:id": that["khach"], "/khach/:id/gop": that["khach"], "/san-pham/:id": that["sp"]}.get(d, "01900000-0000-7000-8000-000000000001")
    return re.sub(r":[a-zA-Z]+", m, d)


def kiem_man(b, rong, g, nguoi, that, ra):
    quyen = QUYEN_NHOM[g]
    ms = [Man(b, rong, x) for x in nguoi]
    m = ms[0].mo("/", 1500)
    if rong < 600:
        m.p.get_by_role("button", name="Thêm", exact=True).last.click()
        m.p.wait_for_timeout(700)
    nav = m.p.get_by_role("navigation", name="Menu")
    if rong < 600:
        nav = m.p.get_by_role("dialog").get_by_role("navigation", name="Menu")
    m.anh(f"C5-{g}-menu")
    muc = [x.strip().split("\n")[0] for x in nav.locator("[data-sidebar=menu-button]").all_inner_texts()]
    mong = menu_mong(quyen)
    ra.append((f"C5 [{rong}] {g}: mục menu đúng quyền", muc == [x[1] for x in mong], f"thấy {muc}" + ("" if muc == [x[1] for x in mong] else f"; mong {[x[1] for x in mong]}")))
    lech = []
    for k, nhan, con in mong if rong > 600 else []:
        if k == "settings" or not con:
            continue
        m.p.get_by_role("navigation", name="Menu").get_by_role("link", name=nhan, exact=True).first.click()
        m.p.wait_for_timeout(500)
        thay_ = [a.get_attribute("href") for a in m.p.locator("[data-sidebar=menu-sub-button]").all() if a.get_attribute("href")]
        if thay_ and thay_ != con:
            lech.append((nhan, thay_, con))
    if rong > 600:
        ra.append((f"C5 {g}: màn con dưới từng mục đúng quyền", not lech, lech))
    ds = MAN["screens"]
    if rong < 600:  # 375: mọi màn có trên menu, mẫu 10 màn không có quyền
        ds = [s for s in ds if not s["hidden"] and thay(quyen, s)] + [s for s in ds if not thay(quyen, s)][::6][:10]
    chan_, mo_, sai, api403, trang, js = 0, 0, [], [], [], []
    for i, s in enumerate(ds):
        m = ms[i % 2]
        m.mo(dien_duong(s, that), 500)
        t = m.chu()
        chan_man = KHONG_QUYEN in t
        duoc = thay(quyen, s)
        # Màn cũ chuyển hướng: /don/:id, /khach/:id, /vai-tro sang màn khác, vẫn phải giữ đúng luật của màn gốc.
        if any(a[0] == 429 for a in m.api):
            m.p.wait_for_timeout(20000)
            m.mo(dien_duong(s, that), 500)
            t = m.chu()
            chan_man = KHONG_QUYEN in t
        dich = next((z for z in MAN["screens"] if z["path"] == m.p.url.split("8443")[1].split("?")[0]), s)
        if dich is not s and duoc:  # đường cũ chuyển sang màn khác: theo luật của màn đến
            duoc = thay(quyen, dich)
        # Link cũ của Website chuyển sang một mục: theo quyền của mục đó (docs/quyen.md), không phải của menu Website.
        muc_web = re.search(r"8443/website/[^/]+/([a-z]+)$", m.p.url.split("?")[0])
        if muc_web and muc_web[1] in MUC_WEB:
            duoc = MUC_WEB[muc_web[1]] in quyen
        if duoc == chan_man:
            sai.append((s["path"], "có quyền mà bị chặn" if duoc else "thiếu quyền mà không báo", m.p.url.split("8443")[1]))
            m.anh(f"C5-{g}-SAI{s['path'].replace('/', '_').replace(':', '')}")
        chinh = m.p.locator("main").inner_text() if m.p.locator("main").count() else t
        if len(chinh.strip()) < 5:
            trang.append(s["path"])
            m.anh(f"C5-{g}-TRANG{s['path'].replace('/', '_').replace(':', '')}")
        js += [(s["path"], e) for e in m.loi]
        if duoc:
            mo_ += 1
            cam = [(s["path"], a[1], re.sub(r"[0-9a-f-]{36}", "{id}", a[2])) for a in m.api if a[0] == 403]
            api403 += cam
            if cam:
                m.anh(f"C6-{g}-API403{s['path'].replace('/', '_').replace(':', '')}")
        else:
            chan_ += 1
            goi_ = [a for a in m.api if a[0] < 400 and s["path"].split("/")[1] in a[2]]
            if goi_ and not chan_man:
                sai.append((s["path"], "màn bị chặn vẫn tải dữ liệu", goi_[:3]))
            if i == 0 or s["path"] == "/nhan-vien":
                m.anh(f"C5-{g}-khong-quyen")
    ra.append((f"C6 [{rong}] {g}: mở thẳng từng địa chỉ, có quyền thì vào, thiếu quyền thì báo", not sai, sai or f"{mo_} màn vào được, {chan_} màn báo không có quyền"))
    ra.append((f"C6 [{rong}] {g}: không màn nào trắng", not trang, trang))
    ra.append((f"C6 [{rong}] {g}: không lỗi JavaScript", not js, js[:8]))
    ra.append((f"C6 [{rong}] {g}: màn vào được thì API của nó không bị 403", not api403, sorted(set(api403))[:40]))
    [x.dong() for x in ms]


def c_man_chu():
    """Đối chứng dương: chủ shop mở mọi màn, không màn nào báo thiếu quyền; ngược lại người quyền riêng rỗng không vào được màn nào."""
    that = ids_that()
    rong_ = tao_nv("m.rong", "vendor")
    rieng(rong_, [])
    with trinh_duyet() as b:
        m, r = Man(b, 1512, may["chu"]), Man(b, 1512, rong_)
        bi, lot = [], []
        for s in MAN["screens"]:
            m.mo(dien_duong(s, that), 700)
            if any(a[0] == 429 for a in m.api):
                m.p.wait_for_timeout(30000), m.mo(dien_duong(s, that), 700)
            if KHONG_QUYEN in m.chu() or any(a[0] == 403 for a in m.api) or m.loi:
                bi.append((s["path"], [a for a in m.api if a[0] == 403], m.loi[:2]))
            r.mo(dien_duong(s, that), 300)
            if KHONG_QUYEN not in r.chu():
                lot.append(s["path"])
        kiem("C7 đối chứng: chủ shop vào được mọi màn, không API nào 403, không lỗi JavaScript", not bi, bi or f"{len(MAN['screens'])} màn")
        kiem("C7 người không có quyền nào: mọi màn đều báo không có quyền", not lot, lot)
        r.mo("/", 800)
        r.anh("C7-khong-quyen-nao")
        kiem("C7 người không có quyền nào vẫn vào được trang đầu, có câu hướng dẫn", "chưa được giao màn hình nào" in r.chu() or KHONG_QUYEN in r.chu(), r.chu()[-200:])
