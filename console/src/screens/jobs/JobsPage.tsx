// Màn Hệ thống — Việc nền (Task 615, việc sau của Task 524; không mockup riêng, QĐ-615-1). Việc nền cần người xử lý của
// tenant (listJobs: hỏng, không chắc đã gửi, đã bỏ; máy chủ không trả payload): loại, lúc, số lượt, lỗi cuối. "Chạy lại"
// (retryJob) hỏi xác nhận, gửi qua useWriteAction (khóa chống trùng, gửi lại cùng khóa), máy chủ ghi audit; trong lúc
// một lần chạy lại đang gửi, mọi nút Chạy lại khóa. Xong thì việc về hàng chờ (rời danh sách) và danh sách tải lại.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { abandonJob, getPlatformHealth, listJobs, retryJob, type Job } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { hasPermission } from "../../app/nav";
import { queryKey } from "../../app/queryClient";
import {
  ActionMenu,
  Button,
  DataTable,
  FormDialog,
  Notice,
  PageHeader,
  PageState,
  Segmented,
  Stack,
  StatusChip,
  toast,
  type DataColumn,
} from "../../ui";
import { useGrants } from "../shipping/useShipment";
import { JOB_STATUSES, isJobStatus, jobKind, jobStatus, jobWhen, whenText, type JobStatus } from "./jobsRules";
import "./jobs.css";

/** Số việc mỗi lần tải: trần của listJobs (openapi.yaml, maximum 200; API không có con trỏ). */
export const PAGE_LIMIT = 200;

const JOBS_KEY = "platform.jobs";

const FILTERS: Readonly<Record<JobStatus, { label: string; empty: string }>> = {
  dead: { label: "Hỏng", empty: "Không có việc nền hỏng" },
  in_doubt: { label: "Không chắc đã gửi", empty: "Không có việc nào không chắc đã gửi" },
  expired: { label: "Đã bỏ", empty: "Không có việc nào đã bỏ" },
};

function confirmBody(j: Job) {
  const { group, code } = jobKind(j.kind);
  const doubt =
    j.status === "in_doubt"
      ? " Việc này có thể đã tới bên nhận (hãng, Facebook…): kiểm ở bên nhận trước, chạy lại có thể gửi lần nữa."
      : "";
  return `${group} "${code}" sẽ chạy lại từ đầu ngay (số lượt về 0).${doubt} Chỉ chạy lại khi nguyên nhân lỗi đã được sửa.`;
}

function abandonBody(j: Job) {
  const { group, code } = jobKind(j.kind);
  return `${group} "${code}" sẽ không chạy nữa và chuyển sang "Đã bỏ". Việc bỏ được ghi vào nhật ký thao tác.`;
}

