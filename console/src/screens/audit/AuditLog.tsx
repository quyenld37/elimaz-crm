// Màn Nhật ký thao tác /nhat-ky-thao-tac (kế hoạch M5 Task 462, M5-50; mockup docs/mockups/m5/audit.html trạng thái
// A, B; HV24, HV25). Máy chủ (listAuditLogs, Task 457) trả mới nhất trước, 50 dòng mỗi trang, chỉ tên trường đổi (không
// giá trị, không IP). Lọc một hành động, một người làm, khoảng ngày VN. Ô "Người làm" lấy mọi nhân viên và khóa dịch
// vụ của shop từ listAuditActors (Task 488); chưa tải được thì chỉ còn "Mọi người". Còn nextCursor thì ghi "còn nữa",
// không coi là hết.
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { listAuditActors, listAuditLogs, type AuditLog, type AuditLogPage } from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { shortTime } from "../../app/time";
import { Button, DataTable, Drawer, toast, type DataColumn } from "../../ui";
import { MoreBar } from "../ma-giam-gia/MoreBar";
import { copyText } from "../errors/errorsRules";
import {
  ACTION_OPTIONS,
  ENTITY_OPTIONS,
  actionText,
  actorOptionText,
  actorText,
  dayRange,
  entityOptionText,
  entityText,
  fieldsText,
} from "./auditRules";
import "./audit.css";

export const TEXT_NO_PERMISSION = "Bạn không có quyền xem nhật ký thao tác.";

const isForbidden = (e: unknown) => e instanceof ApiError && e.status === 403;

const columnsFor = (onOpen: (r: AuditLog) => void): readonly DataColumn<AuditLog>[] => [
  {
    key: "time",
    header: "Thời gian",
    // H18: nút căng ra cả dòng; bấm chỗ nào trên dòng cũng mở khung chi tiết.
    cell: (r) => (
      <button
        type="button"
        className="row-link num small"
        aria-label={`Xem chi tiết: ${actionText(r.action)}`}
        onClick={() => {
          onOpen(r);
        }}
      >
        {shortTime(r.createdAt).replace(" ", " · ")}
      </button>
    ),
  },
  {
    key: "who",
    header: "Người làm",
    cell: (r) => {
      const who = actorText(r);
      return (
        <div className="au-who">
          <span className="wrap-any">{who.name}</span>
          <span className={r.actorType === "staff" ? "chip" : "chip chip-line"}>{who.kind}</span>
        </div>
      );
    },
  },
  { key: "action", header: "Thao tác", cell: (r) => <b className="wrap-any">{actionText(r.action)}</b> },
  {
    key: "entity",
    header: "Mục",
    cell: (r) => {
      const ent = entityText(r);
      return (
        <div className="au-who">
          <span className="wrap-any">{ent.label}</span>
          {ent.id !== undefined && <span className="small muted num wrap-any">{ent.id}</span>}
        </div>
      );
    },
  },
  {
    key: "fields",
    header: "Trường đổi",
    cell: (r) => (
      <span className={r.changedFields.length === 0 ? "small muted" : "small wrap-any"}>
        {fieldsText(r.changedFields)}
      </span>
    ),
  },
];

