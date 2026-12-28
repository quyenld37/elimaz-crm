"""D. Che SĐT khách."""
import urllib.request, zipfile, io
from chung import *

KHOA = HANG_CUA["customer.phone.read"]


def so_dt():
    return {d[0] for d in dong("SELECT DISTINCT regexp_replace(value, '[^0-9]', '', 'g') FROM customer.customer_identities WHERE kind = 'phone' "
                               "UNION SELECT DISTINCT regexp_replace(ship_phone, '[^0-9]', '', 'g') FROM ord.orders WHERE ship_phone <> ''")}


def dang(so):
    """Mọi cách viết của một số: 84…, +84…, 0…, 9 số lõi."""
    return so[-9:]


def lo(chu, loi_so):
    x = re.sub(r"(?<=\d)[ .\-](?=\d)", "", chu)
    return [s for s in loi_so if s in x]


def hoi_thoai(khach):
    trong_shop(f"""WITH a AS (INSERT INTO channel.channel_accounts (tenant_id, seller_id, channel, external_id, name)
        SELECT tenant_id, id, 'facebook', 'trang-gia', 'Trang Giả' FROM catalog.sellers LIMIT 1 RETURNING tenant_id, id)
        INSERT INTO conversation.conversations (tenant_id, channel_account_id, customer_id, kind, external_thread_ref, last_message_at, last_customer_message_at)
        SELECT tenant_id, id, '{khach}', 'inbox', 'luong-gia', now(), now() FROM a""")
    return trong_shop("SELECT id FROM conversation.conversations LIMIT 1")


def don_db(i):
    return dong(f"SELECT ship_phone, ship_address->>'phone', ship_address->>'name', version FROM ord.orders WHERE id = '{i}'")[0]


