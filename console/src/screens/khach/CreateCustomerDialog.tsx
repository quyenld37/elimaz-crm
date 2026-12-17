// Hộp "Thêm khách" của danh sách khách (mockup khach-danh-sach.html: nút Thêm khách). Tên bắt buộc, SĐT tùy chọn;
// SĐT đã thuộc khách khác → máy chủ trả 409 identity_taken kèm ownerId: hiện liên kết tới hồ sơ đó, không tạo trùng.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { createCustomer, type CreateCustomerRequest } from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { cleanPhone } from "../len-don/orderRules";
import { Button, DateField, Dialog, Notice, TextField } from "../../ui";
import { headers, reloadCustomers } from "./customerData";

const MAX_NAME = 120;

/** Ô "Họ tên" của khách (thêm khách, sửa hồ sơ): tối đa 120 ký tự như hợp đồng. */
export function NameField({
  value,
  onChange,
  error = null,
}: {
  value: string;
  onChange: (v: string) => void;
  error?: string | null;
}) {
  return (
    <TextField
      label="Họ tên"
      placeholder="VD: Nguyễn Thị Thu Hà"
      maxLength={MAX_NAME}
      value={value}
      onChange={onChange}
      {...(error === null ? {} : { error })}
    />
  );
}

/** `onCreated`: danh sách mở hồ sơ vừa tạo trong hộp chi tiết (Task 714); không có thì sang trang hồ sơ. */
export function CreateCustomerDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated?: (rootId: string) => void;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [birthday, setBirthday] = useState("");
  const [needName, setNeedName] = useState(false);
  const create = useWriteAction((key, body: CreateCustomerRequest) =>
    unwrap(createCustomer({ body, headers: headers(key) })),
  );
  const owner =
    create.error instanceof ApiError && create.error.code === "identity_taken"
      ? create.error.details.ownerId
      : undefined;

  const save = async () => {
    if (name.trim() === "") {
      setNeedName(true);
      return;
    }
    const p = cleanPhone(phone);
    const r = await create.run({
      fullName: name.trim(),
      ...(p === "" ? {} : { phone: p }),
      ...(birthday === "" ? {} : { birthday }),
    });
    if (!r.ok) return;
    reloadCustomers(qc);
    if (onCreated !== undefined) onCreated(r.data.rootId);
    else void navigate(`/khach/${r.data.rootId}`);
  };

  return (
    <Dialog
      busy={create.pending}
      open
      title="Thêm khách"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Hủy
          </Button>
          <Button
            variant="primary"
            disabled={create.pending}
            onClick={() => {
              void save();
            }}
          >
            Thêm khách
          </Button>
        </>
      }
    >
      <div className="stack-sm">
        <NameField
          value={name}
          onChange={(v) => {
            setName(v);
            setNeedName(false);
          }}
          error={needName ? "Điền họ tên khách" : null}
        />
        <TextField label="SĐT" name="phone" placeholder="0912 345 678" value={phone} onChange={setPhone} />
        <DateField label="Ngày sinh" value={birthday} onChange={setBirthday} />
        {create.message !== null && (
          <Notice tone="err">
            <b>{create.message}.</b>
            {typeof owner === "string" && (
              <>
                {" "}
                <Link className="cell-a" to={`/khach/${owner}`}>
                  Mở hồ sơ khách đó
                </Link>
              </>
            )}
          </Notice>
        )}
      </div>
    </Dialog>
  );
}
