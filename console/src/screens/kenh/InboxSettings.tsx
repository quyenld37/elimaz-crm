// Cài đặt → Hộp chat (plan docs/plan/hop-chat.md, việc 6): hai tab Mẫu trả lời, Nhãn hội thoại. Tab nằm trên đường link.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Plus } from "lucide-react";
import { useLocation, useNavigate } from "react-router";
import { getMe, type ReplyTemplate } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "../../shared/khung";
import { TagTable } from "./TagTable";
import { TemplateDialog } from "./TemplateDialog";
import { TemplateTable } from "./TemplateTable";
import { canManageTemplate, hasAll } from "./kenhRules";

const TAB = "flex-none px-3 max-md:h-11";

export function InboxSettings() {
  const tab = useLocation().pathname === "/settings/tags" ? "tags" : "templates";
  const navigate = useNavigate();
  const grants = useQuery({ queryKey: queryKey("identity.me"), queryFn: () => unwrap(getMe()) }).data?.grants ?? [];
  const manageTags = hasAll(grants, "conversation.settings");
  // Có quyền cả shop hay ít nhất một trang thì thêm được mẫu.
  const addTemplate = grants.some((g) => g.permission === "conversation.settings");
  const [editing, setEditing] = useState<{ template: ReplyTemplate | undefined }>();
  const [addingTag, setAddingTag] = useState(false);
  const canAdd = tab === "tags" ? manageTags : addTemplate;
  const add = () => {
    if (tab === "tags") setAddingTag(true);
    else setEditing({ template: undefined });
  };

  return (
    <div className="flex flex-col gap-4 p-4 md:px-6 md:pt-5">
      <PageHeader
        title="Cài đặt hộp chat"
        sub="Mẫu trả lời và nhãn dùng trong hộp chat"
        actions={
          canAdd && (
            <Button size="lg" className="max-md:h-11" onClick={add}>
              <Plus /> {tab === "tags" ? "Thêm nhãn" : "Thêm mẫu"}
            </Button>
          )
        }
      />
      <Tabs
        value={tab}
        className="gap-4"
        onValueChange={(v) => {
          void navigate(v === "tags" ? "/settings/tags" : "/settings/templates", { replace: true });
        }}
      >
        <div className="border-b">
          <TabsList variant="line" aria-label="Phần cài đặt" className="h-11 group-data-horizontal/tabs:h-11">
            <TabsTrigger value="templates" className={TAB}>
              Mẫu trả lời
            </TabsTrigger>
            <TabsTrigger value="tags" className={TAB}>
              Nhãn hội thoại
            </TabsTrigger>
          </TabsList>
        </div>
        <TabsContent value="templates">
          <TemplateTable
            canEdit={(t) => canManageTemplate(grants, t.pageId)}
            onAdd={addTemplate ? add : undefined}
            onEdit={(template) => {
              setEditing({ template });
            }}
          />
        </TabsContent>
        <TabsContent value="tags">
          {!manageTags && (
            <p className="mb-3 text-small text-foreground-mid">Chỉ người có quyền cả shop thêm, sửa được nhãn.</p>
          )}
          <TagTable
            canManage={manageTags}
            adding={addingTag}
            onAdd={add}
            onDone={() => {
              setAddingTag(false);
            }}
          />
        </TabsContent>
      </Tabs>
      {editing !== undefined && (
        <TemplateDialog
          template={editing.template}
          grants={grants}
          onClose={() => {
            setEditing(undefined);
          }}
        />
      )}
    </div>
  );
}
