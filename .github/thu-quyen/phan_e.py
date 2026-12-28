"""E. Giới hạn xem đơn."""
from chung import *


def tao_don(ai, kho=None, care=None, bt=None, **kw):
    than = {"intent": "confirmed", "items": [{"variantId": bt or may["bt"], "qty": 1}], "shippingFee": 0,
            "customer": {"fullName": f"Khách Của {ai['ten']}", "phone": "09998" + str(secrets.randbelow(90000) + 10000)}, **kw}
    than["shipAddress"] = {"name": than["customer"]["fullName"], "phone": than["customer"]["phone"], "line": "Số 5 đường thử", "provinceCode": "79", "wardCode": "26740"}
    if kho:
        than["warehouseId"] = kho
    if care:
        than["careBy"] = care
    r = goi("POST", "/api/v1/orders", than, ai=ai)
    if r[0] != 201:
        raise RuntimeError(f"tạo đơn bằng {ai['ten']}: {ma(r)} {r[1]}")
    return r[1]


def ds(ai, q=""):
    ra, c = [], ""
    while True:
        r = goi("GET", f"/api/v1/orders?limit=100{q}{c}", ai=ai)
        if r[0] != 200:
            return {ma(r)}
        ra += [i["id"] for i in r[1]["items"]]
        if not r[1].get("nextCursor"):
            return set(ra)
        c = "&cursor=" + r[1]["nextCursor"]


def luat():
    """Route có mã đơn (bảng orderRoutes của order_view.go) với loại mã của nó."""
    t = (GOC / "internal/httpapi/order_view.go").read_text()
    ra = {}
    for kind, op in (("refOrder", "don"), ("refShipment", "vd")):
        khoi = re.search(kind + r": \{(.*?)\},\n", t, re.S)[1]
        ra.update({x: op for x in re.findall(r'"(\w+)"', khoi)})
    return ra


