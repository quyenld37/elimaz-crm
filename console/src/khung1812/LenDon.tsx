// Thử phần nhìn màn Lên đơn trên khung mới (Task 716, lô 1 mục 5: kiểm khung với một form dài, nhiều số). Chỉ phần
// nhìn, dữ liệu giả, chưa nối API; chữ giữ như màn thật src/screens/len-don. Máy tính: form trái, tổng tiền dính bên
// phải; điện thoại: một cột, thanh "Thu hộ (COD) · Lưu và xác nhận" dính đáy. tt=thuong|rong|luu|loi.
import type { ReactNode } from "react";
import { Plus, Search, Trash2, X } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Clamp, EmptyBlock, Money, PageHeader, Phone, Saving, Section, TagLine, Thumb } from "../shared/khung";
import { IMG_LANDSCAPE, IMG_PORTRAIT, NAME_120, NAME_EMOJI, NOSPACE_60, TAGS_12, VARIANTS_60 } from "./data";

interface Line {
  name: string;
  variant: string;
  image?: string;
  qty: number;
  price: number;
  discount: number;
}

const LINES: Line[] = [
  { name: NAME_120, variant: "Be sữa · M", image: IMG_PORTRAIT, qty: 1, price: 1_234_567_890, discount: 0 },
  { name: NAME_EMOJI, variant: "Hồng phấn · XS", image: IMG_LANDSCAPE, qty: 99_999, price: 189_000, discount: 20_000 },
  { name: NOSPACE_60, variant: "Nâu tây · 36", qty: 0, price: 0, discount: 0 },
];

function lineTotal(l: Line): number {
  return l.qty * (l.price - l.discount);
}

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

