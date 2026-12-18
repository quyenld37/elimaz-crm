// Màn thử bảng nhiều cột (Task 716, chủ shop chọn 18/12): tồn kho theo màu × cỡ, 15 cột rộng hơn mọi màn máy tính, nên
// bảng cuộn ngang bên trong, ô chọn + cột Mã ghim trái, ⋯ ghim phải. Dữ liệu bịa, không có dữ liệu thật.
import { useState } from "react";
import { Ellipsis, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { DataTable, FilterBar, Money, Num, OneLine, PageHeader, usePageSize, type Column } from "../shared/khung";
import { HARD_COUNT } from "../../qa/hardData.ts";
import { NAME_120, NAME_EMOJI, NOSPACE_60 } from "./data";

const SIZES = ["XS", "S", "M", "L", "XL", "XXL"] as const;

interface Stock {
  id: string;
  sku: string;
  name: string;
  color: string;
  bySize: number[];
  price: number;
  hn: number;
  hcm: number;
}

const NAMES = [NAME_120, "Áo sơ mi lụa", NAME_EMOJI, NOSPACE_60, "Quần ống rộng", "Chân váy xếp ly dáng dài"];
const COLORS = ["Be sữa", "Đen", "Hồng phấn nhạt pha ánh kim", "Trắng", "Xanh rêu"];

const pick = (list: readonly string[], i: number): string => list[i % list.length] ?? "";

const ROWS: Stock[] = Array.from({ length: 30 }, (_, i) => {
  const bySize = SIZES.map((_, s) => (i * 7 + s * 3) % 13);
  if (i === 1) bySize[2] = HARD_COUNT;
  if (i === 2) bySize.fill(0);
  const total = bySize.reduce((a, b) => a + b, 0);
  return {
    id: `k${String(i)}`,
    sku: `SP-${String(2400 + i)}-${pick(COLORS, i).slice(0, 2).toUpperCase()}`,
    name: pick(NAMES, i),
    color: pick(COLORS, i),
    bySize,
    price: i === 3 ? 0 : 189_000 + i * 50_000,
    hn: Math.ceil(total / 2),
    hcm: Math.floor(total / 2),
  };
});

const sum = (r: Stock) => r.bySize.reduce((a, b) => a + b, 0);

const COLUMNS: Column<Stock>[] = [
  { key: "sku", header: "Mã", width: "w-36", pin: "left", className: "font-mono text-primary", cell: (r) => r.sku },
  { key: "ten", header: "Sản phẩm", width: "w-72", className: "font-medium", cell: (r) => <OneLine text={r.name} /> },
  { key: "mau", header: "Màu", width: "w-40", cell: (r) => <OneLine text={r.color} /> },
  ...SIZES.map((s, i): Column<Stock> => ({
    key: s,
    header: s,
    width: "w-20",
    align: "right",
    cell: (r) => <Num value={r.bySize[i] ?? 0} />,
  })),
  {
    key: "tong",
    header: "Tổng",
    width: "w-24",
    align: "right",
    className: "font-medium",
    cell: (r) => <Num value={sum(r)} />,
  },
  { key: "gia", header: "Giá bán", width: "w-36", align: "right", cell: (r) => <Money value={r.price} /> },
  { key: "hn", header: "Kho Hà Nội", width: "w-28", align: "right", cell: (r) => <Num value={r.hn} /> },
  { key: "hcm", header: "Kho Q.1", width: "w-28", align: "right", cell: (r) => <Num value={r.hcm} /> },
  {
    key: "act",
    header: <span className="sr-only">Thao tác</span>,
    width: "w-12",
    pin: "right",
    cell: (r) => (
      <Button variant="ghost" size="icon-sm" aria-label={`Thao tác ${r.sku}`}>
        <Ellipsis />
      </Button>
    ),
  },
];

export function KhoDemo() {
  const [selected, setSelected] = useState<Set<string>>(new Set(["k1"]));
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = usePageSize("khung-kho");
  return (
    <div className="flex min-w-0 flex-col gap-3 p-3 md:p-5 lg:h-full lg:min-h-0 lg:*:shrink-0">
      <PageHeader title="Tồn kho" aside="theo màu và cỡ" />
      <FilterBar>
        <InputGroup className="w-full md:w-64 xl:w-80">
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput placeholder="Mã, tên sản phẩm" aria-label="Tìm sản phẩm" />
        </InputGroup>
      </FilterBar>
      <DataTable
        columns={COLUMNS}
        rows={ROWS}
        rowId={(r) => r.id}
        noun="sản phẩm"
        selection={{ selected, onChange: setSelected }}
        rowLabel={(r) => `Chọn ${r.sku}`}
        card={(r, check) => (
          <div className="flex min-w-0 flex-col gap-1 rounded-lg border bg-card p-3">
            <div className="flex items-center gap-2">
              {check}
              <span className="font-mono text-sm text-primary">{r.sku}</span>
              <span className="ml-auto text-sm font-medium">
                <Num value={sum(r)} /> cái
              </span>
            </div>
            <OneLine className="font-medium" text={r.name} />
            <span className="text-sm text-muted-foreground">
              {r.color} · {SIZES.map((s, i) => `${s} ${String(r.bySize[i])}`).join(" · ")}
            </span>
          </div>
        )}
        pager={{ page, pageSize, total: ROWS.length, hasNext: false, onPage: setPage, onPageSize: setPageSize }}
      />
    </div>
  );
}
