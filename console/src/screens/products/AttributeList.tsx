// Màn Thuộc tính (plan việc 9): bảng, lọc ID, Tên, Mã, thêm, sửa, xóa; bấm tên mở popup giá trị.
import { useState, useSyncExternalStore } from "react";
import { ListPlus, Lock, Plus, Tags } from "lucide-react";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "cn";
import {
  ColumnMenu,
  EmptyBlock,
  ErrorBlock,
  INPUT,
  LoadingLines,
  LockedItems,
  PageHeader,
  Popup,
  PopupFooter,
  formatCount,
  useColumns,
  usePerms,
} from "../../shared/khung";
import { subscribeMedia } from "../../shared/media";
import { ATTRIBUTE_COLUMNS, ATTRIBUTE_COLUMNS_KEY, TIGHT_HIDDEN } from "./attributeColumns";
import { AttributeForm } from "./AttributeForm";
import { useAttributes } from "./attributeQuery";
import { filterAttributes, usedText, type AttributeFilter } from "./attributeRules";
import { AttributeCards, AttributeTable, type AttributeActions } from "./AttributeTable";
import { AttributeValues } from "./AttributeValues";
import { ConfirmDelete } from "./ConfirmDelete";
import { deleteAttributeRow, type AttributeRow } from "./pendingApi";

const TIGHT = "(width < 1100px)";
const onTight = subscribeMedia(TIGHT);
const isTight = () => window.matchMedia(TIGHT).matches;

const NO_FILTER: AttributeFilter = { id: "", name: "", code: "" };