export function AuditLogScreen() {
  const [action, setAction] = useState("");
  const [actorId, setActorId] = useState("");
  const [fromDay, setFromDay] = useState("");
  const [toDay, setToDay] = useState("");
  const [entityType, setEntityType] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const actors = useQuery({
    queryKey: queryKey("identity.audit_logs", "actors"),
    queryFn: () => unwrap(listAuditActors()),
  });
  const range = dayRange(fromDay, toDay);
  const rangeError = "error" in range ? range.error : null;
  const query = {
    ...(action === "" ? {} : { action }),
    ...(actorId === "" ? {} : { actorId }),
    ...(entityType === "" ? {} : { entityType }),
    ...("error" in range ? {} : range),
  };
  const list = useInfiniteQuery({
    queryKey: queryKey("identity.audit_logs", "list", query),
    enabled: rangeError === null,
    // "" là trang đầu (chưa có con trỏ).
    initialPageParam: "",
    getNextPageParam: (last: AuditLogPage) => last.nextCursor,
    queryFn: ({ pageParam }) =>
      unwrap(listAuditLogs({ query: { ...query, ...(pageParam === "" ? {} : { cursor: pageParam }) } })),
  });
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];
  const filtered = action !== "" || actorId !== "" || entityType !== "" || fromDay !== "" || toDay !== "";
  const clearFilters = () => {
    setAction("");
    setActorId("");
    setEntityType("");
    setFromDay("");
    setToDay("");
  };
  const at = openId === null ? -1 : rows.findIndex((r) => r.id === openId);
  const opened = at < 0 ? undefined : rows[at];

  const date = (label: string, value: string, set: (v: string) => void) => (
    <label className="field">
      <span className="sr">{label}</span>
      <input
        type="date"
        className="input num"
        aria-label={label}
        value={value}
        onChange={(e) => {
          set(e.target.value);
        }}
      />
    </label>
  );

  let body;
  if (rangeError !== null) {
    body = (
      <div className="box box-err" role="alert">
        {rangeError}
      </div>
    );
  } else if (list.isError) {
    body = isForbidden(list.error) ? (
      <div className="box box-err stack-sm">
        <b>{TEXT_NO_PERMISSION}</b>
        <p>Chỉ người có quyền &quot;Xem nhật ký&quot; (vai trò Chủ, Quản lý) mở được màn này.</p>
      </div>
    ) : (
      <div className="box box-err stack-sm">
        <b>Chưa tải được nhật ký thao tác.</b>
        <p>{errorMessage(list.error)}</p>
        <div>
          <Button
            onClick={() => {
              void list.refetch();
            }}
          >
            Thử lại
          </Button>
        </div>
      </div>
    );
  } else if (list.isPending) {
    body = <p className="muted">Đang tải nhật ký thao tác…</p>;
  } else if (rows.length === 0) {
    body = (
      <div className="empty">
        <h2>{filtered ? "Không có thao tác phù hợp" : "Chưa có thao tác nào"}</h2>
        <p className="muted">
          {filtered
            ? "Đổi hành động, người làm, loại mục hoặc khoảng ngày."
            : "Thao tác ghi dữ liệu trong CRM sẽ hiện ở đây."}
        </p>
      </div>
    );
  } else {
    body = (
      <>
        <DataTable
          caption="Nhật ký thao tác"
          columns={columnsFor((r) => {
            setOpenId(r.id);
          })}
          rows={rows}
          rowKey={(r) => r.id}
          rowClass={(r) => (r.id === openId ? "is-open" : undefined)}
        />
        <MoreBar
          text={`${String(rows.length)} dòng${list.hasNextPage ? " · còn nữa" : ""}`}
          label="Xem thêm"
          pages={list}
        />
      </>
    );
  }

  return (
    <div>
      <div className="page-h">
        <div className="grow">
          <p className="crumb">Quản trị / Nhật ký thao tác</p>
          <h1>Nhật ký thao tác</h1>
          <p className="sub">
            Mọi thao tác ghi dữ liệu trong CRM: ai (nhân viên, khóa dịch vụ của website hay hệ thống), làm gì, trên mục
            nào, đổi những trường nào. Nhật ký chỉ ghi tên trường, không ghi nội dung (SĐT, địa chỉ, tin nhắn, lý do…).
          </p>
        </div>
      </div>

      <div className="toolbar">
        <div className="select-wrap">
          <select
            aria-label="Hành động"
            value={action}
            onChange={(e) => {
              setAction(e.target.value);
            }}
          >
            <option value="">Mọi thao tác</option>
            {ACTION_OPTIONS.map((a) => (
              <option key={a} value={a}>
                {actionText(a)}
              </option>
            ))}
          </select>
        </div>
        <div className="select-wrap">
          <select
            aria-label="Người làm"
            value={actorId}
            onChange={(e) => {
              setActorId(e.target.value);
            }}
          >
            <option value="">Mọi người</option>
            {(actors.data?.items ?? []).map((a) => (
              <option key={a.id} value={a.id}>
                {actorOptionText(a)}
              </option>
            ))}
          </select>
        </div>
        <div className="select-wrap">
          <select
            aria-label="Loại mục"
            value={entityType}
            onChange={(e) => {
              setEntityType(e.target.value);
            }}
          >
            <option value="">Mọi loại mục</option>
            {ENTITY_OPTIONS.map((c) => (
              <option key={c} value={c}>
                {entityOptionText(c)}
              </option>
            ))}
          </select>
        </div>
        <div className="row">
          {date("Từ ngày", fromDay, setFromDay)}
          <span className="muted">→</span>
          {date("Đến ngày", toDay, setToDay)}
        </div>
        {filtered && (
          <Button variant="text" onClick={clearFilters}>
            Xóa lọc
          </Button>
        )}
      </div>

      {body}
      <Drawer
        open={opened !== undefined}
        onClose={() => {
          setOpenId(null);
        }}
        title="Chi tiết thao tác"
        footer={
          <>
            <Button
              disabled={at <= 0}
              onClick={() => {
                setOpenId(rows[at - 1]?.id ?? null);
              }}
            >
              Dòng trước
            </Button>
            <Button
              disabled={at < 0 || at >= rows.length - 1}
              onClick={() => {
                setOpenId(rows[at + 1]?.id ?? null);
              }}
            >
              Dòng sau
            </Button>
          </>
        }
      >
        {opened !== undefined && <AuditDetail r={opened} />}
      </Drawer>
      <p className="small muted">
        Nhật ký trên admin cũ không chuyển sang CRM; bản xuất CSV của admin giữ ngoài CRM. Màn này bắt đầu từ ngày CRM
        nhận việc.
      </p>
    </div>
  );
}

