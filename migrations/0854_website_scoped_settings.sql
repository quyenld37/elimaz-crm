-- Banner, bộ phối, nhận đơn web, hãng trên web gắn theo website (WS-2, docs/plan/ky-thuat/website-may-chu.md).
-- - Bốn bảng một dòng mỗi shop (content.home_banner_sets, content.look_sets, ord.web_intake,
--   fulfillment.channel_carrier_settings) thành một dòng mỗi website; position của banner, bộ phối duy nhất trong một
--   website. content.look_items giữ nguyên, đi theo bộ phối. Mã banner, mã bộ phối vẫn duy nhất trong cả shop.
-- - Dữ liệu đang có gắn vào website mặc định, giữ nguyên thứ tự và revision, version.
-- - RLS bị ép cả với chủ bảng (FORCE): tạm bỏ ép trong transaction của migration rồi ép lại (như 0541, 0852).
-- - Hãng nào hiện trên web và thứ tự (carrier_accounts.show_on_web, web_sort) vẫn chung cả shop.
--
-- KHÔNG chạy được cùng bản ứng dụng cũ (câu ON CONFLICT (tenant_id) của bản cũ hết khóa để bám): lên cùng lúc với bản này.

-- +goose Up
ALTER TABLE platform.websites NO FORCE ROW LEVEL SECURITY;
ALTER TABLE content.home_banner_sets NO FORCE ROW LEVEL SECURITY;
ALTER TABLE content.home_banners NO FORCE ROW LEVEL SECURITY;
ALTER TABLE content.look_sets NO FORCE ROW LEVEL SECURITY;
ALTER TABLE content.looks NO FORCE ROW LEVEL SECURITY;
ALTER TABLE ord.web_intake NO FORCE ROW LEVEL SECURITY;
ALTER TABLE fulfillment.channel_carrier_settings NO FORCE ROW LEVEL SECURITY;

ALTER TABLE content.home_banner_sets ADD COLUMN website_id uuid;
ALTER TABLE content.home_banners ADD COLUMN website_id uuid;
ALTER TABLE content.look_sets ADD COLUMN website_id uuid;
ALTER TABLE content.looks ADD COLUMN website_id uuid;
ALTER TABLE ord.web_intake ADD COLUMN website_id uuid;
ALTER TABLE fulfillment.channel_carrier_settings ADD COLUMN website_id uuid;

UPDATE content.home_banner_sets AS t SET website_id = w.id
FROM platform.websites AS w WHERE w.tenant_id = t.tenant_id AND w.is_default;
UPDATE content.home_banners AS t SET website_id = w.id
FROM platform.websites AS w WHERE w.tenant_id = t.tenant_id AND w.is_default;
UPDATE content.look_sets AS t SET website_id = w.id
FROM platform.websites AS w WHERE w.tenant_id = t.tenant_id AND w.is_default;
UPDATE content.looks AS t SET website_id = w.id
FROM platform.websites AS w WHERE w.tenant_id = t.tenant_id AND w.is_default;
UPDATE ord.web_intake AS t SET website_id = w.id
FROM platform.websites AS w WHERE w.tenant_id = t.tenant_id AND w.is_default;
UPDATE fulfillment.channel_carrier_settings AS t SET website_id = w.id
FROM platform.websites AS w WHERE w.tenant_id = t.tenant_id AND w.is_default;

-- CASCADE bỏ luôn khóa ngoại (tenant_id) của banner, bộ phối trỏ vào khóa chính cũ; khóa ngoại mới ở dưới.
-- contract: khóa một dòng mỗi shop, bản này ghi theo website
ALTER TABLE content.home_banner_sets DROP CONSTRAINT home_banner_sets_pkey CASCADE;
-- contract: khóa một dòng mỗi shop, bản này ghi theo website
ALTER TABLE content.look_sets DROP CONSTRAINT look_sets_pkey CASCADE;
-- contract: khóa một dòng mỗi shop, bản này ghi theo website
ALTER TABLE ord.web_intake DROP CONSTRAINT web_intake_pkey;
-- contract: khóa một dòng mỗi shop và kênh, bản này ghi theo website
ALTER TABLE fulfillment.channel_carrier_settings DROP CONSTRAINT channel_carrier_settings_pkey;
-- contract: thứ tự duy nhất trong shop, bản này xếp trong từng website
ALTER TABLE content.home_banners DROP CONSTRAINT home_banners_tenant_id_position_key;
-- contract: thứ tự duy nhất trong shop, bản này xếp trong từng website
ALTER TABLE content.looks DROP CONSTRAINT looks_tenant_id_position_key;

-- contract: cột mới thêm ngay trên, đã điền mọi dòng
ALTER TABLE content.home_banner_sets ALTER COLUMN website_id SET NOT NULL;
-- contract: cột mới thêm ngay trên, đã điền mọi dòng
ALTER TABLE content.look_sets ALTER COLUMN website_id SET NOT NULL;
-- contract: cột mới thêm ngay trên, đã điền mọi dòng
ALTER TABLE ord.web_intake ALTER COLUMN website_id SET NOT NULL;
-- contract: cột mới thêm ngay trên, đã điền mọi dòng
ALTER TABLE fulfillment.channel_carrier_settings ALTER COLUMN website_id SET NOT NULL;

ALTER TABLE content.home_banner_sets
    ADD PRIMARY KEY (tenant_id, website_id),
    ADD FOREIGN KEY (tenant_id, website_id) REFERENCES platform.websites (tenant_id, id);
ALTER TABLE content.look_sets
    ADD PRIMARY KEY (tenant_id, website_id),
    ADD FOREIGN KEY (tenant_id, website_id) REFERENCES platform.websites (tenant_id, id);
ALTER TABLE ord.web_intake
    ADD PRIMARY KEY (tenant_id, website_id),
    ADD FOREIGN KEY (tenant_id, website_id) REFERENCES platform.websites (tenant_id, id);
ALTER TABLE fulfillment.channel_carrier_settings
    ADD PRIMARY KEY (tenant_id, website_id, channel),
    ADD FOREIGN KEY (tenant_id, website_id) REFERENCES platform.websites (tenant_id, id);

-- contract: cột mới thêm ngay trên, đã điền mọi dòng
ALTER TABLE content.home_banners ALTER COLUMN website_id SET NOT NULL;
ALTER TABLE content.home_banners
    ADD UNIQUE (tenant_id, website_id, position),
    ADD FOREIGN KEY (tenant_id, website_id) REFERENCES content.home_banner_sets (tenant_id, website_id);
-- contract: cột mới thêm ngay trên, đã điền mọi dòng
ALTER TABLE content.looks ALTER COLUMN website_id SET NOT NULL;
ALTER TABLE content.looks
    ADD UNIQUE (tenant_id, website_id, position),
    ADD FOREIGN KEY (tenant_id, website_id) REFERENCES content.look_sets (tenant_id, website_id);

ALTER TABLE platform.websites FORCE ROW LEVEL SECURITY;
ALTER TABLE content.home_banner_sets FORCE ROW LEVEL SECURITY;
ALTER TABLE content.home_banners FORCE ROW LEVEL SECURITY;
ALTER TABLE content.look_sets FORCE ROW LEVEL SECURITY;
ALTER TABLE content.looks FORCE ROW LEVEL SECURITY;
ALTER TABLE ord.web_intake FORCE ROW LEVEL SECURITY;
ALTER TABLE fulfillment.channel_carrier_settings FORCE ROW LEVEL SECURITY;
