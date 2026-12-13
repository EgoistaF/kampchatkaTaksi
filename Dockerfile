# Один образ: React собирается и кладётся в classpath:/static, Spring отдаёт и интерфейс, и /api.
# Тесты здесь не запускаются — им нужна PostgreSQL; запускайте их до деплоя: mvn clean verify.

# 1. Интерфейс
FROM node:22-alpine AS frontend
WORKDIR /fe
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# 2. Backend + интерфейс в одном jar
FROM maven:3.9-eclipse-temurin-21 AS backend
WORKDIR /app
COPY pom.xml ./
RUN mvn -q -B dependency:go-offline
COPY src ./src
COPY --from=frontend /fe/dist ./src/main/resources/static
RUN mvn -q -B package -DskipTests

# 3. Запуск
FROM eclipse-temurin:21-jre
RUN useradd --system --uid 10001 app
WORKDIR /app
COPY --from=backend /app/target/taksi-service-*.jar app.jar
USER app
# Бесплатный инстанс Render — 512 МБ: куча не больше 70% памяти контейнера, лёгкий сборщик мусора
ENV JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=70 -XX:+UseSerialGC -Xss512k"
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
