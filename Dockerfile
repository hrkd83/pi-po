# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim AS frontend-deps
WORKDIR /src
ENV CI=1 EXPO_NO_TELEMETRY=1 PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN npm install --global pnpm@11.6.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches/ patches/
COPY apps/mobile/package.json apps/mobile/
COPY apps/registration/package.json apps/registration/
COPY apps/web/package.json apps/web/
COPY packages/api-client/package.json packages/api-client/
COPY packages/design-tokens/package.json packages/design-tokens/
RUN --mount=type=cache,target=/pnpm/store pnpm install --frozen-lockfile
COPY packages/ packages/

FROM frontend-deps AS mobile-build
COPY apps/mobile/ apps/mobile/
RUN pnpm --filter @pocket/mobile typecheck && pnpm --filter @pocket/mobile build:web

FROM frontend-deps AS registration-build
COPY apps/registration/ apps/registration/
RUN pnpm --filter @pocket/registration typecheck && pnpm --filter @pocket/registration build

FROM frontend-deps AS web-build
COPY apps/web/ apps/web/
RUN pnpm --filter @pocket/web typecheck && pnpm --filter @pocket/web build

FROM nginx:1.28-alpine AS gateway
ENV NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1 \
    NGINX_ENVSUBST_FILTER="^(POCKET_.*_UPSTREAM|NGINX_LOCAL_RESOLVERS)$"
COPY infra/nginx/gateway.conf.template /etc/nginx/templates/default.conf.template
EXPOSE 8080

FROM nginx:1.28-alpine AS registration
COPY infra/nginx/registration.conf /etc/nginx/conf.d/default.conf
COPY --from=registration-build /src/apps/registration/build/client/ /usr/share/nginx/html/
EXPOSE 8080

FROM nginx:1.28-alpine AS web
COPY infra/nginx/web.conf /etc/nginx/conf.d/default.conf
COPY --from=web-build /src/apps/web/build/client/ /usr/share/nginx/html/
EXPOSE 8080

FROM ghcr.io/astral-sh/uv:0.11.21 AS uv

FROM python:3.13-slim-bookworm AS backend-build
WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
COPY --from=uv /uv /usr/local/bin/uv
COPY apps/api/pyproject.toml apps/api/uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-dev --no-install-project
COPY apps/api/ ./
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-dev --no-editable

FROM python:3.13-slim-bookworm AS api-runtime
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PATH=/app/.venv/bin:$PATH \
    POCKET_MOBILE_DIR=/app/mobile POCKET_MOBILE_PREVIEW=false
WORKDIR /app
COPY --from=backend-build /app/.venv/ ./.venv/
COPY apps/api/migrations/ ./migrations/
COPY apps/api/sql/ ./sql/
RUN useradd --no-create-home --user-group --uid 10001 pocket
USER pocket
EXPOSE 3000
CMD ["python", "-m", "pocket"]

FROM api-runtime AS api
ENV POCKET_MOBILE_PREVIEW=true
COPY --from=mobile-build /src/apps/mobile/dist/ ./mobile/
