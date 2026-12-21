FROM node:24-bookworm-slim AS web
WORKDIR /web
COPY web/package*.json ./
RUN npm ci
COPY web/ .
RUN npm run build

FROM eclipse-temurin:21-jdk AS build
WORKDIR /backend
COPY backend/ .
COPY contracts/7.4-agent-read-policy.json /contracts/
COPY --from=web /web/dist/ src/main/resources/static/
RUN sh mvnw -B package

FROM eclipse-temurin:21-jre AS jre
FROM mcr.microsoft.com/playwright/java:v1.56.0-noble
COPY --from=jre /opt/java/openjdk /opt/java/openjdk
ENV JAVA_HOME=/opt/java/openjdk PATH="/opt/java/openjdk/bin:${PATH}" HOME=/home/pwuser
RUN apt-get update && apt-get install -y --no-install-recommends fonts-noto-cjk ffmpeg && rm -rf /var/lib/apt/lists/*
COPY --from=build /backend/target/jobfit.jar /jobfit.jar
USER pwuser
ENTRYPOINT ["java", "-jar", "/jobfit.jar"]
