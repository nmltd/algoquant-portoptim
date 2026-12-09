FROM node:24-alpine AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/index.html frontend/vite.config.ts frontend/tsconfig.json ./
COPY frontend/src src
COPY frontend/public public
RUN npm run build

FROM eclipse-temurin:21-jdk AS build
WORKDIR /app
COPY scripts/build.sh scripts/dependencies.sha256 scripts/
COPY deps/gson-2.13.2.jar deps/algoquant-3.3.2.jar deps/
COPY deps/algoquant-source/*.java deps/algoquant-source/
COPY src src
COPY docs docs
COPY --from=web /web/dist frontend/dist
RUN cd deps && sha256sum -c ../scripts/dependencies.sha256
RUN SKIP_WEB_BUILD=1 bash scripts/build.sh

FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=build --chmod=755 /app/build/classes build/classes
COPY --from=build --chmod=755 /app/deps deps
COPY --chmod=755 scripts/start.sh scripts/
ENV PORT=3000 NM_LICENSE_DIR=/secrets
USER 10001
EXPOSE 3000
ENTRYPOINT ["/app/scripts/start.sh"]
