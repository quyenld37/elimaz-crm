"""Khung thử Phân quyền: dựng api, worker, database, màn hình thật trên runner, dữ liệu giả. Bí mật sinh lúc chạy, che trong log."""
import base64, collections, contextlib, csv, http.client, itertools, json, os, pathlib, pty, re, secrets, select, subprocess, sys, threading, time, traceback, uuid
import yaml

GOC = pathlib.Path(__file__).resolve().parents[2]
TAM = pathlib.Path(os.environ["RUNNER_TEMP"])
RA = TAM / "ra"
RA.mkdir(exist_ok=True)
ENV = TAM / "thu.env"
WEB = "https://localhost:8443"
NHAN = os.environ.get("NHAN_TRINH_DUYET") or "chromium"  # webkit: nhân của Safari
IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1"
RUNBOOK = (GOC / "docs/RUNBOOK.md").read_text()
DC = ["docker", "compose", "-f", str(GOC / "docker/compose.prod.yml"), "-f", str(GOC / ".github/thu-quyen/compose.yml"),
      "--env-file", str(ENV), "--profile", "migrate"]
bien, bi_mat, ket_qua, may = {}, [], [], {}
khoa_in = threading.Lock()


def che(v):
    with khoa_in:
        print(f"::add-mask::{v}", flush=True)
        bi_mat.append(v)
    return v


def mat_khau():
    return che("Dt-" + secrets.token_urlsafe(18))


def sach(s):
    for v in bi_mat:
        s = s.replace(v, "***")
    return s


def kiem(ten, dat, ghi=""):
    ghi = sach(ghi if isinstance(ghi, str) else json.dumps(ghi, ensure_ascii=False, default=str))
    with khoa_in:
        ket_qua.append((ten, bool(dat), ghi[:3000]))
        print(("ĐẠT   " if dat else "KHÔNG ") + ten + (f"  [{ghi[:3000]}]" if ghi else ""), flush=True)
    return dat


def noi_ra(*a):
    with khoa_in:
        print(sach(" ".join(str(x) for x in a)), flush=True)


@contextlib.contextmanager
def ca(ten):
    """Một ca hỏng giữa chừng thì ghi KHÔNG (lỗi kịch bản hay lỗi màn, xem vết) rồi chạy ca sau."""
    try:
        yield
    except Exception as e:  # noqa: BLE001
        noi_ra(traceback.format_exc()[-2500:])
        with contextlib.suppress(Exception):
            noi_ra("   API của màn cuối:", collections.Counter(Man.cuoi.api).most_common(12))
            Man.cuoi.anh("HONG-" + re.sub(r"[^A-Za-z0-9]+", "-", ten))
        kiem(f"{ten}: chạy hết ca", False, f"{type(e).__name__}: {str(e)[:700]}")


def chay(cmd, vao=None, bat=True):
    p = subprocess.run(cmd, input=vao, text=True, capture_output=True, timeout=400)
    if bat and p.returncode:
        noi_ra(p.stdout[-3000:] + p.stderr[-3000:])
        raise RuntimeError(f"lệnh lỗi {p.returncode}: {' '.join(cmd[-4:])[:200]}")
    return p


def dat_bien(**kw):
    bien.update(kw)
    ENV.write_text("".join(f"{k}={v}\n" for k, v in bien.items()))
    ENV.chmod(0o600)


def psql(sql, vai="crm_owner"):
    return chay(DC + ["exec", "-T", "postgres", "psql", "-v", "ON_ERROR_STOP=1", "-qAt", "-U", vai, "-d", "crm"], sql).stdout.strip()


def trong_shop(sql, shop=None):
    ra = psql(f"BEGIN; SELECT set_config('app.tenant_id', '{shop or may['shop']}', true);\n{sql};\nCOMMIT;")
    return ra.split("\n", 1)[1] if "\n" in ra else ""


def dong(sql):
    return [d.split("|") for d in trong_shop(sql).splitlines()]


def cid(dv="crm-api"):
    return chay(DC + ["ps", "-q", dv]).stdout.strip()


def ip(dv, mang):
    return chay(["docker", "inspect", "-f", f'{{{{(index .NetworkSettings.Networks "crm_{mang}").IPAddress}}}}', cid(dv)]).stdout.strip()


