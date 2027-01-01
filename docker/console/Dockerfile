# syntax=docker/dockerfile:1
# Image màn hình nhân viên (crm-console, ADR-34): chỉ phục vụ tệp tĩnh. Ngữ cảnh dựng là gốc repo:
#   docker build -f docker/console/Dockerfile -t crm-console:<mã commit> .
# Tệp nào vào ngữ cảnh: Dockerfile.dockerignore cạnh tệp này. Kiểm: scripts/ops/image-check-console.sh.

# node:26-trixie-slim (bản lớn theo NODE_VERSION của ci.yml), digest của image index, lấy ngày 01/01/2027
ARG NODE_IMAGE=node:26-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e
# caddy:2-alpine (2.11.9), digest của image index, lấy ngày 01/01/2027
ARG CADDY_IMAGE=caddy:2-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0

FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS build
WORKDIR /src/console
COPY console/package.json console/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY console ./
# Chỉ dựng: tsc, eslint, vitest đã chạy ở job pr-console trên chính commit này.
# configLoader native: vite không gộp cả qa/ (API giả, nhập tệp ở internal/ không có trong ngữ cảnh này) vào cấu hình.
RUN npx vite build --configLoader native

FROM ${CADDY_IMAGE}
# Kamal từ chối image không mang nhãn trùng tên service.
LABEL service=crm-console
# Chép lại tệp chạy để bỏ file capability cap_net_bind_service: chạy với cap_drop ALL và no-new-privileges thì nhân
# Linux từ chối chạy tệp còn mang nó. Cổng 8080 không cần quyền đó.
RUN cp /usr/bin/caddy /tmp/caddy && mv /tmp/caddy /usr/bin/caddy
COPY docker/console/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /src/console/dist /srv
USER 65532:65532
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/up"]
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
