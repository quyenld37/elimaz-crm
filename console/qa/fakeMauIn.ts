// Mẫu in giả cho dev:gia: mẫu đang dùng, lưu, lịch sử. Từ chối mẫu theo đúng luật máy chủ (templateCheck.ts, đối chiếu
// với ValidateBody của PR CD-3). Chạy trong bộ nhớ, khởi động lại là về như đầu.
import { scanTemplate } from "../src/screens/mau-in/templateCheck.ts";
import { ORDER_KINDS, RETURN_KIND_PRINT } from "../src/shared/in/printTemplates.ts";
import { printKeywords } from "./mauInKeywords.ts";

type Obj = Record<string, unknown>;
interface Reply {
  status: number;
  body: unknown;
}
interface Version {
  id: string;
  kind: string;
  version: number;
  body: string | null;
  copies: number;
  createdBy: { id: string; name: string };
  createdAt: string;
}

const err = (status: number, error: string, more: Obj = {}): Reply => ({
  status,
  body: { error, request_id: "gia-mau-in", ...more },
});
const id = (n: number) => `0195f3b2-00f4-7000-8000-${String(n).padStart(12, "0")}`;
const KINDS = [...ORDER_KINDS, RETURN_KIND_PRINT];
const OWNER = { id: id(901), name: "Chủ shop" };
const STAFF = { id: id(902), name: "Nguyễn Thị Quản Lý Cửa Hàng" };
const a5 = KINDS.find((k) => k.key === "a5")?.body ?? "";

/** Cũ trước, mới sau. Khổ A5 từng sửa rồi quay về mẫu gốc. */
const VERSIONS: Version[] = [
  {
    id: id(1),
    kind: "a5",
    version: 1,
    body: a5.replace("ĐƠN NGOÀI SÀN", "ELIMAZ CẢM ƠN QUÝ KHÁCH"),
    copies: 2,
    createdBy: OWNER,
    createdAt: "2026-11-19T03:20:00Z",
  },
  { id: id(2), kind: "a5", version: 2, body: null, copies: 1, createdBy: STAFF, createdAt: "2026-12-02T08:05:00Z" },
];

const latest = (kind: string) => VERSIONS.findLast((v) => v.kind === kind);
const view = (kind: string) => {
  const v = latest(kind);
  return {
    kind,
    body: v?.body ?? null,
    copies: v?.copies ?? 1,
    version: v?.version ?? 0,
    keywords: printKeywords(kind),
  };
};

function save(kind: string, b: Obj): Reply {
  const old = view(kind);
  if (b.version !== old.version) return err(409, "version_conflict");
  const copies = Number(b.copies);
  if (!Number.isInteger(copies) || copies < 1 || copies > 5)
    return err(422, "setting_out_of_range", { field: "copies" });
  const body = typeof b.body === "string" ? b.body : null;
  if (body !== null) {
    const scan = scanTemplate(body, old.keywords);
    const why = scan.words[0] ?? scan.problem;
    if (why !== null) return err(422, "invalid_input", { field: "body", detail: why });
  }
  if (body !== old.body || copies !== old.copies) {
    VERSIONS.push({
      id: id(VERSIONS.length + 1),
      kind,
      version: old.version + 1,
      body,
      copies,
      createdBy: OWNER,
      createdAt: new Date().toISOString(),
    });
  }
  return { status: 200, body: view(kind) };
}

export function mauInGia(method: string, url: URL, body: Obj): Reply | undefined {
  const path = url.pathname.replace("/api/v1/settings/print-templates", "");
  if (method === "GET" && path === "") return { status: 200, body: { items: KINDS.map((k) => view(k.key)) } };
  if (method === "GET" && path === "/history") {
    const q = (name: string) => url.searchParams.get(name);
    const items = VERSIONS.filter(
      (v) =>
        (q("kind") ?? v.kind) === v.kind &&
        (q("createdBy") ?? v.createdBy.id) === v.createdBy.id &&
        Date.parse(v.createdAt) >= Date.parse(q("from") ?? "2000-01-01") &&
        Date.parse(v.createdAt) < Date.parse(q("to") ?? "2100-01-01"),
    )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((v) => ({ id: v.id, kind: v.kind, version: v.version, createdBy: v.createdBy, createdAt: v.createdAt }));
    return { status: 200, body: { items } };
  }
  if (method === "GET" && path.startsWith("/history/")) {
    const v = VERSIONS.find((x) => x.id === path.slice("/history/".length));
    if (v === undefined) return err(404, "not_found");
    const before = VERSIONS.find((x) => x.kind === v.kind && x.version === v.version - 1);
    return { status: 200, body: { body: v.body, previous: before?.body ?? null } };
  }
  const kind = KINDS.find((k) => `/${k.key}` === path)?.key;
  return method === "PUT" && kind !== undefined ? save(kind, body) : undefined;
}
