# syntax=docker/dockerfile:1

FROM maven:3.9-eclipse-temurin-17-alpine AS build

WORKDIR /app
COPY pom.xml .
COPY src/main ./src/main
# backend/.dockerignore removes the developer's real application.properties
# (it holds local secrets). Ship the secret-free example as the image's runtime
# configuration instead; secret values are injected as environment variables
# at container start (see docker-compose.prod.yml).
RUN --mount=type=cache,target=/root/.m2/repository,sharing=locked \
    cp src/main/resources/application.properties.example src/main/resources/application.properties \
    && mvn -B -Dmaven.test.skip=true package \
    && mv target/*.jar app.jar \
    && java -Djarmode=tools -jar app.jar extract --layers --destination layers

FROM eclipse-temurin:17-jre-alpine

RUN addgroup -S -g 101 appgroup && adduser -S -u 100 -G appgroup appuser
WORKDIR /app
RUN mkdir -p /app/uploads && chown appuser:appgroup /app /app/uploads

COPY --from=build --chown=appuser:appgroup /app/layers/dependencies/ ./
COPY --from=build --chown=appuser:appgroup /app/layers/spring-boot-loader/ ./
COPY --from=build --chown=appuser:appgroup /app/layers/snapshot-dependencies/ ./
COPY --from=build --chown=appuser:appgroup /app/layers/application/ ./

USER appuser
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