def go_tty(cmd, tra_loi):
    pid, fd = pty.fork()
    if pid == 0:
        os.execvp(cmd[0], cmd)
    man, tim, con, han = "", 0, list(tra_loi), time.time() + 120
    while time.time() < han:
        if select.select([fd], [], [], 1)[0]:
            try:
                b = os.read(fd, 4096)
            except OSError:
                break
            if not b:
                break
            man += b.decode(errors="replace")
        if con and (i := man.find(con[0][0], tim)) >= 0:
            tim = i + len(con[0][0])
            time.sleep(0.4)
            os.write(fd, (con.pop(0)[1] + "\n").encode())
    else:
        os.kill(pid, 9)
    rc = os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1])
    if rc:
        noi_ra(man[-2000:])
        raise RuntimeError(f"set-password thoát {rc}")


def dat_mk_chu(ten, email):
    pw = mat_khau()
    go_tty(DC + ["run", "--rm", "-it", "crm-migrate", "identity", "set-password", "--username", ten, "--email", email],
           [("Mật khẩu mới: ", pw), ("mật khẩu mới: ", pw), ("xác nhận: ", ten)])
    return pw


def dung_len(don=40, shop_b=False):
    s = lambda: che(secrets.token_hex(24))
    for d in (GOC / "docker/compose.prod.env.example").read_text().splitlines():
        if d and not d.startswith("#"):
            k, v = d.split("=", 1)
            bien[k] = v
    chu, app, fs = s(), s(), s()
    dat_bien(CRM_IMAGE="crm:thu", CRM_POSTGRES_IMAGE="crm-postgres:thu", POSTGRES_PASSWORD=s(), HEALTH_TOKEN=s(),
             SELFTEST_WEBHOOK_SECRET=s(), S3_ACCESS_KEY_ID="crm-app-dev", S3_SECRET_ACCESS_KEY="crm-app-dev-only-not-a-secret",
             CRM_SEAWEEDFS_S3_CONFIG=str(GOC / "docker/seaweedfs/s3.json"), S3_BUCKET_PREFIX="crm-", DB_DISK_BUDGET_BYTES="100000000000",
             CRM_APP_DATABASE_URL=f"postgres://crm_app:{app}@postgres:5432/crm?sslmode=disable",
             CRM_OWNER_DATABASE_URL=f"postgres://crm_owner:{chu}@postgres:5432/crm?sslmode=disable",
             CONSOLE_ORIGINS=WEB, STAFF_AUTH="password",
             SESSION_KEYS="k1:" + che(base64.b64encode(secrets.token_bytes(32)).decode()),
             THU_FIELD_ENC_KEYS="k1:" + che(base64.b64encode(secrets.token_bytes(32)).decode()), THU_META_APP_SECRET=che(secrets.token_hex(16)))
    chay(DC + ["up", "-d", "--wait", "postgres", "seaweedfs"])
    chay(DC + ["exec", "-T", "-e", f"CONSOLE_ORIGINS={WEB}", "seaweedfs", "sh", "/opt/bootstrap.sh", "main", "http://127.0.0.1:8333", "/etc/seaweedfs/s3.json"])
    sql = next("\n".join(d[len(m[1]):] for d in m[2].splitlines()) + "\n"
               for m in re.finditer(r"^( *)```sql\n(.*?)^ *```", RUNBOOK, re.S | re.M) if "CREATE ROLE crm_owner" in m[2])
    for v in (chu, app, fs):
        sql = sql.replace("<mới>", v, 1)
    psql(sql, "postgres")
    # Đĩa runner có lúc ghi chậm hơn hạn 300 ms của đăng nhập (máy chủ thật 1-6 ms): không chờ đĩa ở mỗi lần ghi.
    psql("ALTER DATABASE crm SET synchronous_commit = off", "postgres")
    chay(DC + ["run", "--rm", "-T", "crm-migrate"])
    noi_ra(chay(DC + ["run", "--rm", "-T", "crm-migrate", "seed-staging", "--tenant-name", "Shop thử", "--products", "12",
                      "--variants-per-product", "3", "--customers", str(max(don, 45)), "--orders", str(don), "--seed", "7"]).stdout)
    may["shop"] = psql("SELECT id FROM platform.tenants WHERE name = 'Shop thử'")
    chu_nv = {"ten": "chu.shop", "pw": dat_mk_chu("chu.shop", "chu@thu.elimaz.invalid"), "nhom": "owner"}
    if shop_b:
        chay(DC + ["run", "--rm", "-T", "crm-migrate", "seed-dev", "chu.b@thu.elimaz.invalid"])
        may["shop_b"] = psql("SELECT id FROM platform.tenants WHERE name <> 'Shop thử'")
        may["chu_b"] = {"ten": "chu.b", "pw": dat_mk_chu("chu.b", "chu.b@thu.elimaz.invalid"), "nhom": "owner"}
    chay(DC + ["up", "-d", "--wait", "crm-api"])
    chay(DC + ["up", "-d", "crm-worker", "cong"])
    may["ip"] = ip("crm-api", "edge")
    may["chu"] = dang_nhap(chu_nv)
    may["kho"] = dict(dong("SELECT code, id FROM inventory.warehouses"))
    for _ in range(60):
        if subprocess.run(["curl", "-ksf", "-o", "/dev/null", WEB + "/"]).returncode == 0:
            break
        time.sleep(1)


