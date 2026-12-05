FROM eclipse-temurin:21-jdk AS build
WORKDIR /app
COPY scripts/build.sh scripts/dependencies.sha256 scripts/
COPY deps/gson-2.13.2.jar deps/algoquant-3.3.2.jar deps/
COPY deps/algoquant-source/*.java deps/algoquant-source/
COPY src src
COPY docs docs
RUN cd deps && sha256sum -c ../scripts/dependencies.sha256
RUN bash scripts/build.sh

FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=build --chmod=755 /app/build/classes build/classes
COPY --from=build --chmod=755 /app/deps deps
COPY --chmod=755 scripts/start.sh scripts/
ENV PORT=3000 NM_LICENSE_DIR=/secrets
USER 10001
EXPOSE 3000
ENTRYPOINT ["/app/scripts/start.sh"]
