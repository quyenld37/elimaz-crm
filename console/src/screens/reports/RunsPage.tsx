// Màn Tệp xuất và chạy nền /bao-cao/tep-xuat (Task 241, M6-18; mockup docs/m6/mockup/tep-xuat.html trạng thái A–C; BC04).
// Ba nhóm theo quyền người xem (bán hàng, tồn kho, danh sách khách), mỗi nhóm một bảng các lần chạy mới nhất trước.
// Trạng thái bằng chữ; "Tải về" chỉ ở lần chạy Excel đã xong: gọi …/file lấy đường dẫn ký sẵn rồi mở; "Xem" cho lần
// chạy dạng bảng. Tự tải lại khi có báo hiệu report.run_finished và mỗi 20 giây (lưới an toàn của 04 mục 6). Hạn tải lấy
// từ expiresAt của máy chủ.
import { useEffect, useState } from "react";
import type { ReportRun } from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { useQuery } from "@tanstack/react-query";
import { listCustomerTags } from "../../api";
import { tagsKey } from "../khach/customerData";
import { Button, DataTable, LoadingState, Notice, StatusChip, type DataColumn, type Tone, Tip } from "../../ui";
import { ReportsPage } from "./ReportsLayout";
import { markSeen } from "./ExportsNavCount";
import { count } from "./format";
import { openFile } from "./openFile";
import { useReportAccess } from "./reportAccess";
import { FAMILIES, reportName, scopeText, statusText, useRunList, viewPath, type FamilyDef } from "./runsData";
import { VN_TIME_ZONE } from "../../app/time";

const SUB =
  "Các lần xuất Excel và báo cáo nặng chạy nền. Tệp báo cáo tải được trong 7 ngày, tệp danh sách khách 24 giờ; chỉ người tạo và người có quyền quản lý tệp xuất tải được, mỗi lần tải được ghi nhật ký.";

const STAMP = new Intl.DateTimeFormat("en-GB", {
  timeZone: VN_TIME_ZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "04/12/2026 14:10" theo giờ Việt Nam. */
export function stampText(iso: string): string {
  const p = Object.fromEntries(STAMP.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.day ?? ""}/${p.month ?? ""}/${p.year ?? ""} ${p.hour ?? ""}:${p.minute ?? ""}`;
}

function DownloadButton({ run, def }: { run: ReportRun; def: FamilyDef }) {
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = () => {
    setErr(null);
    setBusy(true);
    void def.file(run.id).then(
      (link) => {
        setBusy(false);
        setErr(openFile(link.url));
      },
      (e: unknown) => {
        setBusy(false);
        setErr(errorMessage(e));
      },
    );
  };
  return (
    <>
      <Button size="sm" loading={busy} loadingLabel="Đang lấy đường dẫn…" onClick={go}>
        Tải về
      </Button>
      {err !== null && <p className="field-err">{err}</p>}
    </>
  );
}

/** Tông chip trạng thái lần chạy (DESIGN.md): chờ là mới, chạy là bình thường, xong là tốt, lỗi là gấp. */
const RUN_TONE: Readonly<Record<ReportRun["status"], Tone>> = {
  queued: "new",
  running: "current",
  ready: "success",
  expired: "off",
  failed: "danger",
};

function columnsOf(def: FamilyDef, tags: ReadonlyMap<string, string>): readonly DataColumn<ReportRun>[] {
  return [
    { key: "report", header: "Báo cáo", phone: "title", cell: (run) => reportName(run) },
    { key: "scope", header: def.scopeHeader, phone: "meta", cell: (run) => scopeText(run, tags) },
    {
      key: "by",
      header: "Người tạo",
      truncate: true,
      phone: "hide",
      cell: (run) => (
        <Tip text={run.requestedByName}>
          <span>{run.requestedByName}</span>
        </Tip>
      ),
    },
    {
      key: "status",
      header: "Trạng thái",
      phone: "badge",
      cell: (run) => (
        <span className="rp-run-st">
          <StatusChip tone={RUN_TONE[run.status]}>{statusText(run)}</StatusChip>
          {run.status === "ready" && run.truncated && run.rowCount !== undefined && (
            <span className="xs muted">{`Đã cắt ở ${count(run.rowCount)} dòng`}</span>
          )}
        </span>
      ),
    },
    {
      key: "rows",
      header: "Số dòng",
      kind: "number",
      cell: (run) => (run.rowCount === undefined ? "—" : count(run.rowCount)),
    },
    {
      key: "expires",
      header: "Hạn tải",
      cell: (run) =>
        run.status === "queued" || run.status === "running" || run.status === "failed" ? "—" : stampText(run.expiresAt),
    },
    {
      key: "act",
      header: "Thao tác",
      phone: "value",
      cell: (run) => (
        <>
          {run.status === "ready" && run.format === "xlsx" && <DownloadButton run={run} def={def} />}
          {run.status === "ready" && run.format === "json" && (
            <Button size="sm" to={viewPath(run)}>
              Xem
            </Button>
          )}
        </>
      ),
    },
  ];
}

function Group({ def, tags }: { def: FamilyDef; tags: ReadonlyMap<string, string> }) {
  const list = useRunList(def, true);
  const runs = list.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <section className="stack-sm" aria-label={def.title}>
      <h2>{def.title}</h2>
      <LoadingState active={list.isPending} label="Đang tải danh sách…" kind="lines" rows={3} />
      {list.isError && (
        <Notice
          tone="err"
          title="Không tải được danh sách tệp xuất."
          action={{
            label: "Thử lại",
            onClick: () => {
              void list.refetch();
            },
          }}
        >
          {errorMessage(list.error)}
        </Notice>
      )}
      {list.isSuccess && runs.length === 0 && (
        <Notice tone="info" title="Chưa có tệp xuất nào">
          Bấm "Xuất Excel" trên một màn báo cáo; tệp sẽ hiện ở đây.
        </Notice>
      )}
      {runs.length > 0 && (
        <DataTable<ReportRun> caption={def.title} columns={columnsOf(def, tags)} rows={runs} rowKey={(r) => r.id} />
      )}
      {list.hasNextPage && (
        <div className="row">
          <Button
            loading={list.isFetchingNextPage}
            loadingLabel="Đang tải thêm…"
            onClick={() => {
              void list.fetchNextPage();
            }}
          >
            Tải thêm
          </Button>
        </div>
      )}
    </section>
  );
}

export function RunsPage() {
  const access = useReportAccess();
  const tags = useQuery({
    queryKey: tagsKey(),
    queryFn: () => unwrap(listCustomerTags()),
    enabled: access.can("customer.export"),
  });
  const tagNames = new Map((tags.data?.items ?? []).map((t) => [t.id, t.name]));
  const groups = FAMILIES.filter((d) => access.can(d.permission));
  useEffect(() => {
    markSeen(new Date());
  }, []);
  return (
    <ReportsPage title="Tệp xuất" sub={SUB} underReports>
      {groups.map((d) => (
        <Group key={d.family} def={d} tags={tagNames} />
      ))}
      <p className="xs muted">
        Nhóm chỉ hiện khi bạn có quyền tương ứng (bán hàng, tồn kho, xuất danh sách khách). Bấm Tải về: máy tạo đường
        dẫn tải có hạn 5 phút rồi mở ngay; bấm lại để có đường dẫn mới. Nội dung ô bắt đầu bằng "=" hiện nguyên chữ.
      </p>
    </ReportsPage>
  );
}