def e():
    chu = may["chu"]
    may["bt"] = trong_shop("SELECT variant_id FROM ord.order_items LIMIT 1")
    # Có tồn ở KHO2
    r = goi("POST", "/api/v1/inventory/documents", {"warehouseId": may["kho"]["KHO2"], "kind": "import", "party": "other", "note": "tồn thử"}, ai=chu)
    d = r[1]
    r = goi("PUT", f"/api/v1/inventory/documents/{d['id']}/lines", {"version": d["version"], "lines": [{"variantId": may["bt"], "quantity": 50, "unitCost": 1000}]}, ai=chu)
    r = goi("POST", f"/api/v1/inventory/documents/{d['id']}/post", {"version": r[1]["version"]}, ai=chu)
    kiem("E0 chuẩn bị: nhập tồn KHO2", r[0] == 200, ma(r))
    a, b = tao_nv("ban.a", "controller", hien="Bán A"), tao_nv("ban.b", "controller", hien="Bán B")
    a1, b1, b_care = tao_don(a), tao_don(b), tao_don(b, care=a["id"])
    a2 = tao_don(a, kho=may["kho"]["KHO2"])
    ngoai = b1["id"]
    tat_ca = ds(chu)
    kiem("E0 đối chứng: mọi công tắc tắt thì nhân viên thấy đủ như chủ", ds(a) == tat_ca and len(tat_ca) > 40, len(tat_ca))

    with ca("E1 chỉ đơn mình tạo"):
        gioi_han(ownOrders=True)
        x = ds(a)
        kiem("E1 danh sách chỉ còn đơn mình tạo", x == {a1["id"], a2["id"]}, len(x))
        kiem("E1 chủ shop không bị giới hạn", ds(chu) == tat_ca)
        c = goi("GET", "/api/v1/orders/counts", ai=a)[1]
        cc = goi("GET", "/api/v1/orders/counts", ai=chu)[1]
        kiem("E1 số đếm trên các thẻ cũng chỉ tính đơn mình", "2" in re.findall(r"\d+", json.dumps(c)) and max(map(int, re.findall(r": (\d+)", json.dumps(c))), default=0) == 2, f"{json.dumps(c)[:300]} / chủ: {json.dumps(cc)[:200]}")
        kiem("E1 tìm theo mã đơn của người khác: không ra", ds(a, "&q=" + b1["code"]) == set() and ds(chu, "&q=" + b1["code"]) == {ngoai})
        r1, r2 = goi("GET", f"/api/v1/orders/{ngoai}", ai=a), goi("GET", f"/api/v1/orders/{a1['id']}", ai=a)
        kiem("E1 mở thẳng đơn người khác: 403; đơn mình: 200", (ma(r1), r2[0]) == ("403 forbidden", 200), ma(r1))
        kiem("E1 đơn người khác tạo nhưng mình phụ trách vẫn ngoài phạm vi 'mình tạo'", goi("GET", f"/api/v1/orders/{b_care['id']}", ai=a)[0] == 403)

    with ca("E2 mọi route có mã đơn"):
        lut, ten = luat(), {}
        q = tao_nv("moi.quyen", "director", hien="Mọi Quyền")
        rieng(q, [h["id"] for h in SAN_SANG])
        qd = tao_don(q)
        # Chủ chuyển người này về bị giới hạn: nhóm Giám đốc không theo số ngày nhưng vẫn theo 'mình tạo'.
        sai, qua, du = [], [], 0
        co = {g["permission"] for g in me(q)[1]["grants"]}
        for rt in hop_dong():
            if lut.get(rt["op"]) != "don" or rt["quyen"] not in co:
                continue
            r = goi(rt["cach"], duong_that(rt, {"id": ngoai}), {} if rt["than"] else None, ai=q)
            if ma(r) != "403 forbidden":
                sai.append((rt["op"], ma(r)))
            if rt["op"] in ("deleteOrder",):
                continue
            r = goi(rt["cach"], duong_that(rt, {"id": qd["id"]}), {} if rt["than"] else None, ai=q)
            du += 1
            if r[0] == 403:
                qua.append((rt["op"], ma(r)))
        kiem("E2 người có mọi dòng quyền: mọi route theo mã đơn, với đơn ngoài phạm vi, đều 403", not sai and du > 12, sai or f"{du} route")
        kiem("E2 đối chứng: cùng route với đơn của mình thì không bị chặn", not qua, qua)
        r = goi("POST", "/api/v1/orders", {"customerId": b1["customerId"], "copiedFromOrderId": ngoai, "intent": "new", "items": [{"variantId": may["bt"], "qty": 1}], "shippingFee": 0}, ai=q)
        kiem("E2 sao chép từ đơn ngoài phạm vi: từ chối như không có đơn đó", ma(r) == "422 source_order_not_found", ma(r))
        r = goi("POST", "/api/v1/orders/packing", {"orderIds": [qd["id"], ngoai], "to": "picking"}, ai=q)
        kiem("E2 đóng gói hàng loạt có lẫn đơn ngoài phạm vi: 403, không đơn nào đổi", r[0] == 403 and dong(f"SELECT packing_status FROM ord.orders WHERE id = '{ngoai}'")[0][0] == "none", ma(r))

    with ca("E3 đơn trả, đơn trùng, thẻ khách, lịch sử mua"):
        def tra(o):
            it = trong_shop(f"SELECT id FROM ord.order_items WHERE order_id = '{o['id']}' LIMIT 1")
            return goi("POST", f"/api/v1/orders/{o['id']}/returns", {"kind": "customer_return", "lines": [{"orderItemId": it, "qty": 1}], "reason": "thử"}, ai=chu)
        b3 = tao_don(b, customer={"fullName": "Khách Của ban.b", "phone": "0" + dong(f"SELECT ship_phone FROM ord.orders WHERE id = '{ngoai}'")[0][0][-9:]})
        ta, tb = tra(a1), tra(b1)
        rieng(a, [h["id"] for h in SAN_SANG])
        r = goi("GET", "/api/v1/returns?limit=100", ai=a)[1]
        kiem("E3 danh sách trả hàng: chỉ phiếu của đơn mình", {i["orderId"] for i in r.get("items", [])} == {a1["id"]}, [i.get("orderCode") for i in r.get("items", [])])
        kiem("E3 mở thẳng phiếu trả của người khác 403, của mình 200", (goi("GET", f"/api/v1/returns/{tb[1].get('id')}", ai=a)[0], goi("GET", f"/api/v1/returns/{ta[1].get('id')}", ai=a)[0]) == (403, 200))
        r, rc = goi("GET", "/api/v1/order-duplicates", ai=a), goi("GET", "/api/v1/order-duplicates", ai=chu)
        kiem("E3 danh sách đơn trùng: không lộ đơn ngoài phạm vi (chủ thì thấy)", r[0] == 200 and all(o not in json.dumps(r[1]) for o in (ngoai, b3["id"], b_care["id"])) and b3["id"] in json.dumps(rc[1]), f"{len(r[1].get('items', []))} cặp / chủ {len(rc[1].get('items', []))}")
        trong_shop(f"UPDATE ord.orders SET status = 'delivered' WHERE id = '{b3['id']}'")  # lịch sử mua chỉ có đơn Thành công
        kh = b3["customerId"]
        r = goi("GET", f"/api/v1/customers/{kh}/purchases", ai=a)
        rc = goi("GET", f"/api/v1/customers/{kh}/purchases", ai=chu)
        kiem("E3 lịch sử mua của khách: không lộ đơn ngoài phạm vi (chủ thì thấy)", b3["code"] not in json.dumps(r[1]) and r[1]["total"] == 0 and b3["code"] in json.dumps(rc[1]), f"{ma(r)} {r[1].get('total')} dòng / chủ {rc[1].get('total')} dòng")
        kh = b1["customerId"]
        t = goi("GET", f"/api/v1/customers/{kh}/timeline", ai=a)
        kiem("E3 dòng thời gian của khách: không lộ đơn ngoài phạm vi", b1["code"] not in json.dumps(t[1]) and ngoai not in json.dumps(t[1]) and ngoai in json.dumps(goi("GET", f"/api/v1/customers/{kh}/timeline", ai=chu)[1]), ma(t))
        sdt = dong(f"SELECT ship_phone FROM ord.orders WHERE id = '{ngoai}'")[0][0]
        w = "/api/v1/order-duplicate-check?variantIds=%s&phone=%s" % (may["bt"], "0" + sdt[-9:])
        r, rc = goi("GET", w, ai=a), goi("GET", w, ai=chu)
        kiem("E3 kiểm đơn trùng lúc lên đơn: không đưa đơn ngoài phạm vi (chủ thì thấy)", r[0] == 200 and ngoai not in json.dumps(r[1]) and ngoai in json.dumps(rc[1]), json.dumps(r[1])[:300])
        a1["tra"] = trong_shop(f"SELECT return_order_id FROM ord.returns WHERE order_id = '{a1['id']}'")
        kiem("E3 đơn trả do chủ lập cho đơn của mình thì mình vẫn thấy (đúng luật: xét theo đơn gốc)", ds(a) == {a1["id"], a2["id"], a1["tra"]})

    with ca("E4 sổ kho, kiểm kho"):
        r, rc = goi("GET", "/api/v1/inventory/moves?limit=100", ai=a), goi("GET", "/api/v1/inventory/moves?limit=100", ai=chu)
        t = json.dumps(r[1])
        kiem("E4 danh sách xuất nhập kho: không lộ mã đơn, tên khách ngoài phạm vi", r[0] == 200 and b1["code"] not in t and "Khách Của ban.b" not in t, f"{len(r[1].get('items', []))} phiếu / chủ {len(rc[1].get('items', []))}")
        kiem("E4 đối chứng: sổ kho của chủ có phiếu", len(rc[1].get("items", [])) >= 2)
        r = goi("GET", "/api/v1/inventory/move-lines?limit=100", ai=a)
        kiem("E4 danh sách sản phẩm xuất nhập: không lộ đơn ngoài phạm vi", r[0] == 200 and b1["code"] not in json.dumps(r[1]) and "Khách Của ban.b" not in json.dumps(r[1]), ma(r))
        r = goi("POST", "/api/v1/inventory/stocktakes", {"warehouseId": may["kho"]["MAIN"]}, ai=a)
        st = r[1]
        goi("PUT", f"/api/v1/inventory/stocktakes/{st.get('id')}/lines/{may['bt']}", {"counted": 0}, ai=a)
        v = goi("GET", f"/api/v1/inventory/stocktakes/{st.get('id')}", ai=a)[1]
        r = goi("POST", f"/api/v1/inventory/stocktakes/{st.get('id')}/apply", {"version": v.get("version", 1)}, ai=a)
        t = json.dumps(r[1])
        kiem("E4 áp kiểm kho báo thiếu hàng giữ: không lộ đơn ngoài phạm vi", r[0] == 200 and b1["code"] not in t and ngoai not in t, t[:500])

    with ca("E5 báo cáo, xuất tệp"):
        q_ = "from=2026-12-01&to=2026-12-31"
        r, rc = (goi("GET", f"/api/v1/reports/sales/status-matrix?{q_}&rowBy=day", ai=i) for i in (a, chu))
        kiem("E5 báo cáo tính cả shop, giống chủ (cố ý theo plan PQ-5)", r[0] == 200 and r[1]["total"] == rc[1]["total"], json.dumps(r[1].get("total"))[:150])
        r = goi("GET", f"/api/v1/reports/sales/orders/drilldown?{q_}&metric=orders", ai=a)
        noi_ra("drilldown:", ma(r), json.dumps(r[1])[:300])
        r = goi("POST", "/api/v1/reports/sales/runs", {"report": "orders", "format": "xlsx", "params": {}}, ai=a)
        kiem("E5 nhân viên có đủ mọi dòng bảng tích vẫn không xuất Excel được (khóa báo cáo xuất chỉ chủ)", r[0] == 403, ma(r))
        goi("DELETE", f"/api/v1/identity/staff/{a['id']}/permissions?version={goi('GET', '/api/v1/identity/staff/' + a['id'] + '/permissions', ai=chu)[1]['version']}", ai=chu)

    with ca("E6 cho xem chi tiết đơn của người khác"):
        gioi_han(ownOrders=True, openOtherOrders=True)
        r = goi("GET", f"/api/v1/orders/{ngoai}", ai=a)
        kiem("E6 bật công tắc: mở được đơn người khác, có dấu chỉ đọc", r[0] == 200 and r[1].get("readOnly") is True, (ma(r), r[1].get("readOnly")))
        kiem("E6 danh sách vẫn chỉ đơn mình", ds(a) == {a1["id"], a2["id"], a1["tra"]})
        w = [ma(goi("PATCH", f"/api/v1/orders/{ngoai}", {"version": 1, "shippingFee": 1}, ai=a)), ma(goi("POST", f"/api/v1/orders/{ngoai}/cancel", {"version": 1, "reason": "other"}, ai=a)), ma(goi("POST", f"/api/v1/orders/{ngoai}/notes", {"body": "x"}, ai=a))]
        kiem("E6 sửa, hủy, ghi chú đơn người khác vẫn 403", all(x == "403 forbidden" for x in w), w)

    with ca("E7 số ngày"):
        cu = tao_don(a)
        trong_shop(f"UPDATE ord.orders SET created_at = now() - interval '10 days' WHERE id = '{cu['id']}'")
        gioi_han(ownOrdersDays=5)
        kiem("E7 chỉ điền số ngày mà không bật công tắc nào: chưa giới hạn gì", {cu["id"], ngoai} <= ds(a))
        gioi_han(ownOrders=True, ownOrdersDays=5)
        kiem("E7 giới hạn 5 ngày: đơn 10 ngày trước biến khỏi danh sách và mở thẳng 403", ds(a) == {a1["id"], a2["id"], a1["tra"]} and goi("GET", f"/api/v1/orders/{cu['id']}", ai=a)[0] == 403)
        gd = tao_nv("giam.doc", "director")
        rieng(gd, [HANG_CUA["order.read"], HANG_CUA["order.create"]])
        cg = tao_don(gd)
        trong_shop(f"UPDATE ord.orders SET created_at = now() - interval '10 days' WHERE id = '{cg['id']}'")
        kiem("E7 giám đốc không theo số ngày; chủ cũng vậy", ds(gd) == {cg["id"]} and cu["id"] in ds(chu))
        gioi_han(ownOrders=True, ownOrdersDays=5, byRole={"controller": {"on": True, "days": 30}})
        kiem("E7 số ngày riêng của nhóm (30) thắng số mặc định (5)", cu["id"] in ds(a))
        gioi_han(byRole={"controller": {"on": True, "days": None}})
        cs = tao_nv("cs.thuong", "cs")
        kiem("E7 bật riêng một nhóm: nhóm đó chỉ thấy đơn mình, nhóm khác thấy đủ", ds(a) == {a1["id"], a2["id"], a1["tra"], cu["id"]} and ngoai in ds(cs))
        r = [goi("PUT", "/api/v1/identity/view-limits", {**goi("GET", "/api/v1/identity/view-limits", ai=chu)[1], "ownOrdersDays": n}, ai=chu)[0] for n in (-1, 3651)]
        kiem("E7 số ngày sai (âm, quá 3650) bị từ chối", r == [422, 422] or all(z in (400, 422) for z in r), r)

    with ca("E8 nhân viên bán hàng chỉ thấy đơn gắn cho mình"):
        gioi_han(salesAssignedOnly=True)
        s = tao_nv("ban.hang", "sales", hien="Bán Hàng")
        kiem("E8 nhóm Nhân viên bán hàng theo mẫu không có quyền xem đơn nào", goi("GET", "/api/v1/orders", ai=s)[0] == 403)
        tich("sales", HANG_CUA["order.read"], True)
        gan = tao_don(b, care=s["id"])
        kiem("E8 cho nhóm xem đơn: chỉ thấy đơn gắn cho mình", ds(s) == {gan["id"]}, len(ds(s)))
        kiem("E8 đơn gắn cho người khác 403, nhóm khác không bị ảnh hưởng", goi("GET", f"/api/v1/orders/{ngoai}", ai=s)[0] == 403 and ngoai in ds(a))
        r = goi("GET", f"/api/v1/orders/{gan['id']}", ai=chu)[1]
        r = goi("PATCH", f"/api/v1/orders/{gan['id']}", {"version": r["version"], "careBy": b["id"]}, ai=chu)
        kiem("E8 chuyển đơn cho người khác phụ trách: biến mất ngay", r[0] == 200 and ds(s) == set(), ma(r))

    with ca("E9 gắn kho"):
        gioi_han()
        k = tao_nv("kho.hai", "controller", kho=[may["kho"]["KHO2"]], hien="Người Kho Hai")
        kho2 = {i[0] for i in dong(f"SELECT id FROM ord.orders WHERE warehouse_id = '{may['kho']['KHO2']}' AND deleted_at IS NULL")} if "deleted_at" in trong_shop("SELECT string_agg(column_name, ',') FROM information_schema.columns WHERE table_schema='ord' AND table_name='orders'") else {a2["id"]}
        kiem("E9 người gắn KHO2, mọi công tắc tắt: chỉ thấy đơn KHO2", ds(k) == kho2 and len(kho2) >= 1, f"{len(ds(k))} đơn")
        gioi_han(openOtherOrders=True)
        kiem("E9 mở thẳng đơn kho khác 403, kể cả khi bật 'xem chi tiết đơn người khác'", goi("GET", f"/api/v1/orders/{ngoai}", ai=k)[0] == 403)
        r = goi("GET", "/api/v1/inventory/moves?limit=100", ai=k)
        kiem("E9 sổ kho chỉ của kho mình", r[0] == 200 and {i["warehouseId"] for i in r[1]["items"]} <= {may["kho"]["KHO2"]}, {i["warehouseName"] for i in r[1].get("items", [])}.__repr__())
        try:
            tao_don(k, kho=may["kho"]["MAIN"])
            kiem("E9 lên đơn ở kho khác bị chặn", False)
        except RuntimeError as x:
            kiem("E9 lên đơn ở kho khác bị chặn", "403" in str(x), str(x)[:120])
        kiem("E9 lên đơn ở kho mình được", tao_don(k, kho=may["kho"]["KHO2"])["id"])

    with ca("E10 realtime"):
        gioi_han(ownOrders=True)
        c = http.client.HTTPConnection(may["ip"], 4190, timeout=12)
        c.request("GET", "/api/v1/stream", headers={"Host": "localhost:8443", "Origin": WEB, "Cf-Connecting-Ip": a["ip"], "Cookie": f"__Host-crm_session={a['phien']}", "Accept": "text/event-stream"})
        r = c.getresponse()
        g = tao_don(b)
        buf, han = b"", time.time() + 10
        try:
            while time.time() < han and g["id"].encode() not in buf:
                buf += r.read1(4096)
        except TimeoutError:
            pass
        t = buf.decode(errors="replace")
        kiem("E10 luồng realtime có báo đơn mới của người khác nhưng chỉ có chủ đề và mã (cố ý theo docs/quyen.md)", r.status == 200 and g["id"] in t and g["code"] not in t and "Khách" not in t and "09998" not in t, t[-400:])
        kiem("E10 theo mã trong luồng mà mở đơn thì vẫn 403", goi("GET", f"/api/v1/orders/{g['id']}", ai=a)[0] == 403)
        c.close()

    with ca("E11 màn hình"):
        with trinh_duyet() as br:
            for rong in (1512, 375):
                m = Man(br, rong, a)
                m.mo("/don", 1200)
                t = m.chu()
                kiem(f"E11 [{rong}] danh sách đơn: có đơn mình, không có đơn người khác", a1["code"] in t and b1["code"] not in t)
                m.anh("E11-danh-sach-don-minh")
                m.mo(f"/don?don={ngoai}", 1200)
                t = m.chu()
                kiem(f"E11 [{rong}] mở thẳng đơn người khác: báo lỗi có chữ, không lộ nội dung, không trắng", b1["code"] not in t and "Khách Của ban.b" not in t and len(t.strip()) > 20 and not m.loi, [z for z in t.splitlines() if "quyền" in z or "Chưa" in z][:4])
                m.anh("E11-don-nguoi-khac")
                gioi_han(ownOrders=True, openOtherOrders=True)
                m.mo(f"/don?don={ngoai}", 1200)
                t = m.chu()
                nut = [z for z in ("Thao tác", "Gửi hàng", "Sửa") if m.p.get_by_role("button", name=z, exact=True).count()]
                kiem(f"E11 [{rong}] bật cho xem chi tiết: mở được, không có nút sửa", b1["code"] in t and not nut, nut)
                m.anh("E11-chi-doc")
                gioi_han(ownOrders=True)
                m.dong()
    gioi_han()
