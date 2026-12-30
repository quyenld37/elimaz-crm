package cash

import (
	"bytes"
	"fmt"

	"elimaz.com.vn/crm/internal/modules/cash/internal/formats"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/platform/xlsx"
)

// Tệp mẫu bảng kê COD cho kế toán tải về, điền rồi nhập lại (docs/plan/ky-thuat/doi-soat-may-chu.md, DS-2).

// StatementTemplateName là tên tệp mẫu khi tải về.
const StatementTemplateName = "mau-doi-soat-cod.xlsx"

// statementTemplateSheet là tên trang duy nhất của tệp mẫu.
const statementTemplateSheet = "Đối soát COD"

// StatementTemplateFields là thứ tự cột của tệp mẫu: mã vận đơn, tiền COD, phí vận chuyển, phí khác, thực nhận, ngày
// chuyển.
func StatementTemplateFields() []fulfillment.StatementField {
	return []fulfillment.StatementField{
		fulfillment.FieldTrackingCode, fulfillment.FieldCOD, fulfillment.FieldFee, fulfillment.FieldOtherFee,
		fulfillment.FieldNet, fulfillment.FieldPaidOn,
	}
}

// statementTemplateExample là dòng ví dụ (dòng 2) theo thứ tự StatementTemplateFields: mã vận đơn giả, số tròn, ngày
// dd/mm/yyyy. Không phải mã thật.
func statementTemplateExample() []any {
	return []any{"VD000000001", xlsx.Number(500000), xlsx.Number(30000), xlsx.Number(0), xlsx.Number(470000), "30/12/2026"}
}

// StatementTemplate dựng tệp mẫu .xlsx của định dạng chung elimaz_v1: dòng 1 là tiêu đề, dòng 2 là một dòng ví dụ. Tên
// cột lấy thẳng từ định dạng (formats.ElimazV1), không gõ lại, để tệp mẫu không lệch với bộ đọc.
func StatementTemplate() ([]byte, error) {
	f := formats.ElimazV1()
	fields := StatementTemplateFields()
	header := make([]string, 0, len(fields))
	for _, field := range fields {
		names := f.Columns[field]
		if len(names) == 0 {
			return nil, fmt.Errorf("dựng tệp mẫu bảng kê: %w: %s không có cột %s", formats.ErrInvalid, f.Key, field)
		}
		header = append(header, names[0])
	}
	var buf bytes.Buffer
	if err := xlsx.Write(&buf, []xlsx.Sheet{{
		Name: statementTemplateSheet, Header: header, Rows: [][]any{statementTemplateExample()},
	}}); err != nil {
		return nil, fmt.Errorf("ghi tệp mẫu bảng kê: %w", err)
	}
	return buf.Bytes(), nil
}
