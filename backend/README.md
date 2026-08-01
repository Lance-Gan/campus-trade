# CampusTrade Backend

Spring Boot backend for CampusTrade, a full-stack campus second-hand
marketplace.

The backend provides:

- REST APIs;
- authentication and authorisation;
- goods moderation;
- order lifecycle management;
- chat persistence and WebSocket delivery;
- online-presence integration;
- in-app notifications;
- file-upload integration;
- administrator APIs;
- health checks;
- database migrations;
- automated tests.

---

# Technology Stack

```text
Java 21
Spring Boot 4.1.0
Spring Web MVC
Spring Security
Spring Data JPA
Hibernate
Jakarta Validation
Flyway
MySQL
Redis
MinIO
WebSocket
JWT
Maven
JUnit
Mockito
MockMvc
Testcontainers
Spring Boot Actuator
```

---

# Project Structure

```text
backend
├── src
│   ├── main
│   │   ├── java
│   │   │   └── com/campus/trade
│   │   │       ├── common
│   │   │       ├── config
│   │   │       ├── controller
│   │   │       ├── dto
│   │   │       ├── entity
│   │   │       ├── enums
│   │   │       ├── exception
│   │   │       ├── repository
│   │   │       ├── security
│   │   │       ├── service
│   │   │       ├── util
│   │   │       └── websocket
│   │   └── resources
│   │       ├── db
│   │       │   └── migration
│   │       ├── application.yml
│   │       ├── application-local.yml
│   │       └── application-prod.yml
│   └── test
│       ├── java
│       └── resources
├── Dockerfile
├── mvnw
├── mvnw.cmd
├── pom.xml
└── README.md
```

Use the actual `.yml` or `.yaml` extension present in the repository when
updating this directory tree.

---

# Architecture

```text
Controller
    ↓
Service
    ↓
Repository
    ↓
Spring Data JPA and Hibernate
    ↓
MySQL
```

Additional infrastructure:

```text
Redis:
Online presence, active sessions, Pub/Sub, and temporary real-time state.

MinIO:
Uploaded goods images, avatars, and chat images.

WebSocket:
Real-time chat, read events, presence events, and notification events.

Flyway:
Versioned database schema migration.
```

---

# Requirements

Install:

```text
Java 21
Docker Desktop
Git
```

The project includes Maven Wrapper, so a separate Maven installation is not
required.

Check Java:

```bash
java -version
```

Check Maven Wrapper:

```bash
./mvnw -version
```

---

# Start Local Dependencies

From the repository root:

```bash
docker compose up -d
```

The development Compose configuration starts the required infrastructure such
as:

```text
MySQL
Redis
MinIO
```

Check the containers:

```bash
docker compose ps
```

Do not use the full production Compose file for normal backend development
unless production-style integration is being tested.

---

# Run Locally

Enter the backend directory:

```bash
cd backend
```

Start Spring Boot:

```bash
./mvnw spring-boot:run
```

The default profile is:

```text
local
```

Default backend URL:

```text
http://localhost:8080
```

Health endpoint:

```text
http://localhost:8080/actuator/health
```

Application information may be available locally at:

```text
http://localhost:8080/actuator/info
```

The production Nginx configuration exposes only the required health endpoint.

---

# Configuration Profiles

CampusTrade uses Spring profiles:

```text
local
test
prod
```

## Local

Used for normal development.

```text
application-local.yml
```

Local configuration may contain localhost-only development defaults.

Do not reuse development credentials in production.

## Test

Used by automated tests.

```text
src/test/resources/application-test.yml
```

Integration tests use Testcontainers rather than the normal local database.

## Production

Used by the production Docker image and Compose deployment.

```text
application-prod.yml
```

Production secrets are loaded from:

```text
/run/secrets/
```

through Spring Boot config-tree support.

---

# Database Migrations

Flyway migrations are stored in:

```text
src/main/resources/db/migration
```

List migrations:

```bash
find src/main/resources/db/migration \
  -maxdepth 1 \
  -type f \
  -name 'V*.sql' \
  -print \
  | sort -V
```

Rules:

1. Never edit an already-applied shared migration.
2. Create a new versioned migration.
3. Run tests after changing the schema.
4. Keep JPA entities aligned with Flyway.
5. Back up production data before risky migrations.

Hibernate validates the schema. Flyway remains responsible for schema changes.

---

# Authentication

Authentication uses:

```text
JWT
HttpOnly cookie
Spring Security
Role-based authorisation
Current-account status validation
```

The backend has separate login flows for:

```text
Ordinary users
Administrators
```

Authenticated REST requests receive the JWT through an HttpOnly cookie.

WebSocket handshakes also validate the authentication cookie and current account
status.

Disabled accounts are rejected by REST and WebSocket authentication.

---

# API Documentation

Static API documentation is available in:

```text
../docs/api/README.md
```

The Bruno request collection is stored in:

```text
../bruno
```

Controller mappings are under:

```text
src/main/java/com/campus/trade/controller
```

---

# Run Tests

Docker Desktop must be running because integration tests use Testcontainers.

Run all tests:

```bash
./mvnw -B -ntp clean test
```

A successful run ends with:

```text
BUILD SUCCESS
```

Test reports are generated under:

```text
target/surefire-reports/
```

See the complete testing guide:

```text
../docs/testing/README.md
```

---

# Build

Build and run tests:

```bash
./mvnw -B -ntp clean package
```

The packaged application is generated under:

```text
target/
```

Build without running tests only when necessary:

```bash
./mvnw -B -ntp clean package -DskipTests
```

Skipping tests should not be used as the normal release process.

---

# Run the Packaged Application

After packaging:

```bash
java -jar target/*.jar
```

Use an explicit profile when required:

```bash
java \
  -Dspring.profiles.active=local \
  -jar target/*.jar
```

---

# Docker Image

Build the backend image from the repository root:

```bash
docker build \
  --tag campus-trade-backend:local \
  ./backend
```

The production Docker image runs the packaged Spring Boot application.

Runtime options can be passed through:

```text
JAVA_OPTS
```

---

# Health Checks

Local backend health:

```bash
curl --fail \
  http://localhost:8080/actuator/health
```

Expected response:

```json
{
  "status": "UP"
}
```

The production deployment accesses backend health through Nginx:

```text
http://127.0.0.1:8088/actuator/health
```

---

# Logging

Local logging is controlled through Spring profile configuration.

Production logging should avoid:

- passwords;
- JWT values;
- authentication cookies;
- MinIO secrets;
- database connection secrets;
- private message content unless explicitly required and protected;
- personal address information.

Logs should provide enough context for debugging without exposing sensitive
data.

---

# Security Notes

Never commit:

```text
Production database passwords
Redis passwords
MinIO credentials
JWT secrets
Authentication cookies
Real user personal information
Production environment files
```

Production secrets are supplied through Docker Compose secret files.

The public repository should contain examples and documentation, not real
credentials.

---

# Useful Commands

Start local dependencies:

```bash
cd ..
docker compose up -d
```

Run backend:

```bash
cd backend
./mvnw spring-boot:run
```

Run tests:

```bash
./mvnw -B -ntp clean test
```

Build:

```bash
./mvnw -B -ntp clean package
```

Stop local dependencies:

```bash
cd ..
docker compose down
```

Do not add `-v` unless the intention is to delete persistent local volumes.