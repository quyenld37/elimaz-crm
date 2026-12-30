// Màn Mẫu in (docs/plan/cai-dat.md, việc 5): tab Thiết kế mẫu in, tab Lịch sử mẫu in.
import type { ReactNode } from "react";
import { Lock } from "lucide-react";
import { useSearchParams } from "react-router";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  EmptyBlock,
  ErrorBlock,
  LoadingLines,
  PageHeader,
  patchParams,
  useLeaveBlock,
  useLeaveGuard,
  usePerms,
} from "../../shared/khung";
import type { PrintKey } from "../../shared/in/printTemplates";
import { BILL_KEYWORDS, usePrintTemplates } from "../../shared/in/shopTemplates";
import { ALL_KINDS, FIRST_KEY, savedKey } from "./paperTypes";
import { TemplateEditor } from "./TemplateEditor";
import { TemplateHistory } from "./TemplateHistory";

const HISTORY = "lich-su";
const TAB =
  "flex-none gap-1.5 px-3 after:bg-primary group-data-horizontal/tabs:after:bottom-[-2px] data-active:text-primary-strong";

export function PrintTemplates() {
  const { can, loaded } = usePerms();
  const [params, setParams] = useSearchParams();
  const templates = usePrintTemplates();
  const leave = useLeaveGuard("Mẫu in");
  useLeaveBlock(leave);
  const canEdit = can("print.templates.manage");
  const history = params.get("tab") === HISTORY;
  const kind = ALL_KINDS.find((k) => k.key === params.get("loai")) ?? ALL_KINDS.find((k) => k.key === FIRST_KEY);
  // Hóa đơn bán lẻ: hợp đồng API chưa có loại này, nên chỉ xem mẫu gốc và bản xem trước (kenh-ban.md, việc A9).
  const baseOnly = kind !== undefined && savedKey(kind.key) === undefined;
  const template = baseOnly
    ? { body: null, copies: 1, version: 0, keywords: [...BILL_KEYWORDS] }
    : templates.data?.find((t) => t.kind === kind?.key);

  const go = (patch: Readonly<Record<string, string>>) => {
    leave.guard(() => {
      leave.setDirty(false);
      setParams((p) => patchParams(p, patch), { replace: true });
    });
  };
  const header = (actions: ReactNode) => (
    <>
      <PageHeader title="Mẫu in" actions={actions} />
      <Tabs
        value={history ? HISTORY : "thiet-ke"}
        onValueChange={(v) => {
          go({ tab: v === HISTORY ? HISTORY : "", mau: "", nguoi: "", ky: "" });
        }}
      >
        <div className="border-b">
          <TabsList variant="line" aria-label="Mẫu in" className="h-11 justify-start group-data-horizontal/tabs:h-11">
            <TabsTrigger value="thiet-ke" className={TAB}>
              Thiết kế mẫu in
            </TabsTrigger>
            <TabsTrigger value={HISTORY} className={TAB}>
              Lịch sử mẫu in
            </TabsTrigger>
          </TabsList>
        </div>
      </Tabs>
    </>
  );

  let content: ReactNode;
  if (!loaded) content = <LoadingLines n={6} />;
  else if (!can("print.templates.read")) {
    content = <EmptyBlock icon={Lock} title="Bạn chưa được xem mẫu in" text="Cần thì nhờ Chủ shop cấp quyền." />;
  } else if (history) {
    content = (
      <>
        {header(null)}
        <TemplateHistory />
      </>
    );
  } else if (templates.isPending && !baseOnly) {
    content = (
      <>
        {header(null)}
        <LoadingLines n={6} />
      </>
    );
  } else if (kind === undefined || template === undefined) {
    content = (
      <>
        {header(null)}
        <ErrorBlock error={templates.error} what="mẫu in" onRetry={() => void templates.refetch()} />
      </>
    );
  } else {
    content = (
      <TemplateEditor
        key={kind.key}
        kind={kind}
        template={template}
        canEdit={canEdit && !baseOnly}
        {...(baseOnly
          ? { locked: "Hóa đơn bán lẻ đang in theo mẫu gốc này. Sửa mẫu và số bản in mở khi nối máy chủ." }
          : {})}
        header={header}
        onKind={(k: PrintKey) => {
          go({ loai: k });
        }}
        onDirty={leave.setDirty}
      />
    );
  }
  return (
    <div className="flex flex-col gap-4 p-4 max-md:pb-20 md:gap-6 md:px-6 md:pt-5">
      {content}
      {leave.ask}
    </div>
  );
}
