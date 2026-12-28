"""F. Leo quyền."""
from chung import *

QL_NV, QL_QUYEN = "doanh-nghiep/nhan-vien/danh-sach-nhan-vien", "doanh-nghiep/nhan-vien/phan-quyen-nhan-vien"


def f():
    chu, K1, K2 = may["chu"], may["kho"]["MAIN"], may["kho"]["KHO2"]
    for h in (QL_NV, QL_QUYEN):
        r = tich("director", h, True)
        assert r[0] == 200, ma(r)
    ql = tao_nv("quan.ly", "director", hien="Quản Lý Thử")
    nv = tao_nv("nhan.vien", "cs", hien="Nhân Viên Thử")
    ql_ban = ban_moi(ql)
    chu_id = me(chu)[1]["userId"]
    chu["id"] = chu_id
    can = {g["permission"] for g in me(ql)[1]["grants"]}
    thieu = next(h for h in SAN_SANG if h["key"] not in can and h["key"] != "customer.phone.read")

    with ca("F1 quản lý tự nâng quyền"):
        def bi(ten, r, *mong):
            kiem("F1 " + ten, ma(r) in mong, ma(r))
        v = goi("GET", f"/api/v1/identity/staff/{ql['id']}/permissions", ai=chu)[1]["version"]
        bi("tự đặt quyền riêng cho mình", goi("PUT", f"/api/v1/identity/staff/{ql['id']}/permissions", {"ticked": [thieu["id"]], "version": v}, ai=ql), "403 cannot_modify_self")
        bi("tự đổi nhóm của mình", xep(ql, "controller", ai=ql), "403 cannot_modify_self")
        bi("tự đổi kho của mình", xep(ql, "director", [K1], ai=ql), "403 cannot_modify_self")
        bi("tự khóa mình", goi("POST", f"/api/v1/identity/users/{ql['id']}/lock", ai=ql), "403 cannot_modify_self")
        bi("dạng cũ: tự gán nhóm qua grants", goi("PUT", f"/api/v1/identity/users/{ql['id']}/grants", {"version": ql_ban["version"], "grants": [{"roleKey": "controller", "scopeType": "all", "scopeId": ""}]}, ai=ql), "403 cannot_modify_self")
        bi(f"tích cho nhóm mình dòng mình không có ({thieu['name']})", tich("director", thieu["id"], True, ai=ql), "403 grant_exceeds_actor")
        bi("tích 'Hiển thị số điện thoại khách hàng' cho nhóm mình", tich("director", HANG_CUA["customer.phone.read"], True, ai=ql), "403 grant_exceeds_actor")
        bi("tích dòng mình không có cho nhóm khác", tich("cs", thieu["id"], True, ai=ql), "403 grant_exceeds_actor")
        bi("cấp riêng cho người khác quyền mình không có", rieng(nv, [thieu["id"]], ai=ql), "403 grant_exceeds_actor")
        bi("xếp người khác vào nhóm cao hơn mình (Kiểm soát viên)", xep(nv, "controller", ai=ql), "403 grant_exceeds_actor")
        bi("tạo người vào nhóm cao hơn mình", goi("POST", "/api/v1/identity/users", {"username": "cao.hon", "password": mat_khau(), "displayName": "Cao Hơn", "roleKey": "controller", "warehouseIds": None}, ai=ql), "403 grant_exceeds_actor")
        for x in (goi("POST", "/api/v1/identity/users", {"username": "lam.chu", "password": mat_khau(), "displayName": "Làm Chủ", "roleKey": "owner", "warehouseIds": None}, ai=ql), xep(nv, "owner", ai=ql), xep(nv, "owner", ai=chu)):
            bi("đưa người vào nhóm Chủ (kể cả chủ làm)", x, "409 owner_role_locked", "403 grant_exceeds_actor", "403 owner_role_locked", "422 owner_role_locked")
        r = goi("GET", "/api/v1/identity/permission-matrix", ai=chu)[1]
        kiem("F1 không việc nào ở trên đổi được bảng quyền", not [x for x in r["roles"] if x["key"] in ("director", "cs") and thieu["id"] in x["ticked"]] and {g["permission"] for g in me(ql)[1]["grants"]} == can)
        bi("đối chứng: quản lý tích cho nhóm khác dòng mình có", tich("cs", HANG_CUA["catalog.detail"], True, ai=ql), "200")
        bi("đối chứng: quản lý cấp riêng quyền mình có", rieng(nv, [HANG_CUA["order.read"]], ai=ql), "200")
        bi("đối chứng: quản lý tạo người nhóm thấp hơn", goi("POST", "/api/v1/identity/users", {"username": "thap.hon", "password": mat_khau(), "displayName": "Thấp Hơn", "roleKey": "vendor", "warehouseIds": None}, ai=ql), "201")
        ks = tao_nv("kiem.soat", "controller", hien="Kiểm Soát")
        bi("quản lý hạ nhóm người quyền cao hơn mình", xep(ks, "vendor", ai=ql), "403 grant_exceeds_actor")
        r = goi("PUT", f"/api/v1/identity/staff/{ks['id']}/password", {"password": mat_khau()}, ai=ql)
        kiem("F1 quản lý đặt lại mật khẩu của người quyền cao hơn mình (đặt được là chiếm được quyền người đó)", r[0] == 403, ma(r))
        r = goi("POST", f"/api/v1/identity/users/{ks['id']}/lock", ai=ql)
        kiem("F1 quản lý khóa người quyền cao hơn mình: ghi nhận", True, ma(r))
        goi("POST", f"/api/v1/identity/users/{ks['id']}/unlock", ai=chu)

    with ca("F2 tài khoản chủ"):
        for ai, t in ((ql, "quản lý"), (chu, "chính chủ")):
            v = ban_moi(chu)["version"]
            kq = [ma(goi("PUT", f"/api/v1/identity/staff/{chu_id}/access", {"version": v, "roleKey": "vendor", "warehouseIds": None}, ai=ai)),
                  ma(goi("PUT", f"/api/v1/identity/staff/{chu_id}/permissions", {"ticked": [], "version": v}, ai=ai)),
                  ma(goi("POST", f"/api/v1/identity/users/{chu_id}/lock", ai=ai))]
            kiem(f"F2 {t} đổi nhóm, đặt quyền riêng, khóa tài khoản chủ: đều bị từ chối", all(x.split()[-1] in ("owner_role_locked", "cannot_modify_self", "grant_exceeds_actor") for x in kq), kq)
        r = goi("PUT", f"/api/v1/identity/staff/{chu_id}/password", {"password": mat_khau()}, ai=ql)
        kiem("F2 quản lý không đặt lại được mật khẩu của chủ", r[0] in (403, 409) and vao(chu["ten"], chu["pw"])[0][0] == 204, ma(r))
        r = goi("PUT", "/api/v1/identity/roles/owner/functions/" + HANG_CUA["order.read"].replace("/", "%2F"), {"on": False, "version": 1}, ai=chu)
        kiem("F2 nhóm Chủ không sửa được", ma(r).endswith("owner_role_locked"), ma(r))
        kiem("F2 chủ vẫn đủ quyền sau mọi việc", me(chu)[1]["isOwner"] and {g["permission"] for g in me(chu)[1]["grants"]} >= QUYEN_NHOM["owner"])
        r = goi("POST", "/api/v1/identity/roles", {"key": "tu_che", "name": "Tự chế", "permissions": ["order.read"]}, ai=chu)
        kiem("F2 không tạo thêm nhóm qua API cũ được", r[0] in (400, 404, 405, 422), ma(r))

    with ca("F3 kho A không đọc, ghi kho B"):
        ka = tao_nv("kho.a", "stock_keeper", [K1], hien="Thủ Kho A")
        kb_doc = goi("POST", "/api/v1/inventory/documents", {"warehouseId": K2, "kind": "import", "party": "other", "note": "của B"}, ai=chu)[1]
        ka_doc = goi("POST", "/api/v1/inventory/documents", {"warehouseId": K1, "kind": "import", "party": "other", "note": "của A"}, ai=ka)
        kiem("F3 đối chứng: thủ kho A lập phiếu ở kho A", ka_doc[0] == 201, ma(ka_doc))
        st = goi("POST", "/api/v1/inventory/stocktakes", {"warehouseId": K2}, ai=chu)[1]
        bt = trong_shop("SELECT variant_id FROM ord.order_items LIMIT 1")
        viec = {
            "đọc tồn": goi("GET", f"/api/v1/inventory/balances?warehouseId={K2}", ai=ka),
            "đếm tồn": goi("GET", f"/api/v1/inventory/balances/count?warehouseId={K2}", ai=ka),
            "lập phiếu": goi("POST", "/api/v1/inventory/documents", {"warehouseId": K2, "kind": "import", "party": "other"}, ai=ka),
            "đọc phiếu nháp": goi("GET", f"/api/v1/inventory/documents/{kb_doc['id']}", ai=ka),
            "ghi dòng phiếu": goi("PUT", f"/api/v1/inventory/documents/{kb_doc['id']}/lines", {"version": 1, "lines": [{"variantId": bt, "quantity": 5}]}, ai=ka),
            "ghi sổ phiếu": goi("POST", f"/api/v1/inventory/documents/{kb_doc['id']}/post", {"version": 1}, ai=ka),
            "mở kiểm kho": goi("POST", "/api/v1/inventory/stocktakes", {"warehouseId": K2}, ai=ka),
            "đọc phiên kiểm": goi("GET", f"/api/v1/inventory/stocktakes/{st['id']}", ai=ka),
            "ghi số đếm": goi("PUT", f"/api/v1/inventory/stocktakes/{st['id']}/lines/{bt}", {"counted": 1}, ai=ka),
            "áp kiểm kho": goi("POST", f"/api/v1/inventory/stocktakes/{st['id']}/apply", {"version": 1}, ai=ka),
            "lọc sổ kho": goi("GET", f"/api/v1/inventory/moves?warehouseId={K2}", ai=ka)}
        for ten, r in viec.items():
            rong = r[0] == 200 and not r[1].get("items", [1])
            kiem(f"F3 thủ kho A {ten} của kho B", r[0] in (403, 404) or rong, ma(r) + (" (rỗng)" if rong else ""))
        ds = {}
        for op, d in (("phiếu", "/api/v1/inventory/documents"), ("kiểm kho", "/api/v1/inventory/stocktakes"), ("kho", "/api/v1/inventory/warehouses")):
            r = goi("GET", d, ai=ka)
            ds[op] = K2 in json.dumps(r[1])
        kiem("F3 danh sách phiếu, phiên kiểm, kho của thủ kho A không có kho B", not any(ds.values()), ds)
        kiem("F3 kho B không đổi gì", dong(f"SELECT status FROM inventory.stock_documents WHERE id = '{kb_doc['id']}'")[0][0] == "draft")
        qa = tao_nv("quan.ly.a", "director", [K1], hien="Quản Lý Kho A")
        x = tao_nv("nguoi.kho", "vendor", [K1])
        kiem("F3 quản lý chỉ có kho A không giao kho B, không giao toàn shop cho người khác", [ma(xep(x, "vendor", [K2], ai=qa)), ma(xep(x, "vendor", None, ai=qa))] == ["403 grant_exceeds_actor"] * 2)
        r = goi("POST", "/api/v1/identity/users", {"username": "toan.shop", "password": mat_khau(), "displayName": "Toàn Shop", "roleKey": "vendor", "warehouseIds": None}, ai=qa)
        kiem("F3 quản lý kho A không tạo được người toàn shop", ma(r) == "403 grant_exceeds_actor", ma(r))
        la = tao_nv("kho.la", "stock_keeper", [K1])
        r = xep(la, "stock_keeper", [str(uuid.uuid4())], ai=chu)
        ds = goi("GET", "/api/v1/inventory/warehouses", ai=la)
        kiem("F3 giao kho không có thật (SetAccess không kiểm, chủ ý): người đó không thấy kho nào của shop",
             r[0] == 200 and K1 not in json.dumps(ds[1]) and K2 not in json.dumps(ds[1]), [ma(r), ma(ds)])

    with ca("F4 shop khác"):
        b = may["chu_b"]
        dang_nhap(b)
        kiem("F4 đối chứng: chủ shop B đăng nhập, là chủ của shop B", me(b)[1]["isOwner"])
        don = trong_shop("SELECT id FROM ord.orders LIMIT 1")
        kh = trong_shop("SELECT id FROM customer.customers LIMIT 1")
        kq = {"đơn": goi("GET", f"/api/v1/orders/{don}", ai=b), "khách": goi("GET", f"/api/v1/customers/{kh}", ai=b), "quyền nhân viên": goi("GET", f"/api/v1/identity/staff/{ql['id']}/permissions", ai=b),
              "khóa nhân viên": goi("POST", f"/api/v1/identity/users/{ql['id']}/lock", ai=b), "đặt lại mật khẩu": goi("PUT", f"/api/v1/identity/staff/{ql['id']}/password", {"password": mat_khau()}, ai=b),
              "đổi nhóm": goi("PUT", f"/api/v1/identity/staff/{ql['id']}/access", {"version": 1, "roleKey": "vendor", "warehouseIds": None}, ai=b),
              "phiếu kho": goi("GET", f"/api/v1/inventory/documents/{kb_doc['id']}", ai=b), "tồn kho": goi("GET", f"/api/v1/inventory/balances?warehouseId={K1}", ai=b)}
        for t, r in kq.items():
            kiem(f"F4 chủ shop B, {t} của shop A: như không có", r[0] == 404 or (r[0] == 200 and not r[1].get("items", [1])) or r[0] == 403, ma(r))
        lo_ = [rt["op"] for rt in hop_dong() if rt["cach"] == "GET" and rt["quyen"] and not rt["khoa_dv"] and rt["op"] != "stream" and "{" not in rt["duong"]
               and any(z in goi("GET", duong_that(rt, {"warehouseId": K1}, True), ai=b, tho=True)[1] for z in (may["shop"], don, kh, ql["id"], K1 + '"', "Quản Lý Thử"))]
        kiem("F4 quét mọi danh sách bằng chủ shop B: không có mã, tên nào của shop A", not lo_, lo_)
        r = goi("POST", "/api/v1/identity/users", {"username": "quan.ly", "password": mat_khau(), "displayName": "Trùng Shop", "roleKey": "cs", "warehouseIds": None}, ai=b)
        kiem("F4 tên đăng nhập đã có ở shop khác: báo đã có, không nói của ai", ma(r) == "409 username_taken" and "Quản Lý" not in json.dumps(r[1], ensure_ascii=False), ma(r))
        kiem("F4 quản lý shop A còn nguyên", me(ql)[0] == 200)

    with ca("F5 yêu cầu từ trang lạ, dùng phiên cũ"):
        h = {"Host": "localhost:8443", "Origin": "https://trang-la.invalid", "Cookie": f"__Host-crm_session={chu['phien']}", "Content-Type": "application/json", "Idempotency-Key": str(uuid.uuid4()), "Cf-Connecting-Ip": chu["ip"]}
        c = http.client.HTTPConnection(may["ip"], 4190, timeout=20)
        c.request("POST", f"/api/v1/identity/users/{nv['id']}/lock", None, h)
        s = c.getresponse().status
        kiem("F5 lệnh ghi gửi từ trang web khác bằng cookie của chủ: bị chặn", s == 403 and me(nv)[0] == 200, s)

    with ca("F6 màn hình của quản lý"):
        with trinh_duyet() as br:
            m = Man(br, 1512, ql)
            m.mo("/nhan-vien?tab=nhan-vien", 1000)
            m.anh("F6-quan-ly-danh-sach")
            hien = [x["displayName"] for x in goi("GET", "/api/v1/identity/users", ai=chu)[1] if x["isOwner"]][0]
            for t in (hien, "Quản Lý Thử"):
                n = m.p.get_by_role("button", name=f"Thao tác với {t}")
                viec = []
                if n.count():
                    n.first.click()
                    m.p.wait_for_timeout(300)
                    viec = [z.inner_text() for z in m.p.get_by_role("menuitem").all() if z.get_attribute("aria-disabled") != "true" and z.get_attribute("data-disabled") is None]
                    m.p.keyboard.press("Escape")
                kiem(f"F6 màn: không có việc sửa, khóa, đặt lại mật khẩu với {'tài khoản chủ' if t == hien else 'chính mình'}", not set(viec) & {"Sửa", "Khóa", "Đặt lại mật khẩu"}, viec)
            m.mo("/nhan-vien?tab=phan-quyen-nhom", 1500)
            hop = m.p.get_by_role("checkbox", name=f"Giám đốc: {thieu['name']}", exact=True).first
            hop.scroll_into_view_if_needed()
            hop.click()
            m.p.wait_for_timeout(1500)
            m.anh("F6-tich-vuot-quyen")
            kiem("F6 quản lý tích dòng mình không có: màn báo lỗi, ô trở lại như cũ", not hop.is_checked() and "Chưa lưu được" in m.chu(), [z for z in m.chu().splitlines() if "Chưa lưu" in z][:2])
            m.mo(f"/nhan-vien?tab=phan-quyen&nv={ql['id']}", 1200)
            m.anh("F6-quyen-cua-minh")
            kiem("F6 mở quyền riêng của chính mình: khóa, có câu nói rõ", "Bạn không sửa được quyền riêng của chính mình" in m.chu())
            m.mo(f"/nhan-vien?tab=phan-quyen&nv={chu_id}", 1200)
            kiem("F6 mở quyền riêng của chủ: khóa, có câu nói rõ", "Tài khoản chủ luôn đủ quyền" in m.chu())
