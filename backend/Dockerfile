# syntax=docker/dockerfile:1

FROM eclipse-temurin:21-jdk-jammy AS build

WORKDIR /workspace

COPY .mvn/ .mvn/
COPY mvnw pom.xml ./

RUN chmod +x mvnw \
    && ./mvnw \
        -B \
        -ntp \
        dependency:go-offline

COPY src/main/ src/main/

RUN ./mvnw \
        -B \
        -ntp \
        -Dmaven.test.skip=true \
        clean package \
    && JAR_FILE="$(find target \
        -maxdepth 1 \
        -type f \
        -name '*.jar' \
        ! -name '*.original' \
        | head -n 1)" \
    && test -n "$JAR_FILE" \
    && cp "$JAR_FILE" target/app.jar


FROM eclipse-temurin:21-jre-jammy AS runtime

RUN apt-get update \
    && apt-get install \
        --yes \
        --no-install-recommends \
        curl \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd \
        --system \
        spring \
    && useradd \
        --system \
        --gid spring \
        --home-dir /app \
        --shell /usr/sbin/nologin \
        spring \
    && mkdir -p /app \
    && chown spring:spring /app

WORKDIR /app

COPY \
    --from=build \
    --chown=spring:spring \
    /workspace/target/app.jar \
    /app/app.jar

USER spring:spring

EXPOSE 8080

ENV JAVA_OPTS="-XX:MaxRAMPercentage=75.0"

HEALTHCHECK \
    --interval=30s \
    --timeout=5s \
    --start-period=30s \
    --retries=3 \
    CMD curl \
        --fail \
        --silent \
        http://127.0.0.1:8080/actuator/health \
        > /dev/null \
        || exit 1

ENTRYPOINT ["sh", "-c", "exec java ${JAVA_OPTS:-} -jar /app/app.jar"]