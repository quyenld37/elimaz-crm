// Mục "2. Ô nhập" của trang Bộ component (Task 567): mỗi ô ở trạng thái chính để soát mắt. Không gọi API.
import { useState } from "react";
import {
  Button,
  Checkbox,
  Combobox,
  DateField,
  DateRange,
  DateTimeField,
  Form,
  ImageUpload,
  MoneyField,
  MultiSelect,
  PhoneField,
  RadioGroup,
  SearchField,
  Segmented,
  Select,
  Switch,
  TextField,
  toast,
  type DateRangeValue,
  type UploadItem,
} from "../../ui";
import "./bo-component.css";

const SUPPLIERS = [
  { value: "s12", label: "Xưởng may Hoàng Gia", meta: "NCC012" },
  { value: "s4", label: "Xưởng lụa Vạn Phúc", meta: "NCC004" },
];

export function GalleryFields() {
  const [name, setName] = useState("");
  const [price, setPrice] = useState<number | null>(350000);
  const [phone, setPhone] = useState("");
  const [cat, setCat] = useState("");
  const [sup, setSup] = useState<string | null>(null);
  const [tags, setTags] = useState<string[]>(["quen"]);
  const [day, setDay] = useState("");
  const [when, setWhen] = useState("");
  const [range, setRange] = useState<DateRangeValue>({ from: "", to: "" });
  const [sell, setSell] = useState(true);
  const [kind, setKind] = useState("pct");
  const [hide, setHide] = useState(true);
  const [view, setView] = useState("day");
  const [images, setImages] = useState<UploadItem[]>([]);
  return (
    <section aria-labelledby="g-nhap">
      <h2 id="g-nhap">2. Ô nhập</h2>
      <div className="ui-gallery-table grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-x-4 gap-y-2">
        <TextField
          label="Tên mẫu"
          required
          value={name}
          onChange={setName}
          placeholder="VD: Đầm suông công sở cổ vuông"
          hint="Hiện trên web và hóa đơn."
        />
        <TextField
          label="Mã mẫu"
          value="DAM0123"
          onChange={setName}
          placeholder="VD: DAM0124"
          error="Mã DAM0123 đã có. Đổi mã khác."
        />
        <TextField label="Kho" value="Kho chính" onChange={setName} disabled />
        <MoneyField label="Giá bán" required value={price} onChange={setPrice} />
        <PhoneField label="Số điện thoại" value={phone} onChange={setPhone} />
        <SearchField label="Tìm" placeholder="Tìm theo tên, mã, SĐT" onSearch={() => undefined} />
        <Select
          label="Danh mục"
          required
          placeholder="Chọn danh mục"
          value={cat}
          onChange={setCat}
          options={[
            { value: "ao", label: "Áo sơ mi" },
            { value: "dam", label: "Đầm" },
          ]}
        />
        <Combobox
          label="Nhà cung cấp"
          placeholder="VD: Xưởng may Hoàng Gia"
          options={SUPPLIERS}
          value={sup}
          onChange={setSup}
          onCreate={(t) => {
            setSup(t);
          }}
          createLabel={(t) => `Thêm "${t}" làm nhà cung cấp mới`}
        />
        <MultiSelect
          label="Nhãn"
          options={[
            { value: "quen", label: "Khách quen" },
            { value: "si", label: "Khách sỉ" },
          ]}
          value={tags}
          onChange={setTags}
          placeholder="Thêm nhãn…"
        />
        <DateField label="Ngày sinh" value={day} onChange={setDay} />
        <DateTimeField label="Gọi lại lúc" value={when} onChange={setWhen} />
        <DateRange label="Thời gian chạy" value={range} onChange={setRange} />
      </div>
      <div className="ui-gallery-row flex flex-wrap items-center gap-2">
        <Checkbox label="Đang bán" checked={sell} onChange={setSell} />
        <Checkbox label="Chọn một phần" checked={false} indeterminate onChange={setSell} />
        <RadioGroup
          legend="Kiểu giảm"
          value={kind}
          onChange={setKind}
          options={[
            { value: "pct", label: "Giảm theo %" },
            { value: "amt", label: "Giảm số tiền" },
          ]}
        />
        <Switch label="Tự ẩn comment có SĐT" checked={hide} onChange={setHide} />
        <Segmented
          label="Xem theo"
          value={view}
          onChange={setView}
          options={[
            { value: "day", label: "Ngày" },
            { value: "staff", label: "Nhân viên" },
            { value: "channel", label: "Kênh" },
          ]}
        />
      </div>
      <h3>Form: kiểm khi rời ô và khi bấm Lưu</h3>
      <SupplierForm />
      <h3>Ảnh: kéo để đổi thứ tự, ảnh đầu là ảnh bìa</h3>
      <ImageUpload
        label="Ảnh sản phẩm"
        items={images}
        max={8}
        onFiles={(files) => {
          setImages((cur) => [
            ...cur,
            ...files.map((f, i) => ({
              id: `${f.name}-${String(cur.length + i)}`,
              name: f.name,
              url: URL.createObjectURL(f),
            })),
          ]);
        }}
        onRemove={(id) => {
          const gone = images.find((x) => x.id === id);
          if (gone?.url !== undefined) URL.revokeObjectURL(gone.url);
          setImages((cur) => cur.filter((x) => x.id !== id));
        }}
        onMove={(id, to) => {
          setImages((cur) => {
            const from = cur.findIndex((x) => x.id === id);
            const item = cur[from];
            if (item === undefined) return cur;
            const rest = cur.filter((x) => x.id !== id);
            return [...rest.slice(0, to), item, ...rest.slice(to)];
          });
        }}
      />
    </section>
  );
}

/** Mẫu <Form> (Task 634): bấm Lưu khi còn ô lỗi thì cuộn tới ô đầu, báo "Còn N ô cần sửa". */
function SupplierForm() {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  return (
    <Form
      aria-label="Mẫu form thêm nhà cung cấp"
      onSubmit={() => {
        toast(`Đã thêm nhà cung cấp ${name}`);
      }}
    >
      <div className="ui-gallery-table grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-x-4 gap-y-2">
        <TextField
          label="Tên nhà cung cấp"
          required
          value={name}
          onChange={setName}
          placeholder="VD: Xưởng may Hoàng Gia"
        />
        <PhoneField label="Số điện thoại" required value={phone} onChange={setPhone} />
      </div>
      <Button type="submit" variant="primary">
        Thêm nhà cung cấp
      </Button>
    </Form>
  );
}
