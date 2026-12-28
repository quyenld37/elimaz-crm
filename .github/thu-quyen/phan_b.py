"""B. Chủ shop thao tác trên màn hình; mỗi việc đối chiếu bằng API và bằng chính người bị đổi."""
from chung import *

TEN = {"data_entry": "Nhập liệu", "controller": "Kiểm soát viên", "reconciler": "Đối soát viên", "accounting": "Kế toán", "store_manager": "Cửa hàng trưởng",
       "cashier": "Nhân viên thu ngân", "cs_lead": "Trưởng nhóm CSKH", "cs": "Chăm sóc khách hàng", "purchaser": "Nhân viên thu mua",
       "sales": "Nhân viên bán hàng", "stock_keeper": "Thủ kho", "stock_staff": "Nhân viên kho", "director": "Giám đốc", "vendor": "Nhà cung cấp"}


def dien(m, nhom, ten, pw, hien, kho=()):
    m.p.locator("#nv-nhom").click()
    m.p.get_by_role("option", name=TEN[nhom], exact=True).click()
    for k in kho:
        m.p.get_by_role("checkbox", name=k).click()
    m.p.fill("#nv-dang-nhap", ten), m.p.fill("#nv-mat-khau", pw), m.p.fill("#nv-ten", hien)


def luu(m, nut="Lưu"):
    m.p.get_by_role("dialog").last.get_by_role("button", name=nut, exact=True).click()


def bao(m, chu, ten):
    try:
        m.p.get_by_text(chu).first.wait_for(timeout=9000)
        return True
    except Exception:  # noqa: BLE001
        m.anh("LOI-" + ten)
        noi_ra("màn đang hiện:", m.chu()[-1500:])
        return False


def menu(m, hien, viec):
    m.p.get_by_role("button", name=f"Thao tác với {hien}").first.click()
    m.p.get_by_role("menuitem", name=viec, exact=True).click()