export function JobsPage() {
  const { grants } = useGrants();
  const qc = useQueryClient();
  // H6: ?trang-thai= mở sẵn đúng thẻ (Sức khỏe bấm ô Hỏng / Không chắc đã gửi).
  const [sp, setSp] = useSearchParams();
  const param = sp.get("trang-thai") ?? "";
  const status: JobStatus = isJobStatus(param) ? param : "dead";
  const setStatus = (s: JobStatus) => {
    setSp({ "trang-thai": s }, { replace: true });
  };
  const key = queryKey(JOBS_KEY, status);
  const q = useQuery({
    queryKey: key,
    // Không giữ dữ liệu của bộ lọc trước: đang tải bộ lọc mới thì hiện khung xương, không vẽ bảng cũ hay câu "không có".
    queryFn: () => unwrap(listJobs({ query: { status, limit: PAGE_LIMIT } })),
  });
  const retry = useWriteAction((idem, id: string) =>
    unwrap(retryJob({ path: { id }, headers: { "Idempotency-Key": idem } })),
  );

  const abandon = useWriteAction((idem, id: string) =>
    unwrap(abandonJob({ path: { id }, headers: { "Idempotency-Key": idem } })),
  );
  // H9, H22: hộp xác nhận giữ lỗi của lần gửi ngay trong hộp (không đẩy lên đầu bảng).
  const [target, setTarget] = useState<{ job: Job; mode: "retry" | "abandon" } | null>(null);
  // H10: số việc trên thẻ lấy từ Sức khỏe (cùng khóa nên không gọi thừa); không có quyền xem thì không hiện số.
  const health = useQuery({
    queryKey: queryKey("platform.health"),
    queryFn: () => unwrap(getPlatformHealth()),
    enabled: hasPermission(grants, "platform.health.read"),
    retry: false,
    staleTime: 30_000,
  });
  const counts: Partial<Record<JobStatus, number>> =
    health.data === undefined ? {} : { dead: health.data.queue.dead, in_doubt: health.data.queue.inDoubt };

  const act = target?.mode === "abandon" ? abandon : retry;
  const open = (job: Job, mode: "retry" | "abandon") => {
    retry.reset();
    abandon.reset();
    setTarget({ job, mode });
  };
  const submit = async () => {
    if (target === null) return;
    const res = await act.run(target.job.id);
    if (res.ok) {
      toast(target.mode === "abandon" ? "Đã bỏ việc này." : "Đã đưa việc vào hàng chờ chạy lại.");
      setTarget(null);
    }
    // Bị từ chối (người khác vừa đổi): hộp giữ lỗi; danh sách vẫn tải lại để thấy trạng thái mới.
    await qc.invalidateQueries({ queryKey: queryKey(JOBS_KEY) });
    await qc.invalidateQueries({ queryKey: queryKey("platform.health") });
  };

  const columns: DataColumn<Job>[] = [
    {
      key: "kind",
      header: "Loại việc",
      phone: "title",
      cell: (j) => {
        const k = jobKind(j.kind);
        return (
          <>
            <b>{k.group}</b>
            <div className="small muted">{k.code}</div>
          </>
        );
      },
    },
    {
      key: "status",
      header: "Trạng thái",
      // Điện thoại: cả danh sách cùng trạng thái của thẻ lọc đang chọn, không lặp chip trên từng thẻ.
      phone: "hide",
      cell: (j) => <StatusChip tone={jobStatus(j.status).tone}>{jobStatus(j.status).text}</StatusChip>,
    },
    {
      key: "when",
      header: "Lúc",
      phone: "meta",
      cell: (j) => <span className="num nowrap">{whenText(jobWhen(j))}</span>,
    },
    { key: "attempts", header: "Số lượt", kind: "number", cell: (j) => <span className="num">{j.attempts}</span> },
    {
      key: "error",
      header: "Lỗi cuối",
      cell: (j) => <span className="jobs-err small">{j.lastError ?? "—"}</span>,
    },
    {
      key: "action",
      header: <span className="sr-only">Việc cần làm</span>,
      align: "right",
      phone: "badge",
      cell: (j) => (
        <span className="jobs-act">
          <Button
            aria-label={`Chạy lại ${j.kind}`}
            disabled={retry.pending || abandon.pending}
            onClick={() => {
              open(j, "retry");
            }}
          >
            Chạy lại
          </Button>
          {(j.status === "dead" || j.status === "in_doubt") && (
            <ActionMenu
              label={`Thêm thao tác cho ${j.kind}`}
              items={[
                {
                  label: "Bỏ việc này…",
                  danger: true,
                  onSelect: () => {
                    open(j, "abandon");
                  },
                },
              ]}
            />
          )}
        </span>
      ),
    },
  ];

  return (
    <Stack gap="lg">
      <PageHeader
        title="Việc nền"
        crumbs={[{ label: "Cài đặt", to: "/settings" }, { label: "Việc nền" }]}
        meta='Việc nền đã thử hết lần mà vẫn lỗi, hoặc không chắc đã tới bên nhận. Sửa nguyên nhân rồi bấm "Chạy lại".'
      />
      <Stack gap="md">
        <div>
          <Segmented
            label="Lọc theo trạng thái"
            value={status}
            onChange={(v) => {
              if (isJobStatus(v)) setStatus(v);
            }}
            options={JOB_STATUSES.map((s) => {
              const n = counts[s];
              return { value: s, label: n === undefined ? FILTERS[s].label : `${FILTERS[s].label} (${String(n)})` };
            })}
          />
        </div>
        {status === "in_doubt" && (
          <Notice tone="warn" title="Những việc này có thể đã tới bên nhận.">
            Kiểm ở bên nhận (hãng, Facebook…) trước khi chạy lại; chạy lại có thể gửi lần nữa.
          </Notice>
        )}
        <PageState
          query={q}
          label="Đang tải việc nền"
          what="xem việc nền"
          skeleton={{ kind: "table", rows: 3, cols: 6 }}
          isEmpty={(rows) => rows.length === 0}
          empty={{ title: FILTERS[status].empty }}
        >
          {(rows) => (
            <Stack gap="ms">
              <DataTable
                caption="Việc nền cần xử lý"
                columns={columns}
                rows={rows}
                rowKey={(j) => j.id}
                refreshing={q.isFetching}
              />
              {rows.length >= PAGE_LIMIT && (
                <p className="small muted">{`Đang hiện ${String(PAGE_LIMIT)} việc mới nhất; xử lý bớt rồi tải lại để thấy việc cũ hơn.`}</p>
              )}
            </Stack>
          )}
        </PageState>
      </Stack>
      <FormDialog
        open={target !== null}
        onClose={() => {
          setTarget(null);
        }}
        title={target?.mode === "abandon" ? "Bỏ việc này?" : "Chạy lại việc này?"}
        submitLabel={target?.mode === "abandon" ? "Bỏ việc" : "Chạy lại"}
        submitVariant={target?.mode === "abandon" ? "danger" : "primary"}
        cancelLabel="Quay lại"
        busy={act.pending}
        onSubmit={() => {
          void submit();
        }}
      >
        {target !== null && (
          <p className="ui-dlg-text wrap-anywhere">
            {target.mode === "abandon" ? abandonBody(target.job) : confirmBody(target.job)}
          </p>
        )}
        {act.message !== null && (
          <Notice tone="err" title={target?.mode === "abandon" ? "Chưa bỏ được." : "Chưa chạy lại được."}>
            {act.message}
          </Notice>
        )}
      </FormDialog>
    </Stack>
  );
}