def d():
    chu = may["chu"]
    loi_so = {dang(s) for s in so_dt()}
    goc = dong("SELECT o.id, o.customer_id, o.ship_phone, o.code, (SELECT variant_id FROM ord.order_items i WHERE i.order_id = o.id LIMIT 1) FROM ord.orders o "
               "WHERE status = 'confirmed' AND packing_status = 'none' ORDER BY id LIMIT 6")
    don, khach, sdt, ma_don, bien_the = goc[0]
    so0 = "0" + dang(sdt)
    che_ = "******" + sdt[-4:]
    ht = hoi_thoai(khach)
    # Người được mọi dòng của bảng tích trừ đúng dòng Hiển thị SĐT; thêm vài khóa không có dòng (người chuyển từ mô hình cũ còn giữ).
    x = tao_nv("mu.so", "director", hien="Người Bị Che")
    moi_dong = [h["id"] for h in SAN_SANG if h["id"] != KHOA]
    r = rieng(x, moi_dong)
    kiem("D0 chuẩn bị: người có mọi dòng quyền trừ 'Hiển thị số điện thoại khách hàng'", r[0] == 200, ma(r))
    them = "'customer.export','report.export','report.exports.manage','promotion.birthday.manage','customer.feedback.read','order.requests.read','customer.merge','live.operate','fulfillment.callbacks.work','order.duplicates.resolve'"
    trong_shop(f"UPDATE identity.staff_access SET own_permissions = own_permissions || ARRAY[{them}] WHERE user_id = '{x['id']}'")
    co = {g["permission"] for g in me(x)[1]["grants"]}
    kiem("D0 chuẩn bị: thêm khóa xuất tệp cho người bị che", "customer.export" in co and "customer.phone.read" not in co)
    kiem("D0 14 nhóm mẫu không nhóm nào có sẵn quyền thấy đủ SĐT", not [n for n in NHOM if "customer.phone.read" in QUYEN_NHOM[n]])
    ids = {"id": don, "*": don}

    with ca("D1 quét mọi route đọc"):
        tra = goi("POST", f"/api/v1/orders/{don}/returns", {"kind": "customer_return", "lines": [{"orderItemId": trong_shop(f"SELECT id FROM ord.order_items WHERE order_id = '{don}' LIMIT 1"), "qty": 1}], "reason": "thử"}, ai=chu)
        tr = tra[1].get("id", "")
        gh = trong_shop("SELECT coalesce((SELECT id::text FROM fulfillment.shipments LIMIT 1), '')")

        def quet(ai):
            ra, dem = {}, 0
            for rt in hop_dong():
                if rt["cach"] != "GET" or rt["khoa_dv"] or rt["mo"] or rt["op"] == "stream":
                    continue
                p = rt["duong"]
                m = {"returnId": tr, "orderId": don, "customerId": khach, "id": don if "/orders/" in p else khach if "/customers/" in p else ht if "/conversations/" in p else tr if "/returns/" in p else gh or don}
                r = goi("GET", duong_that(rt, m, True), ai=ai, tho=True)
                dem += r[0] == 200
                if (l := lo(r[1], loi_so)):
                    ra[rt["op"]] = len(l)
            return ra, dem
        thay_chu, n1 = quet(chu)
        thay_x, n2 = quet(x)
        kiem("D1 đối chứng: chủ shop thấy SĐT đủ số ở nhiều route", len(thay_chu) >= 6, f"{n1} route 200; {thay_chu}")
        kiem("D1 người bị che gọi MỌI route đọc của hợp đồng: không câu trả lời nào có SĐT đủ số", not thay_x, thay_x or f"{n2} route 200")

    with ca("D2 đơn, khách, hộp chat theo API"):
        o = goi("GET", f"/api/v1/orders/{don}", ai=x)[1]
        kiem("D2 chi tiết đơn: số che còn 4 số cuối", o["shipAddress"]["phone"] == che_, o["shipAddress"]["phone"])
        k = goi("GET", f"/api/v1/customers/{khach}", ai=x)[1]
        kiem("D2 hồ sơ khách: danh tính SĐT và địa chỉ đều che", all(i["value"] == che_ for i in k["identities"] if i["kind"] == "phone") and all("******" in a["address"]["phone"] for a in k["addresses"]), [i["value"] for i in k["identities"]])
        c = goi("GET", f"/api/v1/conversations/{ht}/customer-card", ai=x)[1]
        cc = goi("GET", f"/api/v1/conversations/{ht}/customer-card", ai=chu)[1]
        kiem("D2 thẻ khách cạnh hộp chat: che; chủ thấy đủ", c["customer"]["phones"] == [che_] and lo(json.dumps(cc), {dang(sdt)}), c["customer"].get("phones"))

    with ca("D3 ô tìm"):
        kq = {}
        for op, d_ in (("khách", "/api/v1/customers"), ("đơn", "/api/v1/orders"), ("số đếm đơn", "/api/v1/orders/counts"), ("trả hàng", "/api/v1/returns"), ("hội thoại", "/api/v1/conversations")):
            kq[op] = [ma(goi("GET", f"{d_}?q={q}", ai=x)) for q in (so0, sdt[-4:], sdt[-6:], so0[:7])]
            kiem(f"D3 tìm {op}: đủ số và 4 số cuối được, một khúc số khác bị từ chối", [v.split()[0] for v in kq[op]] == ["200", "200", "422", "422"] and kq[op][2].endswith("query_too_short"), kq[op])
        a = goi("GET", f"/api/v1/orders?q={so0}", ai=x)[1]["items"]
        kiem("D3 tìm đơn bằng đủ số ra đúng đơn, số trong kết quả vẫn che", any(i["id"] == don for i in a) and all("*" in i.get("shipPhone", "*") for i in a), len(a))
        a = goi("GET", f"/api/v1/customers?q={sdt[-6:]}", ai=chu)
        kiem("D3 đối chứng: chủ tìm được bằng 6 số cuối (người bị che thì không)", a[0] == 200 and len(a[1]["items"]) > 0, ma(a))
        dai = [goi("GET", "/api/v1/customers?q=" + urllib.request.quote(q), ai=x)[0] for q in ("+84" + dang(sdt), "0" + dang(sdt)[:3] + " " + dang(sdt)[3:6] + " " + dang(sdt)[6:])]
        kiem("D3 đủ số viết +84 hay có dấu cách vẫn tìm được", dai == [200, 200], dai)

    with ca("D4 tạo, sao chép, sửa đơn, sửa địa chỉ"):
        that = don_db(don)
        r = goi("PATCH", f"/api/v1/orders/{don}", {"version": int(that[3]), "shipAddress": {"name": "Tên Mới Đã Sửa", "line": "Số 9 đường thử", "provinceCode": "79", "wardCode": "26740"}}, ai=x)
        s = don_db(don)
        kiem("D4 người bị che sửa tên, địa chỉ đơn: SĐT thật trong database còn nguyên", r[0] == 200 and s[:2] == that[:2] and s[2] == "Tên Mới Đã Sửa", ma(r))
        r = goi("PATCH", f"/api/v1/orders/{don}", {"version": int(s[3]), "shipAddress": {"name": "A", "phone": che_, "line": "Số 9 đường thử", "provinceCode": "79", "wardCode": "26740"}}, ai=x)
        kiem("D4 gửi số đang che khi sửa đơn: bị từ chối, số thật còn nguyên", ma(r) == "422 phone_masked" and don_db(don)[:2] == that[:2], ma(r))
        dc = {"name": "Khách Cũ", "line": "Số 1 đường thử", "provinceCode": "79", "wardCode": "26740"}
        hang = [{"variantId": bien_the, "qty": 1}]
        r = goi("POST", "/api/v1/orders", {"customerId": khach, "intent": "new", "items": hang, "shipAddress": dc, "shippingFee": 0}, ai=x)
        kiem("D4 tạo đơn cho khách cũ mà không gửi SĐT: đơn mới mang số thật", r[0] == 201 and dang(don_db(r[1]["id"])[0]) == dang(sdt), ma(r))
        kiem("D4 câu trả lời lúc tạo đơn cũng che", r[0] == 201 and not lo(json.dumps(r[1]), loi_so))
        r = goi("POST", "/api/v1/orders", {"customerId": khach, "copiedFromOrderId": don, "phoneFromOrderId": don, "intent": "new", "items": hang, "shipAddress": dc, "shippingFee": 0}, ai=x)
        kiem("D4 sao chép đơn: đơn mới mang số thật", r[0] == 201 and dang(don_db(r[1]["id"])[0]) == dang(sdt), ma(r))
        r = goi("POST", "/api/v1/orders", {"customerId": khach, "intent": "new", "items": hang, "shipAddress": {**dc, "phone": che_}, "shippingFee": 0}, ai=x)
        kiem("D4 tạo đơn với số đang che: bị từ chối", ma(r) == "422 phone_masked", ma(r))
        r = goi("POST", f"/api/v1/customers/{khach}/addresses", {"address": {**dc, "phone": so0}, "isDefault": True}, ai=chu)
        a = dong(f"SELECT id, phone, version FROM customer.customer_addresses WHERE customer_id = '{khach}' AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1")
        if r[0] not in (200, 201) or not a:
            kiem("D4 chuẩn bị địa chỉ khách", False, ma(r))
        else:
            r = goi("PATCH", f"/api/v1/customers/{khach}/addresses/{a[0][0]}", {"version": int(a[0][2]), "address": {**dc, "name": "Tên Địa Chỉ Mới"}}, ai=x)
            b_ = dong(f"SELECT phone, recipient_name, version FROM customer.customer_addresses WHERE id = '{a[0][0]}'")[0]
            kiem("D4 người bị che sửa địa chỉ khách: SĐT thật còn nguyên", r[0] == 200 and b_[:2] == [a[0][1], "Tên Địa Chỉ Mới"] and not lo(json.dumps(r[1]), loi_so), ma(r))
            r = goi("PATCH", f"/api/v1/customers/{khach}/addresses/{a[0][0]}", {"version": int(b_[2]), "address": {**dc, "phone": che_}}, ai=x)
            kiem("D4 sửa địa chỉ với số đang che: bị từ chối", ma(r) == "422 phone_masked", ma(r))
        r = goi("POST", "/api/v1/customers", {"fullName": "Khách Trùng", "phone": so0}, ai=x)
        kiem("D4 tạo khách trùng số: báo trùng, không lộ số đủ", r[0] == 409 and not lo(json.dumps(r[1]).replace(so0, ""), loi_so), ma(r))

    with ca("D5 tệp xuất"):
        def xuat(ai):
            r = goi("POST", "/api/v1/reports/customers/exports", {"params": {}}, ai=ai)
            i = r[1].get("id")
            for _ in range(50):
                s = goi("GET", f"/api/v1/reports/customers/exports/{i}", ai=chu)[1]
                if s.get("status") in ("ready", "failed", "expired"):
                    return i, s
                time.sleep(2)
            return i, {"status": f"quá hạn chờ {ma(r)} {r[1]}"}

        def tai(ai, i):
            r = goi("GET", f"/api/v1/reports/customers/exports/{i}/file", ai=ai)
            if r[0] != 200:
                return ma(r), ""
            u = r[1]["url"].replace("http://seaweedfs:8333", f"http://{ip('seaweedfs', 'default')}:8333")
            b = urllib.request.urlopen(urllib.request.Request(u, headers={"Host": "seaweedfs:8333"}), timeout=20).read()
            z = zipfile.ZipFile(io.BytesIO(b))
            return ma(r), "\n".join(z.read(n).decode() for n in z.namelist() if n.endswith(".xml"))
        i, s = xuat(chu)
        r, t = tai(chu, i)
        kiem("D5 đối chứng: chủ xuất danh sách khách, tệp Excel có đủ số", s["status"] == "ready" and len(lo(t, loi_so)) > 10, f"{s['status']}, {len(lo(t, loi_so))} số, {r}")
        r2 = goi("GET", f"/api/v1/reports/customers/exports/{i}/file", ai=x)
        kiem("D5 người bị che không tải được tệp đủ số của chủ", r2[0] in (403, 404), ma(r2))
        j, s = xuat(x)
        r, t = tai(x, j)
        kiem("D5 người bị che tự xuất: tệp chỉ có số đã che", s["status"] == "ready" and "******" in t and not lo(t, loi_so), f"{s['status']}, {r}, {t.count('******')} ô che")
        r = goi("POST", "/api/v1/birthday-customers/export", {}, ai=x)
        kiem("D5 tệp khách sinh nhật (CSV) không có số đủ", r[0] == 200 and not lo(json.dumps(r[1]), loi_so), ma(r))

    with ca("D6 màn hình"):
        with trinh_duyet() as b:
            for rong in (1512, 375):
                m = Man(b, rong, x)
                for ten, duong in (("don", "/don"), ("chi-tiet-don", f"/don?don={don}"), ("sua-don-moi", f"/don/moi?khach={khach}"), ("khach", "/khach"), ("ho-so-khach", f"/khach?khach={khach}"),
                                   ("tra-hang", "/don/tra-hang"), ("hop-chat", f"/inbox/{ht}"), ("trung", "/don/trung")):
                    m.mo(duong, 1200)
                    t = m.chu() + " ".join(str(v) for v in m.p.eval_on_selector_all("input,textarea,a[href]", "e => e.map(x => (x.value || '') + ' ' + (x.href || ''))"))
                    m.anh(f"D6-{ten}")
                    can_che = ten in ("don", "chi-tiet-don", "khach", "ho-so-khach", "hop-chat")
                    if rong < 600 and ten == "hop-chat":
                        can_che = False  # khung khách nằm sau một nút ở điện thoại
                    kiem(f"D6 [{rong}] màn {ten}: không có số đủ{', có số che' if can_che else ''}", not lo(t, loi_so) and (not can_che or "****" in t or "••••" in t or sdt[-4:] in t) and not m.loi, m.loi or lo(t, loi_so))
                with ca(f"D6 [{rong}] phiếu in"):
                    m.p.wait_for_timeout(61000)  # tám màn mở liền nhau chạm trần 300 yêu cầu/phút của một người
                    m.mo(f"/don?don={don}", 1200)
                    m.p.get_by_role("button", name="In đơn").last.click()
                    m.p.locator("iframe[title]").first.wait_for()
                    m.p.wait_for_timeout(1500)
                    t = m.p.frame_locator("iframe[title]").first.locator("body").inner_text()
                    m.anh("D6-phieu-in")
                    kiem(f"D6 [{rong}] phiếu in: số che, có câu cảnh báo shipper không gọi được", not lo(t, loi_so) and "****" in t and "SĐT khách trên phiếu đang bị che" in m.chu(), [z for z in t.splitlines() if "**" in z])
                m.dong()

            with ca("D7 sửa đơn, copy đơn bằng màn"):
                m = Man(b, 1512, x)
                dd = goc[1]
                that = don_db(dd[0])
                m.mo(f"/don?don={dd[0]}", 1200)
                m.p.get_by_role("button", name="Thao tác").last.click()
                m.p.get_by_role("menuitem", name="Sửa", exact=True).click()
                m.p.wait_for_timeout(1500)
                if m.p.locator("#khach-name").count() == 0:
                    m.anh("D7-form-sua-khong-thay-o-ten")
                m.p.locator("#khach-name").fill("Tên Sửa Trên Màn")
                m.anh("D7-form-sua")
                o_so = m.p.locator("#khach-sdt").input_value()
                m.p.get_by_role("button", name="Lưu", exact=True).last.click()
                m.p.wait_for_timeout(2500)
                s = don_db(dd[0])
                kiem("D7 màn Sửa đơn: ô SĐT hiện số che, lưu xong tên đổi, số thật còn nguyên", "*" in o_so and s[:2] == that[:2] and s[2] == "Tên Sửa Trên Màn", (o_so, s[2]))
                m.mo(f"/don?don={dd[0]}", 1200)
                m.p.get_by_role("button", name="Thao tác").last.click()
                m.p.get_by_role("menuitem", name="Copy đơn hàng", exact=True).click()
                m.p.wait_for_timeout(2000)
                m.anh("D7-copy-don")
                n = int(trong_shop("SELECT count(*) FROM ord.orders"))
                m.p.get_by_role("button", name="Lưu", exact=True).last.click()
                m.p.wait_for_timeout(3000)
                m.anh("D7-copy-don-da-luu")
                moi = dong("SELECT ship_phone, customer_id FROM ord.orders ORDER BY id DESC LIMIT 1")[0]
                kiem("D7 màn Copy đơn: đơn mới mang số thật, đúng khách", int(trong_shop("SELECT count(*) FROM ord.orders")) == n + 1 and moi[0] == that[0] and moi[1] == dd[1], [z for z in m.chu().splitlines() if "SĐT" in z][:5])

                rieng(x, moi_dong + [KHOA])
                kiem("D8 tích quyền Hiển thị SĐT: lần gọi kế tiếp thấy đủ ngay, không phải đăng nhập lại", lo(goi("GET", f"/api/v1/orders/{don}", ai=x, tho=True)[1], {dang(sdt)}))
                m.mo(f"/don?don={don}", 1500)
                kiem("D8 màn chi tiết đơn hiện đủ số", lo(m.chu(), {dang(sdt)}))
                m.anh("D8-thay-du")
                r = goi("GET", f"/api/v1/customers?q={sdt[-6:]}", ai=x)
                kiem("D8 có quyền thì tìm bằng 6 số cuối được", r[0] == 200 and r[1]["items"], ma(r))
                rieng(x, moi_dong)
                kiem("D8 bỏ tích: che lại ngay", not lo(goi("GET", f"/api/v1/orders/{don}", ai=x, tho=True)[1], loi_so))
                m.dong()