def b():
    chu, nv = may["chu"], {}
    ten_kho = dict(dong("SELECT code, name FROM inventory.warehouses"))
    with trinh_duyet() as br:
        m = Man(br, 1512, chu)
        dt = Man(br, 375, chu)
        for i, n in enumerate(NHOM):
            with ca(f"B1 tạo {TEN[n]}"):
                x = {"ten": f"thu.{n.replace('_', '')}", "pw": mat_khau(), "nhom": n, "hien": f"Thử {TEN[n]}"}
                o = dt if i % 5 == 4 else m
                o.mo("/nhan-vien?tab=nhan-vien")
                if o is m:
                    o.p.get_by_role("button", name="Thêm mới").click()
                    o.p.get_by_role("menuitem", name="Thêm nhân viên").click()
                else:
                    o.mo("/nhan-vien?tab=nhan-vien&sua=moi")
                dien(o, n, x["ten"], x["pw"], x["hien"])
                if i in (0, 4):
                    o.anh("B1-form-tao")
                luu(o)
                ok = bao(o, "Đã thêm nhân viên", f"B1-{n}")
                x["id"] = next((s["id"] for s in goi("GET", "/api/v1/identity/users", ai=chu)[1] if s.get("username") == x["ten"]), None)
                dang_nhap(x)
                r = me(x)[1]
                nv[n] = x
                co = {g["permission"] for g in r["grants"]}
                kiem(f"B1 [{o.rong}] tạo {TEN[n]}: đăng nhập được, đúng nhóm, đúng bộ quyền của tài liệu", ok and r["roleKey"] == n and not r["isOwner"] and co == QUYEN_NHOM[n],
                     f"{len(co)} quyền; thừa {sorted(co - QUYEN_NHOM[n])}; thiếu {sorted(QUYEN_NHOM[n] - co)}")
        m.mo("/nhan-vien?tab=nhan-vien").anh("B1-danh-sach")
        dt.mo("/nhan-vien?tab=nhan-vien").anh("B1-danh-sach")

        with ca("B2 trùng tên"):
            m.mo("/nhan-vien?tab=nhan-vien&sua=moi")
            dien(m, "cs", nv["cs"]["ten"].upper(), mat_khau(), "Trùng Tên")
            truoc = len(goi("GET", "/api/v1/identity/users", ai=chu)[1])
            luu(m)
            ok = bao(m, "Tên đăng nhập này đã có", "B2")
            m.anh("B2-trung-ten")
            kiem("B2 trùng tên đăng nhập (khác hoa thường): báo ngay ở ô, không tạo", ok and len(goi("GET", "/api/v1/identity/users", ai=chu)[1]) == truoc)
            m.p.fill("#nv-dang-nhap", "yeu.qua"), m.p.fill("#nv-mat-khau", "password123456")
            luu(m)
            ok = bao(m, "quá dễ đoán", "B2b")
            kiem("B2 mật khẩu yếu khi tạo: báo ở ô, không tạo", ok and len(goi("GET", "/api/v1/identity/users", ai=chu)[1]) == truoc)

        with ca("B3 đặt lại mật khẩu"):
            x = nv["cs"]
            m.mo("/nhan-vien?tab=nhan-vien")
            menu(m, x["hien"], "Đặt lại mật khẩu")
            cu, x["pw"] = x["pw"], mat_khau()
            m.p.fill("#nv-mat-khau-moi", x["pw"])
            m.anh("B3-dat-lai")
            luu(m, "Đặt lại")
            ok = bao(m, "Đã đặt lại mật khẩu", "B3")
            kiem("B3 đặt lại mật khẩu: người đó văng ra, mật khẩu cũ hỏng, mật khẩu mới vào được", ok and me(x)[0] == 401 and vao(x["ten"], cu)[0][0] == 401 and dang_nhap(x))

        with ca("B4 khóa, mở lại"):
            x = nv["cashier"]
            m.mo("/nhan-vien?tab=nhan-vien")
            menu(m, x["hien"], "Khóa")
            m.p.wait_for_timeout(400)
            m.anh("B4-hoi-khoa")
            luu(m, "Khóa")
            ok = bao(m, "Đã khóa 1 nhân viên", "B4")
            kiem("B4 khóa: văng ra ngay, không đăng nhập lại được", ok and me(x)[0] == 401 and vao(x["ten"], x["pw"])[0][0] == 401)
            m.mo("/nhan-vien?tab=nhan-vien")
            menu(m, x["hien"], "Mở khóa")
            ok = bao(m, "Đã mở khóa 1 nhân viên", "B4b")
            kiem("B4 mở lại: đăng nhập được", ok and dang_nhap(x))

        with ca("B5 đổi nhóm"):
            x = nv["vendor"]
            m.mo("/nhan-vien?tab=nhan-vien")
            menu(m, x["hien"], "Sửa")
            m.p.locator("#nv-nhom").click()
            m.p.get_by_role("option", name="Kế toán", exact=True).click()
            luu(m)
            ok = bao(m, "Đã lưu nhóm quyền và kho", "B5")
            r = me(x)
            kiem("B5 đổi nhóm: phiên đang mở nhận quyền nhóm mới ở lần gọi kế tiếp", ok and r[0] == 200 and {g["permission"] for g in r[1]["grants"]} == QUYEN_NHOM["accounting"], r[1].get("roleKey"))
            kiem("B5 đổi nhóm có tác dụng thật: mở được danh sách đơn (nhóm cũ 403)", goi("GET", "/api/v1/orders", ai=x)[0] == 200)

        with ca("B6 đổi kho"):
            x = nv["stock_keeper"]
            truoc = goi("GET", f"/api/v1/inventory/balances?warehouseId={may['kho']['MAIN']}", ai=x)[0]
            m.mo("/nhan-vien?tab=nhan-vien")
            menu(m, x["hien"], "Sửa")
            m.p.get_by_role("checkbox", name=ten_kho["KHO2"]).click()
            m.anh("B6-chon-kho")
            luu(m)
            ok = bao(m, "Đã lưu nhóm quyền và kho", "B6")
            a, c = (goi("GET", f"/api/v1/inventory/balances?warehouseId={may['kho'][k]}", ai=x)[0] for k in ("MAIN", "KHO2"))
            kiem("B6 đổi kho sang KHO2: tồn KHO2 đọc được, tồn MAIN 403", ok and (truoc, a, c) == (200, 403, 200) and me(x)[1]["warehouseIds"] == [may["kho"]["KHO2"]], (truoc, a, c))

        with ca("B7 bảng tích của nhóm"):
            x = nv["purchaser"]
            for o in (m, dt):
                o.mo("/nhan-vien?tab=phan-quyen-nhom&nhom=purchaser", 1500)
                o.anh("B7-bang-nhom")
                hop = o.p.get_by_role("checkbox", name="Nhân viên thu mua: Danh sách đơn đặt hàng", exact=True)
                hop.scroll_into_view_if_needed()
                truoc = goi("GET", "/api/v1/orders", ai=x)[0]
                hop.click()
                o.p.wait_for_timeout(1500)
                giua = goi("GET", "/api/v1/orders", ai=x)[0]
                o.anh("B7-da-tich")
                o.mo("/nhan-vien?tab=phan-quyen-nhom&nhom=purchaser", 1500)
                con = hop.is_checked()
                hop.click()
                o.p.wait_for_timeout(1500)
                sau = goi("GET", "/api/v1/orders", ai=x)[0]
                kiem(f"B7 [{o.rong}] tích rồi bỏ tích 'Danh sách đơn đặt hàng' của nhóm: người trong nhóm 403 → 200 → 403 ngay", (truoc, giua, con, sau) == (403, 200, True, 403), (truoc, giua, con, sau))
            tich("purchaser", HANG_CUA["order.read"], True)
            m.mo("/nhan-vien?tab=phan-quyen-nhom", 1500)
            m.p.get_by_role("button", name="Khởi tạo phân quyền mặc định").click()
            luu(m, "Đồng ý")
            ok = bao(m, "Đã khởi tạo phân quyền mặc định", "B7")
            kiem("B7 khởi tạo mặc định: nhóm về đúng bộ mẫu", ok and {g["permission"] for g in me(x)[1]["grants"]} == QUYEN_NHOM["purchaser"])

        with ca("B8 quyền riêng"):
            x = nv["data_entry"]
            for o, dong_ten in ((m, "Danh sách khách hàng"), (dt, "Danh sách đơn đặt hàng")):
                o.mo(f"/nhan-vien?tab=phan-quyen&nv={x['id']}", 1500)
                o.p.get_by_role("checkbox", name=f"Phân quyền: {dong_ten}", exact=True).click()
                o.anh("B8-quyen-rieng")
                o.p.get_by_role("button", name="Lưu", exact=True).click()
                ok = bao(o, "Lưu cài đặt thành công", "B8")
                kiem(f"B8 [{o.rong}] tích riêng '{dong_ten}' cho một người", ok, sorted(g["permission"] for g in me(x)[1]["grants"]))
            co = {g["permission"] for g in me(x)[1]["grants"]}
            kiem("B8 quyền riêng thay hẳn quyền nhóm: chỉ còn hai dòng đã tích", co == {"customer.read", "order.read", "fulfillment.read", "realtime.subscribe"}, sorted(co))
            kiem("B8 người cùng nhóm khác không đổi (nhóm vẫn đúng mẫu)", {g["permission"] for g in me(tao_nv("thu.nhaplieu2", "data_entry"))[1]["grants"]} == QUYEN_NHOM["data_entry"])
            m.mo("/nhan-vien?tab=nhan-vien")
            menu(m, x["hien"], "Sửa")
            m.p.locator("#nv-nhom").click()
            m.p.get_by_role("option", name="Đối soát viên", exact=True).click()
            luu(m)
            hoi = bao(m, "Quyền riêng của người này sẽ bị xóa", "B8b")
            m.anh("B8-hoi-doi-nhom")
            luu(m, "Đổi nhóm")
            ok = bao(m, "Đã lưu nhóm quyền và kho", "B8c")
            kiem("B8 đổi nhóm người có quyền riêng: có hỏi trước, đồng ý thì theo nhóm mới", hoi and ok and {g["permission"] for g in me(x)[1]["grants"]} == QUYEN_NHOM["reconciler"])

        with ca("B9 xem dữ liệu"):
            for o in (m, dt):
                gioi_han()
                o.mo("/nhan-vien?tab=xem-du-lieu", 1200)
                o.anh("B9-xem-du-lieu")
                x = nv["controller"]
                truoc = goi("GET", "/api/v1/orders/counts", ai=x)[1]
                o.p.get_by_role("switch", name="Danh sách đơn hàng: Chỉ thấy đơn do mình tạo").click()
                o.p.wait_for_timeout(1500)
                n = len(goi("GET", "/api/v1/orders", ai=x)[1].get("items", []))
                kiem(f"B9 [{o.rong}] bật 'Chỉ thấy đơn do mình tạo': Kiểm soát viên (chưa tạo đơn nào) thấy 0 đơn, chủ vẫn thấy đủ",
                     n == 0 and len(goi("GET", "/api/v1/orders", ai=chu)[1]["items"]) > 10, f"{n} đơn; trước đó {json.dumps(truoc)[:120]}")
                o.p.locator("button:not([disabled])", has_text="Cài đặt nâng cao").first.click()
                o.p.fill("[aria-label='Mặc định ngày xem']", "7")
                if o.p.locator("#nhom-cs").get_attribute("aria-checked") != "true":
                    o.p.locator("#nhom-cs").click()
                o.p.fill("[aria-label='Số ngày của Chăm sóc khách hàng']", "3")
                o.p.wait_for_timeout(600)
                o.anh("B9-nang-cao")
                luu(o)
                o.p.wait_for_timeout(1500)
                v = goi("GET", "/api/v1/identity/view-limits", ai=chu)[1]
                kiem(f"B9 [{o.rong}] cài đặt nâng cao lưu đúng số ngày", v["ownOrdersDays"] == 7 and v["byRole"].get("cs") == {"on": True, "days": 3}, v)
            gioi_han()
        kiem("B màn không có lỗi JavaScript", not m.loi and not dt.loi, m.loi + dt.loi)
