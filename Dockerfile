FROM node:24-bookworm-slim AS web
WORKDIR /web
COPY web/package*.json ./
RUN npm ci
COPY web/ .
RUN npm run build

FROM eclipse-temurin:21-jdk AS build
WORKDIR /backend
COPY backend/ .
COPY --from=web /web/dist/ src/main/resources/static/
RUN sh mvnw -B package

FROM eclipse-temurin:21-jre
COPY --from=build /backend/target/jobfit.jar /jobfit.jar
USER 10001
ENTRYPOINT ["java", "-jar", "/jobfit.jar"]