so_ip = itertools.count(10)


def goi(cach, duong, than=None, ai=None, phien=None, quen=None, dia_chi=None, khoa=True, tho=False, thu_lai=True, kieu="application/json"):
    """Gọi thẳng api bằng phiên của `ai`. Trả (mã, JSON, Set-Cookie); tho: chữ nguyên thay cho JSON."""
    phien = phien or (ai or {}).get("phien")
    h = {"Host": "localhost:8443", "Origin": WEB, "Cf-Connecting-Ip": dia_chi or (ai or {}).get("ip", "203.0.113.9")}
    cks = [f"__Host-crm_session={phien}"] * bool(phien) + [f"__Host-crm_device={quen}"] * bool(quen)
    if cks:
        h["Cookie"] = "; ".join(cks)
    if cach != "GET":
        h["Content-Type"] = kieu
        if khoa:
            h["Idempotency-Key"] = str(uuid.uuid4())
    for _ in range(6):
        c = http.client.HTTPConnection(may["ip"], 4190, timeout=40)
        c.request(cach, duong, than if than is None or isinstance(than, bytes) else json.dumps(than).encode(), h)
        r = c.getresponse()
        raw = r.read() if "/api/v1/stream" not in duong else b""
        c.close()
        if r.status != 429 or not thu_lai:
            break
        time.sleep(min(int(r.headers.get("Retry-After") or 5), 61))
    if tho:
        return r.status, raw.decode(errors="replace"), []
    try:
        obj = json.loads(raw) if raw else {}
    except ValueError:
        obj = {}
    return r.status, obj, r.headers.get_all("Set-Cookie") or []


def ma(r):
    return f"{r[0]} {r[1].get('error', '') if isinstance(r[1], dict) else ''}".strip()


def vao(ten, pw, quen=None, dia_chi="203.0.113.10"):
    r = goi("POST", "/api/v1/auth/login", {"username": ten, "password": pw}, quen=quen, dia_chi=dia_chi, khoa=False, thu_lai=False)
    ck = {c.split("=", 1)[0]: che(c.split("=", 1)[1].split(";")[0]) for c in r[2]}
    return r, ck.get("__Host-crm_session"), ck.get("__Host-crm_device")


def dang_nhap(nv):
    nv.setdefault("ip", f"198.51.{next(so_ip) % 250}.{secrets.randbelow(250) + 1}")
    r, nv["phien"], nv["quen"] = vao(nv["ten"], nv["pw"], dia_chi=nv["ip"])
    if r[0] == 401:  # ADR-53: lỗi máy chủ giữa chừng (database runner nghẽn lúc khởi động) cũng trả 401; thử lại một lần, có ghi
        noi_ra(f"   {nv['ten']}: đăng nhập đúng mà 401, thử lại (xem LỖI MÁY CHỦ ở cuối)")
        time.sleep(3)
        r, nv["phien"], nv["quen"] = vao(nv["ten"], nv["pw"], dia_chi=nv["ip"])
    if r[0] != 204:
        raise RuntimeError(f"{nv['ten']} không đăng nhập được: {ma(r)}")
    return nv


def tao_nv(ten, nhom, kho=None, hien=None, ai=None):
    pw = mat_khau()
    r = goi("POST", "/api/v1/identity/users", {"username": ten, "password": pw, "displayName": hien or ten, "roleKey": nhom,
                                               "warehouseIds": kho or None}, ai=ai or may["chu"])
    if r[0] != 201:
        raise RuntimeError(f"tạo {ten}: {ma(r)} {r[1]}")
    return dang_nhap({"ten": ten, "pw": pw, "nhom": nhom, "id": r[1]["id"], "hien": hien or ten})


def ban_moi(nv, ai=None):
    return next(x for x in goi("GET", "/api/v1/identity/users", ai=ai or may["chu"])[1] if x["id"] == nv["id"])


def xep(nv, nhom, kho=None, ai=None):
    return goi("PUT", f"/api/v1/identity/staff/{nv['id']}/access",
               {"version": ban_moi(nv)["version"], "roleKey": nhom, "warehouseIds": kho or None}, ai=ai or may["chu"])


