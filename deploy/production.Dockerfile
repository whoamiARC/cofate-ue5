FROM node:24-bookworm-slim AS frontend-build
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/index.html frontend/tsconfig.json frontend/vite.config.ts ./
COPY frontend/src src
COPY frontend/public public
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_PUBLISHABLE_KEY
ARG VITE_INVITE_ONLY=0
ARG VITE_SUPABASE_SAME_ORIGIN=0
ARG VITE_FALLBACK_SITE_URL
RUN test -n "$VITE_SUPABASE_URL" && test -n "$VITE_SUPABASE_PUBLISHABLE_KEY" && npm run build

FROM nginx:stable-alpine AS web
COPY deploy/production.nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=frontend-build /src/frontend/dist /usr/share/nginx/html
EXPOSE 8080

FROM python:3.12-slim AS backend
WORKDIR /opt/cofate
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt && useradd --create-home simulation
COPY backend backend
COPY alembic.ini ./
COPY migrations migrations
COPY frontend/public/assets/dormitory-navigation.json frontend/public/assets/
COPY frontend/public/assets/v6/registry.json frontend/public/assets/v6/*.nav.json frontend/public/assets/v6/
COPY frontend/public/assets/v6/plans/*.nav.json frontend/public/assets/v6/plans/
USER simulation
EXPOSE 8010
CMD ["python", "-m", "uvicorn", "backend.main:app", "--host", "0.0.0.0", "--port", "8010"]
