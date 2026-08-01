# Security Policy

## Project Scope

CampusTrade is a portfolio and educational project designed to demonstrate:

- full-stack application development;
- authentication and authorisation;
- marketplace business workflows;
- real-time WebSocket communication;
- relational data modelling;
- automated testing;
- containerisation;
- continuous integration;
- production-style deployment.

CampusTrade is not currently presented as a commercially operated marketplace.

Do not expose this repository as a public production service without an
independent security, privacy, infrastructure, and operational review.

---

## Supported Versions

Security fixes are applied to the current active development branch.

| Version | Supported |
|---|---:|
| Latest `main` branch | Yes |
| Older commits or releases | No guaranteed support |
| Unofficial forks | No |

This project does not currently provide long-term security support for older
versions.

---

## Reporting a Security Issue

Do not publish sensitive security information in a public GitHub issue.

This includes:

```text
Passwords
Authentication cookies
JWT values
Database credentials
Redis passwords
MinIO credentials
Private user information
Real delivery addresses
Private chat messages
Detailed exploit instructions
Unredacted logs containing sensitive data
```

Use GitHub private vulnerability reporting through the repository's
**Security** tab when that feature is available.

Otherwise, contact the repository maintainer privately through the maintainer's
GitHub profile:

```text
Repository owner: Lance-Gan
Maintainer: Kaicheng Gan (Lance)
```

A useful security report should include:

- a clear description of the issue;
- the affected endpoint, page, component, or configuration;
- the expected secure behaviour;
- the observed behaviour;
- reproducible steps;
- the potential impact;
- the environment where it occurred;
- a minimal proof of concept that does not expose real user data;
- possible remediation ideas, when available.

Do not access, modify, download, or disclose data belonging to other users while
testing a suspected issue.

---

## Response Expectations

CampusTrade is maintained as a portfolio project rather than as a commercial
security-response programme.

The maintainer will review valid reports when reasonably possible, but the
project does not currently guarantee:

```text
A fixed response time
A fixed remediation deadline
A bug-bounty payment
A public security advisory for every report
Long-term support for old versions
```

Please allow time for the issue to be reproduced and reviewed.

---

## Sensitive Information

The repository must not contain real production secrets or private user data.

Never commit:

```text
Production database passwords
MySQL root passwords
JWT signing secrets
Redis passwords
MinIO access keys
MinIO secret keys
Authentication cookies
Session identifiers
Real administrator passwords
Private user data
Real delivery addresses
Private chat content
Production environment files
Unredacted production logs
Database backups containing personal data
```

Files that normally contain local or production secrets must remain ignored by
Git.

Examples include:

```text
.env
.env.prod
backend/src/main/resources/application-local.yml
deploy/secrets/mysql.root-password
deploy/secrets/mysql.password
deploy/secrets/redis.password
deploy/secrets/minio.access-key
deploy/secrets/minio.secret-key
deploy/secrets/app.jwt-secret
```

Safe example files may be committed only when they contain placeholders rather
than working credentials.

Examples:

```text
.env.prod.example
application-local.example.yml
deploy/secrets/README.md
```

---

## Secret Handling

The production-style Docker Compose deployment uses secret files mounted under:

```text
/run/secrets/
```

Spring Boot loads application secrets through config-tree configuration.

Production secrets must:

- be generated independently;
- be sufficiently long and unpredictable;
- be stored outside version control;
- use restricted file permissions;
- be rotated after suspected exposure;
- be different from local development credentials;
- never be copied into frontend environment variables.

Secret files must contain only the raw secret value.

Correct:

```text
a-long-random-secret-value
```

Incorrect:

```text
APP_JWT_SECRET=a-long-random-secret-value
```

---

## Authentication and Session Security

CampusTrade uses:

```text
Spring Security
JWT authentication
HttpOnly authentication cookie
Role-based authorisation
Current-account status validation
```

The JWT is stored in an HttpOnly cookie so that normal frontend JavaScript
cannot read it directly.

The backend validates authentication for:

```text
REST requests
WebSocket handshakes
Administrator routes
User-only routes
```

Disabled accounts are rejected from both REST and WebSocket access.

A public production deployment must also configure:

