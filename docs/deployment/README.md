# CampusTrade Deployment

Run CampusTrade Next with its [local startup instructions](../../README.md#run-locally), [dedicated Compose definition](../../deploy/next/compose.yaml) and [resource isolation contract](../NEXT_WORKFLOW.md#local-resource-contract). The MySQL, Redis and MinIO deployment below belongs to the original release.

This document describes the production-style local Docker Compose deployment
used by CampusTrade.

The deployment includes:

```text
Nginx and React frontend
Spring Boot backend
MySQL
Redis
MinIO
MinIO initialisation container
Docker Compose secrets
Named volumes
Health checks
```

CampusTrade is a portfolio and educational project. The production-style
configuration demonstrates deployment architecture, but it still requires
additional security and operational work before public commercial use.

---

# Production Architecture

```text
Browser
   |
   v
Nginx / React :8088
   |
   ├── /api/**             → Spring Boot REST API
   ├── /ws/**              → Spring Boot WebSocket
   ├── /actuator/health    → Spring Boot health endpoint
   ├── /files/**           → MinIO object storage
   └── /healthz            → Nginx health endpoint

Spring Boot
   ├── MySQL
   ├── Redis
   └── MinIO
```

The production Compose stack does not publish these service ports directly to
the host:

```text
MySQL 3306
Redis 6379
MinIO API 9000
Spring Boot 8080
```

The host normally exposes:

```text
Nginx application port 8088
MinIO management console 9001, bound locally
```

---

# Requirements

Install:

```text
Docker Desktop
Docker Compose v2 or newer
Git
```

Check Docker:

```bash
docker version
```

Check Docker Compose:

```bash
docker compose version
```

Use:

```bash
docker compose
```

Do not use the deprecated command:

```text
docker-compose
```

---

# Production Configuration

The deployment uses:

```text
.env.prod.example
.env.prod
docker-compose.prod.yml
deploy/secrets/
```

## Environment file

Create the local production configuration:

```bash
cd ~/Desktop/campus-trade

cp .env.prod.example .env.prod
```

The `.env.prod` file contains non-secret deployment configuration such as:

```text
Application port
Timezone
Database name
Database username
Redis port
MinIO bucket name
Cookie settings
Allowed origins
```

It must not contain production passwords or JWT secrets.

The file must not be committed:

```text
.env.prod
```

---

# Docker Secrets

Secret values are stored as files under:

```text
deploy/secrets/
```

Follow the detailed instructions in:

```text
deploy/secrets/README.md
```

The required secret files include:

```text
mysql.root-password
mysql.password
redis.password
minio.access-key
minio.secret-key
app.jwt-secret
```

Secret files must contain only the raw value.

Correct:

```text
a-long-random-secret-value
```

Incorrect:

```text
APP_JWT_SECRET=a-long-random-secret-value
```

Check that only the safe files are tracked:

```bash
git ls-files deploy/secrets
```

Expected tracked files:

```text
deploy/secrets/.gitignore
deploy/secrets/README.md
```

Real secret values must never be committed.

---

# Generate Local Secret Values

Create the directory when it does not exist:

```bash
mkdir -p deploy/secrets
```

Example local-only secrets can be generated with:

```bash
openssl rand -base64 32 \
  > deploy/secrets/mysql.root-password

openssl rand -base64 32 \
  > deploy/secrets/mysql.password

openssl rand -base64 32 \
  > deploy/secrets/redis.password

openssl rand -base64 24 \
  > deploy/secrets/minio.access-key

openssl rand -base64 40 \
  > deploy/secrets/minio.secret-key

openssl rand -base64 64 \
  > deploy/secrets/app.jwt-secret
```

Remove the trailing newline when the application or service requires an exact
raw value:

```bash
for secret_file in deploy/secrets/*; do
  if [ -f "$secret_file" ] &&
     [ "$(basename "$secret_file")" != ".gitignore" ] &&
     [ "$(basename "$secret_file")" != "README.md" ]; then
    value="$(tr -d '\r\n' < "$secret_file")"
    printf '%s' "$value" > "$secret_file"
  fi
done
```

Restrict file permissions:

```bash
chmod 600 \
  deploy/secrets/mysql.root-password \
  deploy/secrets/mysql.password \
  deploy/secrets/redis.password \
  deploy/secrets/minio.access-key \
  deploy/secrets/minio.secret-key \
  deploy/secrets/app.jwt-secret
```

---

# Validate the Compose Configuration

Before building or starting containers, validate the configuration:

```bash
docker compose \
  --env-file .env.prod \
  --file docker-compose.prod.yml \
  config --quiet
```

A successful validation produces no error output.

To inspect the resolved configuration:

```bash
docker compose \
  --env-file .env.prod \
  --file docker-compose.prod.yml \
  config
```

Be careful when sharing this output because resolved configuration may contain
sensitive deployment details.

---

# Build and Start

Build the application images and start the complete stack:

```bash
docker compose \
  --env-file .env.prod \
  --file docker-compose.prod.yml \
  up -d --build
```

This starts services including:

```text
mysql
redis
minio
minio-init
backend
frontend
```

---

# Check Container Status

```bash
docker compose \
  --env-file .env.prod \
  --file docker-compose.prod.yml \
  ps -a
```

Expected state:

```text
mysql       Up and healthy
redis       Up and healthy
minio       Up
minio-init  Exited with code 0
backend     Up and healthy
frontend    Up and healthy
```

`minio-init` is a one-time container. Exiting successfully is the expected
result.

It:

1. waits and retries until MinIO is ready;
2. creates the configured bucket when required;
3. configures the current bucket access policy;
4. exits with code `0`.

---

# Application URLs

With the default local production configuration:

```text
Application:
http://127.0.0.1:8088

Nginx health:
http://127.0.0.1:8088/healthz

Backend health through Nginx:
http://127.0.0.1:8088/actuator/health

MinIO console:
http://127.0.0.1:9001
```

The MinIO API is not published directly to the host in the production-style
configuration.

---

# Health Checks

Check Nginx:

```bash
curl --fail \
  http://127.0.0.1:8088/healthz
```

Check Spring Boot:

```bash
curl --fail \
  http://127.0.0.1:8088/actuator/health
```

Expected Spring Boot health response:

```json
{
  "status": "UP"
}
```

The production proxy intentionally exposes only the required Actuator health
endpoint rather than every `/actuator/**` endpoint.

---

# Logs

Show the latest logs from all services:

```bash
docker compose \
  --env-file .env.prod \
  --file docker-compose.prod.yml \
  logs --tail=200
```

Show selected service logs:

```bash
docker compose \
  --env-file .env.prod \
  --file docker-compose.prod.yml \
  logs --tail=200 \
  mysql redis minio minio-init backend frontend
```

Follow backend logs:

```bash
docker compose \
  --env-file .env.prod \
  --file docker-compose.prod.yml \
  logs --follow backend
```

Follow frontend logs:

```bash
docker compose \
  --env-file .env.prod \
  --file docker-compose.prod.yml \
  logs --follow frontend
```

Stop following logs with:

```text
Control + C
```

This does not stop the containers.

---

# Stop the Deployment

Stop and remove the running containers:

```bash
docker compose \
  --env-file .env.prod \
  --file docker-compose.prod.yml \
  down
```

This keeps named volumes and preserves persistent data.

---

# Restart

Start existing containers again:

```bash
docker compose \
  --env-file .env.prod \
  --file docker-compose.prod.yml \
  up -d
```

Rebuild after application code changes:

```bash
docker compose \
  --env-file .env.prod \
  --file docker-compose.prod.yml \
  up -d --build
```

---

# Destructive Reset

The following command removes containers and named volumes:

```bash
docker compose \
  --env-file .env.prod \
  --file docker-compose.prod.yml \
  down --volumes
```

This can permanently delete local Compose data for:

```text
MySQL
Redis
MinIO
```

Do not run it against important data.

Use it only when intentionally resetting the complete environment.

---

# MySQL Backup

Create the backup directory:

```bash
mkdir -p backups/mysql
```

Create a timestamped MySQL dump:

```bash
docker compose \
  --env-file .env.prod \
  --file docker-compose.prod.yml \
  exec -T mysql \
  sh -c 'exec mysqldump \
    -uroot \
    -p"$(cat /run/secrets/mysql.root-password)" \
    --single-transaction \
    --routines \
    --triggers \
    "$MYSQL_DATABASE"' \
  > "backups/mysql/campus-trade-$(date +%Y%m%d-%H%M%S).sql"
```

The command reads the root password from the Docker secret mounted inside the
MySQL container.

Verify the generated file:

```bash
ls -lh backups/mysql
```

Check that it is not empty:

```bash
test -s "$(find backups/mysql \
  -type f \
  -name 'campus-trade-*.sql' \
  | sort \
  | tail -1)"
```

A backup should be restored into a separate test database before it is treated
as a verified recovery backup.

---

# MySQL Restore

Restoring data is destructive when the target database already contains
records.

Choose the backup file:

```bash
BACKUP_FILE="backups/mysql/campus-trade-YYYYMMDD-HHMMSS.sql"
```

Restore it:

```bash
docker compose \
  --env-file .env.prod \
  --file docker-compose.prod.yml \
  exec -T mysql \
  sh -c 'exec mysql \
    -uroot \
    -p"$(cat /run/secrets/mysql.root-password)" \
    "$MYSQL_DATABASE"' \
  < "$BACKUP_FILE"
```

After restoration, check backend logs and run the health check.

---

# MinIO Data

MinIO objects are stored in the configured Docker volume.

A complete recovery plan must include:

```text
MySQL backups
MinIO object backups
Secret recovery
Deployment configuration
```

A MySQL backup alone does not include uploaded images.

Do not copy active MinIO volume files while the service is writing unless the
backup method is designed for consistent object-storage backups.

---

# Administrator Bootstrap

CampusTrade does not publish a fixed administrator password in the repository.

The first administrator must be created through a controlled local bootstrap
process.

Acceptable approaches include:

```text
A local-only seed migration that is never committed with a plain password
A one-time bootstrap command
A manually inserted BCrypt password hash
A protected administrator bootstrap tool
```

Do not publish:

```text
A real administrator password
A reusable development password
A production password hash derived from a known example
```

Document the exact bootstrap method implemented by the current project before
other users are expected to run the administrator interface.

---

# Production Security Checklist

Before exposing the application publicly:

- configure HTTPS;
- use a real domain;
- set `APP_COOKIE_SECURE=true`;
- update `APP_ALLOWED_ORIGINS`;
- use strong and independent secrets;
- rotate all development credentials;
- restrict MinIO console access;
- use private MinIO buckets where appropriate;
- use signed object URLs where appropriate;
- configure firewall rules;
- restrict SSH access;
- configure backup retention;
- test backup restoration;
- review Nginx security headers;
- add rate limiting;
- add stronger CSRF protection;
- review dependency vulnerabilities;
- configure centralised logging;
- configure monitoring and alerting;
- review administrator actions and audit requirements;
- perform an independent security review.

---

# Deployment Verification

After starting the stack:

```bash
docker compose \
  --env-file .env.prod \
  --file docker-compose.prod.yml \
  ps -a
```

Then verify:

```bash
curl --fail \
  http://127.0.0.1:8088/healthz
```

```bash
curl --fail \
  http://127.0.0.1:8088/actuator/health
```

Finally, open:

```text
http://127.0.0.1:8088
```

Perform a manual regression check covering:

```text
Public home page
Authentication
Goods search
Goods details
Order actions
Chat
Inbox
Administrator dashboard
Image access
Logout
```