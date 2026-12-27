// Hai bản của một mẫu cạnh nhau (điện thoại: trên dưới), vẽ bằng đơn mẫu như bản xem trước.
import { FormDialog, Section } from "../../shared/khung";
import { PrintPreview } from "../../shared/in/PrintFrame";
import type { PrintKind } from "../../shared/in/printTemplates";
import { sampleValues } from "../../shared/in/sample";
import { useShopProfile } from "../../shared/shopProfile";

export function CompareDialog({
  title,
  kind,
  sides,
  onClose,
}: {
  title: string;
  kind: PrintKind;
  /** `body` null: mẫu gốc của CRM. */
  sides: readonly { name: string; body: string | null }[];
  onClose: () => void;
}) {
  const shop = useShopProfile();
  return (
    <FormDialog title={title} text="So hai bản của mẫu in" onClose={onClose}>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid w-full max-w-7xl gap-4 p-4 md:grid-cols-2 md:gap-6 md:p-6">
          {sides.map((s) => (
            <Section
              key={s.name}
              title={s.name}
              className="p-3 md:p-4"
              aside={s.body === null && <span className="text-small text-foreground-mid">Mẫu gốc của CRM</span>}
            >
              <PrintPreview
                title={s.name}
                kind={{ ...kind, body: s.body ?? kind.body }}
                values={[sampleValues(kind.key, shop.data)]}
              />
            </Section>
          ))}
        </div>
      </div>
    </FormDialog>
  );
}