```text
HTTPS
APP_COOKIE_SECURE=true
An appropriate SameSite policy
A restricted allowed-origin list
Strong CSRF protection
Short and appropriate token expiration
Secure logout behaviour
Token and credential rotation procedures
```

HttpOnly cookies reduce direct token theft through JavaScript, but they do not
eliminate all cross-site scripting or cross-site request forgery risks.

---

## Authorisation

Frontend route guards are provided for user experience, but they are not a
security boundary.

The backend remains responsible for enforcing:

- user ownership;
- administrator privileges;
- valid goods-state transitions;
- valid order-state transitions;
- buyer and seller roles;
- access to private chat history;
- access to private notifications;
- access to user profile and address data;
- account-status restrictions.

A hidden button or protected React route must never be treated as sufficient
authorisation.

---

## Password Security

Passwords must:

- be stored only as one-way password hashes;
- never be logged;
- never be returned by an API;
- never be stored in frontend state longer than necessary;
- never appear in screenshots or documentation;
- never be committed as reusable production credentials.

Development credentials must be changed before any public deployment.

Administrator accounts should use stronger password requirements than example
local accounts.

Multi-factor authentication is not currently implemented and should be
considered before operating a public service.

---

## Database Security

MySQL is the source of truth for persistent business records.

Database schema changes must be applied through Flyway migrations.

Do not:

- expose MySQL directly to the public internet;
- manually alter a production schema without a reviewed migration;
- edit an already-applied shared Flyway migration;
- run destructive reset commands against important data;
- publish database dumps;
- use production data in screenshots or tests.

Backups may contain highly sensitive information and must be protected like the
production database.

Backup procedures must include:

```text
Restricted access
Encryption where appropriate
Retention limits
Restore testing
Secure deletion
```

---

## Redis Security

Redis is used for temporary and real-time state such as:

```text
Online presence
Active WebSocket sessions
Pub/Sub events
Unread-state synchronisation
```

Redis must not be exposed directly to the public internet.

Production deployments must use:

- authentication;
- private container or internal networks;
- restricted infrastructure access;
- strong independent credentials;
- monitoring for unexpected memory use and connection activity.

Redis is not the permanent source of truth for chat messages or notifications.

---

## MinIO and File Security

MinIO stores uploaded objects such as:

```text
Goods images
User avatars
Chat images
```

Uploaded files must be treated as untrusted input.

A public deployment should add or verify:

- file-size limits;
- MIME-type validation;
- extension validation;
- image-content validation;
- randomised object names;
- malware scanning where appropriate;
- access-control policies;
- upload rate limits;
- removal procedures for prohibited files.

The current portfolio deployment may use publicly downloadable object URLs.

Before public deployment, consider:

```text
Private buckets
Time-limited signed URLs
Strict bucket policies
Upload scanning
Content Security Policy
Image-processing isolation
```

Banner management currently accepts an image URL rather than using the same
direct upload workflow.

---

## WebSocket Security

CampusTrade uses WebSocket communication for:

```text
Chat messages
Read-status events
Online presence
Notification updates
Unread badge synchronisation
```

WebSocket connections must validate:

- the authentication cookie;
- the JWT;
- current account status;
- allowed origins;
- the user's permission to access the requested conversation or event.

Do not place authentication tokens in WebSocket query-string URLs.

Production deployments should also consider:

- per-user connection limits;
- message-size limits;
- message-rate limits;
- idle-session expiration;
- malformed-message handling;
- replay and duplicate-event handling;
- monitoring for connection abuse.

---

## API Security

REST endpoints must validate:

```text
Request bodies
Path variables
Query parameters
Resource ownership
Account role
Account status
Business lifecycle state
Uploaded file metadata
```

Errors should not expose:

- stack traces;
- SQL statements containing private data;
- credentials;
- internal filesystem paths;
- secret configuration values;
- private messages;
- personal addresses.

Public deployments should include rate limiting for sensitive endpoints such
as:

```text
Login
Registration
Password changes
File uploads
Chat messages
Notification operations
Order creation
Administrator actions
```

---

## Personal Data

CampusTrade may store personal or private information such as:

```text
Username
Nickname
Email address
Phone number
Avatar
Delivery address
Order history
Chat messages
Notification history
Online presence
```

Do not use real personal data for:

