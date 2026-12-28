// Website mẫu cho test của module.
import type { Website } from "../../api";

export const SITE: Website = {
  id: "w1",
  code: "elimaz",
  name: "ELIMAZ",
  domain: "elimaz.test",
  blocks: ["banners", "looks", "carriers", "intake", "settings", "keys"],
  isDefault: true,
  paused: false,
};