def rieng(nv, dong_tich, ai=None):
    v = goi("GET", f"/api/v1/identity/staff/{nv['id']}/permissions", ai=may["chu"])[1]["version"]
    return goi("PUT", f"/api/v1/identity/staff/{nv['id']}/permissions", {"ticked": sorted(dong_tich), "version": v}, ai=ai or may["chu"])


def tich(nhom, hang, on, ai=None):
    m = goi("GET", "/api/v1/identity/permission-matrix", ai=may["chu"])[1]
    v = next(x["version"] for x in m["roles"] if x["key"] == nhom)
    return goi("PUT", f"/api/v1/identity/roles/{nhom}/functions/{hang.replace('/', '%2F')}", {"on": on, "version": v}, ai=ai or may["chu"])


def gioi_han(**kw):
    v = goi("GET", "/api/v1/identity/view-limits", ai=may["chu"])[1]
    moi = {"ownOrders": False, "ownOrdersDays": None, "byRole": {}, "salesAssignedOnly": False, "openOtherOrders": False, "version": v["version"], **kw}
    r = goi("PUT", "/api/v1/identity/view-limits", moi, ai=may["chu"])
    if r[0] != 200:
        raise RuntimeError(f"đặt giới hạn: {ma(r)} {r[1]}")
    return r


def me(ai):
    return goi("GET", "/api/v1/me", ai=ai)


# ---- Nguồn mong đợi: tài liệu và hợp đồng, không lấy từ máy chủ đang thử ----
HANG = list(csv.DictReader((GOC / "internal/modules/identity/functions.tsv").open(), delimiter="\t", quoting=csv.QUOTE_NONE))
SAN_SANG = [h for h in HANG if h["state"] == "ready"]
HANG_CUA = {h["key"]: h["id"] for h in SAN_SANG}
NHOM = ["data_entry", "controller", "reconciler", "accounting", "store_manager", "cashier", "cs_lead", "cs", "purchaser", "sales",
        "stock_keeper", "stock_staff", "director", "vendor"]
QUYEN_NHOM = {n: set() for n in NHOM + ["owner", "shipper"]}
for m in re.finditer(r"^\| `([a-z0-9_.]+)` \| ([^|]+) \| [^|]+ \| ([^|]+) \|", (GOC / "docs/quyen.md").read_text(), re.M):
    for n in m[3].split(","):
        if n.strip() in QUYEN_NHOM:
            QUYEN_NHOM[n.strip()].add(m[1])


def hop_dong():
    d = yaml.load((GOC / "openapi/openapi.yaml").read_text(), Loader=getattr(yaml, "CSafeLoader", yaml.SafeLoader))
    ts, ra = d["components"]["parameters"], []
    for p, o in d["paths"].items():
        chung = o.get("parameters", [])
        for m, x in o.items():
            if m in ("get", "post", "put", "patch", "delete"):
                ps = [ts[q["$ref"].split("/")[-1]] if "$ref" in q else q for q in chung + x.get("parameters", [])]
                ra.append({"op": x["operationId"], "cach": m.upper(), "duong": p, "quyen": x.get("x-permission"), "khoa_dv": x.get("x-auth") == "service_key",
                           "chung": x.get("x-authenticated"), "mo": x.get("x-public"), "than": "requestBody" in x,
                           "kieu": "application/octet-stream" if x["operationId"] == "uploadConversationMedia" else "application/json", "tham": ps})
    return ra


def duong_that(rt, ids=None, day_du=False):
    """Đường có mã thật (ids: tên tham số → mã) hay mã giả; day_du: điền cả query bắt buộc."""
    ids = ids or {}
    d = rt["duong"]
    for p in rt["tham"]:
        if p["in"] == "path":
            d = d.replace("{%s}" % p["name"], str(ids.get(p["name"], ids.get("*", uuid.uuid4()))))
    d = re.sub(r"\{[^}]+\}", lambda _: str(uuid.uuid4()), d)
    q = []
    for p in rt["tham"]:
        if day_du and p["in"] == "query" and p.get("required"):
            sc = p.get("schema", {})
            n = p["name"]
            v = ids.get(n) or (sc.get("enum") or [None])[0] or ("2026-01-01" if n in ("from", "date") else "2026-12-31" if n == "to" else None)
            if v is None:
                v = "1" if sc.get("type") == "integer" else "day" if n == "rowBy" else str(uuid.uuid4())
            q.append(f"{n}={v}")
    return d + ("?" + "&".join(q) if q else "")


# ---- Trình duyệt ----
@contextlib.contextmanager
def trinh_duyet():
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        b = getattr(p, NHAN).launch()
        try:
            yield b
        finally:
            b.close()