```text
Public screenshots
Automated tests
Example database migrations
Bruno collections
GitHub issues
Documentation examples
Demo accounts in a public repository
```

Before operating a public service, review applicable privacy, data-retention,
consent, access, correction, and deletion requirements.

---

## Logging

Logs must not contain:

```text
Passwords
JWT values
Authentication cookies
Database passwords
Redis passwords
MinIO credentials
Full private chat content
Complete delivery addresses
Sensitive personal information
```

Production logging should support debugging and security investigation without
unnecessarily collecting personal data.

A public deployment should use:

- structured logs;
- restricted log access;
- retention limits;
- log rotation;
- security-event monitoring;
- alerting for repeated authentication failures;
- alerting for administrator-account changes;
- alerting for suspicious upload or WebSocket activity.

---

## Infrastructure Exposure

The production-style Compose deployment keeps application dependencies on
private Docker networks.

The following services should not be published directly to the public network:

```text
MySQL
Redis
MinIO API
Spring Boot backend
```

External application traffic should enter through Nginx.

The MinIO management console must remain restricted and should not be publicly
accessible without additional protection.

The production proxy should expose only required Actuator endpoints.

CampusTrade currently exposes:

```text
/actuator/health
```

It should not publicly proxy every endpoint under:

```text
/actuator/**
```

---

## Deployment Requirements

Before exposing CampusTrade publicly:

- use HTTPS;
- redirect HTTP traffic to HTTPS;
- set `APP_COOKIE_SECURE=true`;
- configure an appropriate cookie `SameSite` policy;
- use a real and restricted value for `APP_ALLOWED_ORIGINS`;
- use strong independent production secrets;
- rotate all development credentials;
- restrict database, Redis, backend, and MinIO ports;
- restrict MinIO console access;
- configure firewall rules;
- configure secure server access;
- add rate limiting;
- strengthen CSRF protection;
- validate and scan uploaded files;
- review Nginx security headers;
- configure Content Security Policy;
- configure backup retention;
- test database and object-storage restoration;
- review dependency vulnerabilities;
- enable centralised logging;
- configure monitoring and alerting;
- add administrator audit logs;
- establish incident-response procedures;
- establish user-data deletion and retention procedures;
- perform an independent security review.

---

## Known Security Limitations

The current portfolio version does not claim to provide all controls required
for a public commercial marketplace.

Known areas requiring further work include:

```text
No multi-factor authentication
No complete public-production CSRF design
No application-level rate limiting
No comprehensive administrator audit log
No external penetration test
No malware-scanning pipeline for uploads
No complete private-object signed-URL workflow
No centralised production monitoring and alerting
No formal incident-response service
No guaranteed security-response SLA
```

These limitations are documented to avoid presenting the project as more secure
or production-ready than it currently is.

---

## Dependency Security

Dependencies should be reviewed regularly.

Frontend checks may include:

```bash
cd frontend
npm audit
```

Backend dependency review may use an appropriate Maven vulnerability-scanning
tool when configured.

Docker base images should be updated and rebuilt regularly.

Do not automatically apply dependency upgrades to production without:

```text
Reviewing release notes
Running automated tests
Running production builds
Testing database migrations
Testing Docker images
Performing regression testing
```

---

## Security Testing

Before an important release, run:

```bash
cd backend
./mvnw -B -ntp clean test
```

Then:

```bash
cd ../frontend
npm run lint
npm run test:typecheck
npm run test:coverage
npm run build
npm run test:e2e
```

Validate the production Compose configuration:

```bash
cd ..
docker compose \
  --env-file .env.prod \
  --file docker-compose.prod.yml \
  config --quiet
```

Automated tests reduce risk but do not replace a dedicated security review.

---

## Public Disclosure

Please allow the maintainer a reasonable opportunity to investigate and
address a valid vulnerability before publishing detailed exploit information.

Coordinated disclosure helps protect users and gives the project time to
prepare a fix.

Do not publicly disclose:

- active credentials;
- private user records;
- authentication cookies;
- real personal information;
- unpatched exploit instructions;
- sensitive deployment configuration.

---

## No Warranty

CampusTrade is provided as an educational and portfolio project without a
guarantee that it is suitable for production use.

Users who deploy, modify, or operate the project are responsible for reviewing
its security, privacy, legal, infrastructure, and operational requirements.