export function LenDon({ tt }: { tt: string }) {
  const lines = tt === "rong" ? [] : LINES;
  const sum = lines.reduce((s, l) => s + lineTotal(l), 0);
  const cod = sum + 30_000 - 50_000;
  const saving = tt === "luu";
  return (
    <div className="flex min-w-0 flex-col gap-4 p-3 pb-24 md:p-5 md:pb-24 lg:pb-5">
      <PageHeader title="Lên đơn" aside="Đơn nhập tay: khách gọi điện, nhắn Zalo, Messenger." />
      {tt === "loi" && (
        <Alert variant="destructive">
          <AlertTitle>Có ô tiền hoặc số lượng chưa đúng: sửa ô được đánh dấu.</AlertTitle>
          <AlertDescription>Mã yêu cầu: b21c-0e44.</AlertDescription>
        </Alert>
      )}
      <div className="flex min-w-0 flex-col gap-4 lg:flex-row lg:items-start">
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <Section title="Khách">
            {tt === "rong" ? (
              <Field id="tim-khach" label="Tìm khách theo đuôi SĐT, tên hoặc mã KH">
                <InputGroup>
                  <InputGroupAddon>
                    <Search />
                  </InputGroupAddon>
                  <InputGroupInput id="tim-khach" placeholder="Đuôi SĐT (4 số trở lên), tên không dấu hoặc mã KH" />
                </InputGroup>
              </Field>
            ) : (
              <div className="flex min-w-0 flex-col gap-3">
                <div className="flex min-w-0 items-start gap-3 rounded-md border bg-muted p-3">
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <Clamp text={NAME_120} className="font-semibold" />
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                      <Phone value="0912345678" />
                      <span>Thành công 12 · Hoàn 2</span>
                    </span>
                    <TagLine tags={TAGS_12} max={4} />
                  </div>
                  <Button variant="ghost" size="icon-sm" aria-label="Bỏ chọn khách">
                    <X />
                  </Button>
                </div>
                <div className="flex items-center gap-2">
                  <Switch id="so-cua-khach" defaultChecked />
                  <Label htmlFor="so-cua-khach" className="font-normal">
                    Số này là của khách (gắn vào hồ sơ)
                  </Label>
                </div>
              </div>
            )}
          </Section>
          <Section title="Địa chỉ giao">
            <div className="grid min-w-0 gap-3 md:grid-cols-2">
              <Field id="ten-nhan" label="Người nhận">
                <Input id="ten-nhan" placeholder="VD: Nguyễn Thị Lan" defaultValue={tt === "rong" ? "" : NAME_120} />
              </Field>
              <Field id="sdt-nhan" label="SĐT người nhận">
                <Input id="sdt-nhan" placeholder="VD: 0912 345 678" inputMode="tel" />
              </Field>
              <Field id="tinh" label="Tỉnh/thành *">
                <Select defaultValue={tt === "rong" ? undefined : "dn"}>
                  <SelectTrigger id="tinh" className="w-full">
                    <SelectValue placeholder="Chọn tỉnh/thành" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="dn">Đà Nẵng</SelectItem>
                    <SelectItem value="hn">Hà Nội</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field id="xa" label="Xã/phường">
                <Select defaultValue={tt === "rong" ? undefined : "hc1"}>
                  <SelectTrigger id="xa" className="w-full">
                    <SelectValue placeholder="Chọn tỉnh trước" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="hc1">Phường Hải Châu 1 (sáp nhập từ Thạch Thang, Phước Ninh)</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <div className="md:col-span-2">
                <Field id="so-nha" label="Số nhà, đường">
                  <Input
                    id="so-nha"
                    placeholder="VD: 12 ngõ 45 Trần Duy Hưng"
                    defaultValue={tt === "rong" ? "" : "Kiot 14–15 tầng 2 chợ Hàn, 119 Trần Phú"}
                  />
                </Field>
              </div>
            </div>
          </Section>
          <Section
            title={`Sản phẩm (${String(lines.length)})`}
            aside={
              <Button variant="outline" size="sm">
                <Plus />
                Dòng sản phẩm
              </Button>
            }
          >
            <InputGroup className="mb-3">
              <InputGroupAddon>
                <Search />
              </InputGroupAddon>
              <InputGroupInput aria-label="Tìm sản phẩm" placeholder="Tên, mã sản phẩm hoặc quét mã vạch" />
            </InputGroup>
            {lines.length === 0 ? (
              <EmptyBlock title="Chưa có sản phẩm" text="Tìm theo tên, mã hoặc quét mã vạch để thêm dòng." />
            ) : (
              <>
                <div className="hidden md:block">
                  <Table className="table-fixed">
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="w-12" />
                        <TableHead>Sản phẩm</TableHead>
                        <TableHead className="w-24 text-right">Số lượng</TableHead>
                        <TableHead className="w-44 text-right">Thành tiền</TableHead>
                        <TableHead className="w-10" />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {lines.map((l, i) => (
                        <TableRow key={i} className="align-top">
                          <TableCell className="pt-2">
                            <Thumb src={l.image} alt={l.name} />
                          </TableCell>
                          <TableCell className="whitespace-normal">
                            <div className="flex min-w-0 flex-col gap-1.5">
                              <Clamp text={l.name} />
                              <VariantSelect value={l.variant} id={`bien-the-${String(i)}`} />
                            </div>
                          </TableCell>
                          <TableCell>
                            <Input
                              aria-label="Số lượng"
                              placeholder="0"
                              inputMode="numeric"
                              className="text-right tabular-nums"
                              defaultValue={new Intl.NumberFormat("vi-VN").format(l.qty)}
                              aria-invalid={l.qty === 0}
                            />
                          </TableCell>
                          <TableCell className="pt-2.5 text-right">
                            <div className="flex flex-col items-end gap-0.5">
                              <Money value={lineTotal(l)} className="font-medium" />
                              <span className="text-xs text-muted-foreground">
                                Đơn giá <Money value={l.price} />
                              </span>
                              {l.discount > 0 && (
                                <span className="text-xs text-muted-foreground">
                                  Giảm dòng <Money value={-l.discount} />
                                </span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="pt-2">
                            <Button variant="ghost" size="icon-sm" aria-label={`Xóa dòng ${String(i + 1)}`}>
                              <Trash2 />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                <ul className="flex flex-col divide-y md:hidden">
                  {lines.map((l, i) => (
                    <li key={i} className="flex min-w-0 gap-3 py-3">
                      <Thumb src={l.image} alt={l.name} />
                      <div className="flex min-w-0 flex-1 flex-col gap-2">
                        <Clamp text={l.name} className="text-sm font-medium" />
                        <VariantSelect value={l.variant} id={`bien-the-dt-${String(i)}`} />
                        <div className="flex min-w-0 items-center gap-2">
                          <Input
                            aria-label="Số lượng"
                            placeholder="0"
                            inputMode="numeric"
                            className="w-24 text-right tabular-nums"
                            defaultValue={new Intl.NumberFormat("vi-VN").format(l.qty)}
                            aria-invalid={l.qty === 0}
                          />
                          <span className="text-xs text-muted-foreground">×</span>
                          <Money value={l.price} className="text-sm" />
                        </div>
                        <div className="flex items-center justify-between text-sm">
                          <span className="text-muted-foreground">Thành tiền</span>
                          <Money value={lineTotal(l)} className="font-semibold" />
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Section>
          <Section title="Ghi chú giao hàng">
            <Label htmlFor="ghi-chu-giao" className="sr-only">
              Ghi chú giao hàng
            </Label>
            <Textarea id="ghi-chu-giao" placeholder="VD: Cho khách xem hàng, gọi trước khi giao" rows={3} />
            <p className="mt-1.5 text-xs text-muted-foreground">
              In lên phiếu gửi hãng. Ghi chú nội bộ viết ở trang đơn sau khi lưu.
            </p>
          </Section>
        </div>
        <aside className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-0 lg:w-80 lg:shrink-0 xl:w-96">
          <Section title="Tổng">
            {/* Không khe giữa hai cột (khoảng cách đặt trong ô số), và hai ô dòng Thu hộ cao bằng nhau (self-stretch), để
                đường kẻ trên dòng đó liền một mạch, cùng một độ cao. */}
            <dl className="grid grid-cols-[1fr_auto] items-center gap-y-2 text-sm [&>dd]:pl-4">
              <dt className="text-muted-foreground">Tổng (chưa trừ mã)</dt>
              <dd className="text-right">
                <Money value={sum} />
              </dd>
              <dt className="text-muted-foreground">Giảm giá đơn</dt>
              <dd className="text-right">
                <Money value={-50_000} />
              </dd>
              <dt>
                <Label htmlFor="ship">Phí ship khách trả</Label>
              </dt>
              <dd>
                {/* Cùng mép phải với các số khác, có ₫ như ô tiền của form (chủ shop 18/12: ô phí ship bị lệch). */}
                <InputGroup className="ml-auto h-ctl w-36">
                  <InputGroupInput
                    id="ship"
                    inputMode="numeric"
                    placeholder="0"
                    className="text-right tabular-nums"
                    defaultValue="30.000"
                  />
                  <InputGroupAddon align="inline-end">
                    <InputGroupText>₫</InputGroupText>
                  </InputGroupAddon>
                </InputGroup>
              </dd>
              <dt className="text-muted-foreground">Mã giảm giá</dt>
              <dd className="text-right">
                <Badge variant="secondary">TET2026</Badge>
              </dd>
              <dt className="flex items-center self-stretch border-t pt-2 font-semibold">Thu hộ (COD)</dt>
              <dd className="self-stretch border-t pt-2 text-right text-lg font-semibold">
                <Money value={cod} />
              </dd>
            </dl>
          </Section>
          <Section title="Nguồn đơn">
            <Select defaultValue="zalo">
              <SelectTrigger className="w-full" aria-label="Nguồn đơn">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="zalo">Zalo</SelectItem>
                <SelectItem value="fb">Facebook Messenger</SelectItem>
                <SelectItem value="phone">Gọi điện</SelectItem>
              </SelectContent>
            </Select>
          </Section>
          <div className="hidden flex-col gap-2 lg:flex">
            <Button size="lg" disabled={saving || lines.length === 0}>
              Lưu và xác nhận
            </Button>
            <div className="flex items-center gap-2">
              <Button variant="outline" className="flex-1" disabled={saving}>
                Lưu nháp
              </Button>
              {saving && <Saving />}
            </div>
            <p className="text-xs text-muted-foreground">Đơn đã xác nhận, hàng đã giữ.</p>
          </div>
        </aside>
      </div>
      <div className="fixed inset-x-0 bottom-14 z-20 flex items-center gap-3 border-t bg-background px-3 py-2 md:bottom-0 md:left-14 lg:hidden">
        <div className="flex min-w-0 flex-1 flex-col leading-tight">
          <span className="text-xs text-muted-foreground">Thu hộ (COD)</span>
          <Money value={cod} className="font-semibold" />
        </div>
        <Button variant="outline" disabled={saving}>
          Lưu nháp
        </Button>
        <Button disabled={saving || lines.length === 0}>{saving ? "Đang lưu…" : "Lưu và xác nhận"}</Button>
      </div>
    </div>
  );
}

function VariantSelect({ value, id }: { value: string; id: string }) {
  return (
    <Select defaultValue={value}>
      <SelectTrigger id={id} size="sm" className="w-full max-w-56" aria-label="Biến thể">
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="max-h-72">
        {VARIANTS_60.map((v) => (
          <SelectItem key={v} value={v}>
            {v}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