class Man:
    """Một máy của một người: ngữ cảnh trình duyệt riêng, gom lỗi trang và câu trả lời 4xx/5xx của API."""

    def __init__(self, b, rong=1512, nv=None, dia_chi=None, bang_cookie=True):
        self.ctx = b.new_context(viewport={"width": rong, "height": 900 if rong > 600 else 812}, ignore_https_errors=True, locale="vi-VN",
                                 timezone_id="Asia/Ho_Chi_Minh", has_touch=rong < 600, is_mobile=rong < 600,
                                 **({"user_agent": IPHONE, "device_scale_factor": 3} if NHAN == "webkit" and rong < 600 else {}),
                                 extra_http_headers={"X-Thu-Ip": dia_chi or (nv or {}).get("ip", f"192.0.2.{secrets.randbelow(250) + 1}")})
        if nv and bang_cookie:
            self.ctx.add_cookies([{"name": "__Host-crm_session", "value": nv["phien"], "url": WEB + "/", "secure": True, "httpOnly": True}])
        self.p = self.ctx.new_page()
        self.p.set_default_timeout(15000)
        self.loi, self.api, self.dut, self.rong = [], [], [], rong
        Man.cuoi = self
        self.p.on("requestfailed", lambda q: self.dut.append(q.url.split("8443")[-1]) if "NETWORK_CHANGED" in (q.failure or "") else None)
        self.p.on("pageerror", lambda e: self.loi.append(str(e)[:300]))
        self.p.on("response", lambda r: self.api.append((r.status, r.request.method, r.url.split("8443")[1].split("?")[0])) if "/api/" in r.url else None)

    def mo(self, duong, cho=900):
        self.loi.clear(), self.api.clear()
        Man.cuoi = self
        for lan in range(5):  # mạng docker của runner vừa đổi thì mở lại: đứt giữa chừng, không phải lỗi màn
            self.dut.clear(), self.api.clear(), self.loi.clear()
            try:
                self.p.goto(WEB + duong, wait_until="load")
            except Exception as e:  # noqa: BLE001
                if "ERR_NETWORK_CHANGED" not in str(e) or lan == 4:
                    raise
            self.yen(cho)
            if not self.dut:
                break
            noi_ra(f"   mạng runner đổi lúc mở {duong}, mở lại: {self.dut[:2]}")
            self.p.wait_for_timeout(2000)
        return self

    def yen(self, cho=500):
        with contextlib.suppress(Exception):
            self.p.wait_for_load_state("networkidle", timeout=3000)
        self.p.wait_for_timeout(cho)

    def chu(self):
        return self.p.locator("body").inner_text()

    def anh(self, ten):
        f = RA / f"{ten}-{self.rong}.png"
        self.p.screenshot(path=str(f))
        return f.name

    def dang_nhap(self, ten, pw):
        self.p.fill("#dn-ten", ten)
        self.p.fill("#dn-mat-khau", pw)
        self.p.get_by_role("button", name="Đăng nhập", exact=True).click()

    def dong(self):
        self.ctx.close()


KHONG_QUYEN = "Bạn không có quyền truy cập trang này"


def xong(phan):
    hong = [x for x in ket_qua if not x[1]]
    (RA / f"ket-qua-{phan}.json").write_text(json.dumps([{"ten": a, "dat": b, "ghi": c} for a, b, c in ket_qua], ensure_ascii=False, indent=1))
    if s := os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(s, "a") as f:
            f.write(f"## {phan}: {len(ket_qua) - len(hong)}/{len(ket_qua)} đạt\n\n| Kết quả | Kiểm | Ghi |\n|---|---|---|\n")
            for a, b, c in ket_qua:
                f.write(f"| {'ĐẠT' if b else '**KHÔNG**'} | {a} | {c[:600].replace('|', '/').replace(chr(10), ' ')} |\n")
    log = "".join(chay(["docker", "logs", cid(dv)]).stdout + chay(["docker", "logs", cid(dv)]).stderr for dv in ("crm-api", "crm-worker") if cid(dv))
    lo = [v for v in bi_mat if v in log]
    print(f"log máy chủ: {len(log.splitlines())} dòng, bí mật lọt: {len(lo)}")
    for d in [d for d in log.splitlines() if ('"level":"ERROR"' in d or "panic" in d) and "api.telegram.org" not in d][:25]:
        noi_ra("  LỖI MÁY CHỦ:", d[:500])
    print(f"{phan}: {len(ket_qua) - len(hong)}/{len(ket_qua)} đạt")
    sys.exit(1 if hong or lo else 0)