function AuditDetail({ r }: { r: AuditLog }) {
  const who = actorText(r);
  const ent = entityText(r);
  const entityCode = r.entityId ?? r.entityName;
  return (
    <dl className="au-detail">
      <dt>Thời gian</dt>
      <dd className="num">{shortTime(r.createdAt)}</dd>
      <dt>Người làm</dt>
      <dd className="wrap-any">{`${who.name} · ${who.kind}`}</dd>
      <dt>Thao tác</dt>
      <dd>
        <b className="wrap-any">{actionText(r.action)}</b>
        <br />
        <code className="small wrap-any">{r.action}</code>
      </dd>
      <dt>Mục</dt>
      <dd>
        <span className="wrap-any">{ent.id === undefined ? ent.label : `${ent.label} · ${ent.id}`}</span>
        {entityCode !== undefined && entityCode !== "" && (
          <>
            <br />
            <code className="small wrap-any">{entityCode}</code>{" "}
            <Button
              size="sm"
              variant="text"
              onClick={() => {
                void copyText(entityCode).then((ok) => {
                  toast(ok ? "Đã chép mã mục." : "Chưa chép được: trình duyệt không cho phép.");
                });
              }}
            >
              Chép mã mục
            </Button>
          </>
        )}
      </dd>
      <dt>Trường đổi</dt>
      <dd>
        {r.changedFields.length === 0 ? (
          <span className="muted">—</span>
        ) : (
          <ul className="au-fields">
            {r.changedFields.map((f) => (
              <li key={f}>
                {fieldsText([f])} <code className="small">{f}</code>
              </li>
            ))}
          </ul>
        )}
      </dd>
      <dt>Mã dòng</dt>
      <dd>
        <code className="small wrap-any">{r.id}</code>
      </dd>
    </dl>
  );
}