export function AttributeList() {
  const { can, loaded } = usePerms();
  const canManage = can("catalog.manage");
  const phone = useIsMobile();
  const tight = useSyncExternalStore(onTight, isTight);
  const columns = useColumns(ATTRIBUTE_COLUMNS_KEY, ATTRIBUTE_COLUMNS, tight ? TIGHT_HIDDEN : []);
  const attributes = useAttributes();
  const [filter, setFilter] = useState(NO_FILTER);
  // Popup đang mở giữ mã, đọc dòng mới nhất từ danh sách.
  const [opened, setOpened] = useState("");
  const [deleting, setDeleting] = useState("");
  /** Form đang mở: bản sửa lấy lúc bấm, thêm mới là {}. */
  const [editing, setEditing] = useState<{ row?: AttributeRow } | null>(null);
  const [added, setAdded] = useState<AttributeRow | null>(null);

  const all = attributes.data ?? [];
  const rows = filterAttributes(all, filter);
  const open = all.find((a) => a.id === opened);
  const doomed = all.find((a) => a.id === deleting);
  const add = () => {
    setEditing({});
  };
  const actions: AttributeActions = {
    canManage,
    onOpen: (a) => {
      setOpened(a.id);
    },
    onEdit: (a) => {
      setEditing({ row: a });
    },
    onDelete: (a) => {
      setDeleting(a.id);
    },
  };

  const search = (key: keyof AttributeFilter, label: string, width: string) => (
    <Input
      aria-label={label}
      placeholder={label}
      className={cn(INPUT, "min-w-0 flex-1", width)}
      value={filter[key]}
      onChange={(e) => {
        setFilter((f) => ({ ...f, [key]: e.target.value }));
      }}
    />
  );

  return (
    <div className="flex flex-col gap-3 p-4 md:h-svh md:gap-4 md:px-6 md:pt-5 md:pb-4">
      <PageHeader
        title="Thuộc tính"
        actions={
          loaded &&
          canManage && (
            <Button size="lg" onClick={add}>
              <Plus /> Thêm mới
            </Button>
          )
        }
      />
      <Card className="min-h-0 flex-1 gap-0 py-0">
        <Tabs value="attribute">
          <div className="no-scrollbar shrink-0 overflow-x-auto border-b">
            <TabsList
              variant="line"
              aria-label="Loại thuộc tính"
              className="h-11 min-w-max justify-start px-2 group-data-horizontal/tabs:h-11"
            >
              <TabsTrigger
                value="attribute"
                className="flex-none px-3 after:bg-primary group-data-horizontal/tabs:after:bottom-[-2px] data-active:text-primary-strong"
              >
                Thuộc tính
              </TabsTrigger>
              <TabsTrigger value="group" disabled className="flex-none gap-1.5 px-3">
                Nhóm thuộc tính <Lock aria-label="Đang khóa, sẽ làm sau" className="size-3.5" />
              </TabsTrigger>
            </TabsList>
          </div>
        </Tabs>
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b p-3">
          {search("id", "ID", "basis-20 md:max-w-32")}
          {search("name", "Tên thuộc tính", "basis-40 md:max-w-64")}
          {search("code", "Mã thuộc tính", "basis-32 md:max-w-48")}
          <LockedItems items={["Nhóm thuộc tính", "Danh mục"]} />
          {!phone && (
            <div className="ml-auto">
              <ColumnMenu c={columns} />
            </div>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {attributes.data === undefined && attributes.isError ? (
            <ErrorBlock error={attributes.error} what="thuộc tính" onRetry={() => void attributes.refetch()} />
          ) : attributes.data === undefined || !loaded ? (
            <div className="p-4">
              <LoadingLines n={8} />
            </div>
          ) : all.length === 0 ? (
            <EmptyBlock
              icon={Tags}
              title="Chưa có thuộc tính nào"
              text="Thuộc tính như màu, size, chất liệu dùng để tạo sản phẩm."
              action={
                canManage && (
                  <Button variant="outline" onClick={add}>
                    <Plus /> Thêm mới
                  </Button>
                )
              }
            />
          ) : rows.length === 0 ? (
            <EmptyBlock
              title="Không có thuộc tính khớp"
              action={
                <Button
                  variant="outline"
                  onClick={() => {
                    setFilter(NO_FILTER);
                  }}
                >
                  Xóa lọc
                </Button>
              }
            />
          ) : phone ? (
            <AttributeCards rows={rows} {...actions} />
          ) : (
            <AttributeTable rows={rows} columns={columns} measure={columns.measure} {...actions} />
          )}
        </div>
      </Card>
      {open !== undefined && (
        <AttributeValues
          attribute={open}
          canManage={canManage}
          onClose={() => {
            setOpened("");
          }}
        />
      )}
      {doomed !== undefined && (
        <ConfirmDelete
          title="Xóa thuộc tính?"
          text={`${doomed.name} · ${formatCount(doomed.values.length)} giá trị`}
          confirm="Xóa thuộc tính"
          warning="Xóa cả các giá trị của thuộc tính, không lấy lại được."
          blocked={doomed.productCount > 0 ? usedText(doomed.productCount) : undefined}
          target={{ id: doomed.id, version: doomed.version }}
          send={deleteAttributeRow}
          done={`Đã xóa thuộc tính ${doomed.name}`}
          onClose={() => {
            setDeleting("");
          }}
        />
      )}
      {editing !== null && (
        <AttributeForm
          attribute={editing.row}
          onClose={() => {
            setEditing(null);
          }}
          onSaved={(a) => {
            if (editing.row === undefined) setAdded(a);
            setEditing(null);
          }}
        />
      )}
      {added !== null && (
        <Popup
          icon={ListPlus}
          title="Đã thêm thuộc tính"
          text={added.name}
          onClose={() => {
            setAdded(null);
          }}
        >
          <div className="flex flex-col gap-2 p-5">
            <Button
              className="h-11"
              onClick={() => {
                setAdded(null);
                add();
              }}
            >
              <Plus /> Tiếp tục thêm
            </Button>
            <Button
              variant="outline"
              className="h-11"
              onClick={() => {
                setAdded(null);
              }}
            >
              Danh sách thuộc tính
            </Button>
          </div>
          <PopupFooter
            cancel="Đóng"
            onCancel={() => {
              setAdded(null);
            }}
          />
        </Popup>
      )}
    </div>
  );
}
