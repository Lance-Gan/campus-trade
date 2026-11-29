# CampusTrade

## Run CampusTrade Next locally

On `redesign/campustrade-next`, the Next marketplace uses its own PostgreSQL database, private object storage and browser entry point. Install Java 21, Node.js 22 and Docker with Compose. Run these commands from the repository root.

```sh
(cd frontend && npm ci)
python3 scripts/next/stack.py up dev --demo
```

Open [the local marketplace](http://127.0.0.1:15173). Explore the seeded catalogue as a guest. The sign-in page provides synthetic buyer, seller and moderator sessions for trying an offer or reviewing a new listing. For the independent test instance, use `up test --demo` and port `25173`. Each environment keeps its data when stopped with `python3 scripts/next/stack.py stop dev` or `stop test`. See the [resource and verification guide](docs/NEXT_WORKFLOW.md) and [milestone status](docs/STATUS.md).

To try a deal, use separate browser profiles for buyer and seller. Open a listing, send an offer, then open its Deal Room in each profile. The room shows the current offer, reservation deadline, proposed pickup, messages and handoff actions for that participant. System notifications arrive in Inbox.

## Original CampusTrade release

**Full-Stack Campus Second-Hand Marketplace**

[![CI](https://github.com/Lance-Gan/campus-trade/actions/workflows/ci.yml/badge.svg)](https://github.com/Lance-Gan/campus-trade/actions/workflows/ci.yml)
![Java](https://img.shields.io/badge/Java-21-ED8B00?logo=openjdk&logoColor=white)
![Spring Boot](https://img.shields.io/badge/Spring%20Boot-4.1.0-6DB33F?logo=springboot&logoColor=white)
![React](https://img.shields.io/badge/React-TypeScript-61DAFB?logo=react&logoColor=111827)
![MySQL](https://img.shields.io/badge/MySQL-8.4-4479A1?logo=mysql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-Real--time-DC382D?logo=redis&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)

CampusTrade is a full-stack campus second-hand marketplace built with React, TypeScript, Spring Boot, MySQL, Redis, MinIO, WebSocket, Docker, and Nginx.

It provides a complete transaction workflow for students by allowing them to:

- create and secure user accounts;
- publish and manage second-hand goods;
- browse, search, filter, and collect listings;
- create and manage buyer and seller orders;
- communicate through real-time text and image chat;
- receive persistent in-app notifications;
- manage profiles, avatars, security settings, and delivery addresses;
- operate the platform through a dedicated administrator dashboard.

The repository also demonstrates production-oriented engineering practices including Flyway migrations, automated backend and frontend tests, Testcontainers integration tests, Playwright browser tests, health checks, Docker secrets, multi-stage images, Nginx reverse proxying, GitHub Actions CI, and production-style Docker Compose deployment.

> **Project scope:** CampusTrade is a portfolio and learning project designed to demonstrate full-stack software engineering, backend architecture, state-machine modelling, real-time communication, testing, containerisation, CI, and deployment. It is not a commercial marketplace and should receive an independent security and operational review before being exposed to real users.

---

## Table of contents

- [Demo screenshots](#demo-screenshots)
- [Key features](#key-features)
- [How the system works](#how-the-system-works)
- [Architecture](#architecture)
- [Business lifecycles](#business-lifecycles)
- [Real-time communication](#real-time-communication)
- [Technology stack](#technology-stack)
- [Quick start with Docker](#quick-start-with-docker)
- [First-run setup](#first-run-setup)
- [Local development](#local-development)
- [API overview](#api-overview)
- [Testing and code quality](#testing-and-code-quality)
- [Project structure](#project-structure)
- [Configuration](#configuration)
- [Health checks and error handling](#health-checks-and-error-handling)
- [Security notes](#security-notes)
- [Data retention and deletion rules](#data-retention-and-deletion-rules)
- [Known limitations](#known-limitations)
- [Roadmap](#roadmap)
- [Portfolio talking points](#portfolio-talking-points)
- [Acknowledgements](#acknowledgements)
- [Author](#author)

---

## Demo screenshots

The screenshots below present a representative walkthrough of CampusTrade,
covering the public marketplace, user accounts, seller tools, collections,
orders, chat, notifications, administrator operations, and responsive layouts.

This section contains selected project highlights. More detailed screenshots,
including individual forms, search states, order transitions, moderation
actions, and mobile pages, are available in the
[complete screenshot gallery](docs/screenshots/README.md).

### Public home page

![CampusTrade home page](docs/screenshots/01-home.png)

The home page presents active banners, public notices, goods categories, latest
approved listings, and navigation into the marketplace.

### Goods discovery

![CampusTrade goods list](docs/screenshots/02-goods-list.png)

The goods page presents keyword search, category navigation, multiple listing
cards, goods images, titles, prices, and links to public goods details.

### Goods search

![CampusTrade goods search results](docs/screenshots/full-showcase/public/07-goods-search-results.png)

The marketplace search returns matching listings for a user-entered keyword and
preserves the surrounding discovery controls.

### Goods details

![CampusTrade goods details](docs/screenshots/03-goods-detail.png)

The public goods detail page presents the listing image, price, category,
seller, lifecycle status, description, views, collection count, Collect,
Buy Now, and Contact Seller actions.

### User profile

![CampusTrade user profile](docs/screenshots/full-showcase/account/03-profile-overview.png)

Authenticated users can review and manage their account and profile
information.

### Delivery addresses

![CampusTrade delivery addresses](docs/screenshots/full-showcase/account/07-address-list.png)

Users can maintain multiple delivery addresses and select a default address for
the order workflow.

### Publish goods

![CampusTrade publish goods form](docs/screenshots/full-showcase/seller/03-publish-goods-complete-form.png)

Sellers can create a listing by providing its category, title, price, main
image URL, and detailed description.

### Seller goods management

![CampusTrade seller goods management](docs/screenshots/full-showcase/seller/05-my-goods-overview.png)

The My Goods page presents seller-owned listings and their current moderation
and lifecycle states.

### Goods collection

![CampusTrade collected goods](docs/screenshots/full-showcase/orders/02-collect-after.png)

Buyers can collect a listing from the public goods detail page and retain it
for later access.

### Order confirmation

![CampusTrade order confirmation](docs/screenshots/full-showcase/orders/06-order-confirmation.png)

Before placing an order, the buyer reviews the goods, seller, price, selected
delivery address, and final confirmation action.

### Buyer purchases

![CampusTrade buyer order management](docs/screenshots/04-my-orders.png)

The Purchases page demonstrates multiple order states, including
`WAIT_SELLER_CONFIRM`, `WAIT_DELIVERY`, `WAIT_RECEIVE`, `FINISHED`, and
`CANCELLED`.

### Seller sales

![CampusTrade seller sales](docs/screenshots/full-showcase/orders/09-sales-overview.png)

The Sales page provides the seller-side order workflow together with buyer and
delivery-address snapshot information.

### Real-time chat

![CampusTrade real-time chat](docs/screenshots/05-chat.png)

The chat interface presents the conversation list, related goods context,
persistent buyer-and-seller message history, and message timestamps.

### In-app notification centre

![CampusTrade inbox](docs/screenshots/06-inbox.png)

The inbox stores persistent business notifications and administrator-created
messages while presenting their unread state to the user.

### Administrator dashboard

![CampusTrade administrator dashboard](docs/screenshots/07-admin-dashboard.png)

The dashboard summarises users, administrators, goods, orders, chat messages,
and collections through metrics, status charts, category distribution, and
recent activities.

### User administration

![CampusTrade administrator user management](docs/screenshots/full-showcase/admin/07-users-list.png)

Administrators can inspect ordinary user accounts, contact information, and
account status.

### Banner administration

![CampusTrade administrator banner management](docs/screenshots/full-showcase/admin/22-banners-list.png)

The banner management page presents image previews, titles, navigation links,
sort order, active status, and management actions.

### Goods moderation

![CampusTrade administrator goods page](docs/screenshots/08-admin-goods.png)

Administrators can search and filter listings, inspect goods information,
review multiple lifecycle states, and perform moderation actions.

### Platform order records

![CampusTrade administrator order records](docs/screenshots/full-showcase/admin/32-orders-list.png)

The administrator order page presents buyers, sellers, goods, transaction
amounts, and multiple order lifecycle states.

### Chat records

![CampusTrade administrator chat records](docs/screenshots/full-showcase/admin/37-chat-logs.png)

Administrators can review chat records with sender, receiver, related goods,
message content, read state, and timestamps.

### Responsive mobile layout

![CampusTrade mobile home page](docs/screenshots/full-showcase/responsive/01-home-mobile.png)

CampusTrade includes responsive layouts for mobile users, demonstrated with a
390 × 844 viewport.

### Complete screenshot gallery

The screenshots above are selected project highlights rather than every
individual operation.

The complete gallery additionally includes:

- registration and user login;
- profile editing and password changes;
- address creation, editing, and default-address selection;
- public search results and empty states;
- goods publishing forms and seller-owned listings;
- collection state changes;
- address selection and order creation;
- seller confirmation and delivery actions;
- buyer receipt confirmation;
- finished and cancelled orders;
- notification actions;
- administrator login and account management;
- category, notice, and banner administration;
- goods approval, rejection, and removal;
- administrator collections, addresses, orders, and chat records;
- mobile user and administrator layouts.

**[Browse the complete CampusTrade screenshot gallery →](docs/screenshots/README.md)**

---

## Key features

### Authentication and account security

- Separate user and administrator sign-in flows.
- User registration with request validation and unique username checks.
- Password hashing through Spring Security `PasswordEncoder`.
- JWT authentication stored in an HttpOnly cookie.
- Cookie security settings externalised for local and production environments.
- Role-based route protection for user and administrator APIs.
- Current-account lookup through the authentication API.
- Profile editing, avatar upload, and password changes.
- Dedicated account security page.
- Administrator-controlled account activation and disabling.
- Disabled-account checks for both REST requests and WebSocket handshakes.
- Logout that clears the authentication cookie and client-side cached state.

### Public marketplace

- Home banners and notices.
- Active goods categories.
- Latest goods display.
- Public goods search.
- Category filtering.
- Goods detail pages.
- Listing image preview.
- View and collection counts.
- Clear loading, empty, validation, and error states.
- Responsive React and MUI layout.

### Seller centre

- Publish second-hand goods.
- Upload goods images to MinIO.
- Edit seller-owned listings.
- Submit listings for administrator moderation.
- Take listings off shelf.
- Relist eligible goods for another moderation cycle.
- View pending, rejected, reserved, sold, removed, and historical listings.
- Hide historical listings from the seller interface without destroying administrative history.
- Prevent sellers from buying their own listings.

### Goods moderation

- Administrator goods list and search.
- Dedicated administrator goods detail view.
- Approve pending goods.
- Reject goods that do not meet platform requirements.
- Remove active goods from public sale.
- Preserve moderation outcomes through explicit goods states.
- Automatically prevent disabled users' active listings from remaining publicly available.

### Collections

- Collect available goods.
- Remove goods from collections.
- Check current collection state on the detail page.
- View the current user's saved goods.
- Display how many users collected a listing.
- Administrator collection records with search and category filtering.

### Delivery addresses

- Multiple addresses per user.
- Full name and phone number.
- Address line 1 and optional address line 2.
- Suburb, state, postcode, and country.
- Default-address selection.
- Create, update, delete, and search addresses.
- Administrator address-record review.

### Orders

- Create an order from an available listing.
- Select a saved delivery address.
- Store a transaction snapshot so order details remain available even if the goods listing later changes.
- Separate purchase and sales views.
- Seller confirmation.
- Seller delivery confirmation.
- Buyer receipt confirmation.
- Buyer and seller cancellation under valid state rules.
- Role-specific order detail pages and available actions.
- Search by order number, goods, buyer, seller, status, and price.
- Hide finished or cancelled order records independently for the buyer and seller.
- Preserve all order records for administrator review and reporting.

### Real-time chat

- Real-time text messages over WebSocket.
- Image messages uploaded through the file API and stored in MinIO.
- Historical conversation loading.
- Goods-specific conversation context.
- Initial conversation context before the first message exists.
- Global unread count in the navigation bar.
- Per-conversation unread count.
- Read and unread synchronisation.
- Single- and double-check read indicators.
- Online presence backed by Redis.
- Multi-tab WebSocket session tracking.
- Smart message scrolling that does not force users away from older messages.
- Per-user conversation hiding instead of physical deletion.
- Administrator chat-log review.

### In-app notifications

- Persistent notification records in MySQL.
- Real-time unread badge updates.
- Goods approval and rejection notifications.
- Order-created, confirmed, delivered, completed, and cancelled notifications.
- Account warnings and account-status notifications.
- Administrator-to-user in-app messages.
- Read, unread, mark-all-read, and archive actions.
- Offline delivery: users can read notifications after returning later.
- Multi-tab synchronisation.
- Redis Pub/Sub support for multi-instance event delivery.
- Transaction-aware publishing after successful database commits.

### Administrator dashboard

- Total users.
- Total administrators.
- Total goods.
- Total orders.
- Today's new goods.
- Today's new orders.
- Goods status distribution.
- Order status distribution.
- Goods-by-category distribution.
- Recent platform activity.
- Shared search components across administrator pages.

### Content management

- Category CRUD with duplicate-name validation.
- Stable category ordering by `sortOrder` and `id`.
- Category disabling instead of unsafe physical deletion.
- Notice CRUD.
- Banner CRUD.
- Duplicate banner-image validation.
- Banner ordering and homepage carousel.
- Consistent creation and update timestamps.

### Engineering quality

- Spring Data JPA and Hibernate persistence.
- Flyway-managed schema migrations.
- Unified API response envelope.
- Centralised exception handling.
- React Query caching and invalidation.
- Shared status components and search utilities.
- Backend unit tests with JUnit and Mockito.
- Controller and security tests with MockMvc.
- MySQL integration tests with Testcontainers.
- Frontend tests with Vitest and React Testing Library.
- Browser tests with Playwright.
- Multi-stage Docker images.
- Non-root backend runtime container.
- Nginx SPA hosting and reverse proxying.
- Docker Compose health checks, secrets, private networking, and persistent volumes.
- GitHub Actions CI for backend, frontend, browser, Compose, and Docker checks.

---

## How the system works

A complete marketplace transaction follows this flow:

```text
User registers or signs in
        ↓
User publishes a goods listing
        ↓
Listing enters PENDING moderation
        ↓
Administrator approves the listing
        ↓
Listing becomes ON_SALE
        ↓
Another user browses, collects, or contacts the seller
        ↓
Buyer creates an order
        ↓
Goods becomes RESERVED
        ↓
Seller confirms the order
        ↓
Order moves to WAIT_DELIVERY
Goods becomes SOLD
        ↓
Seller confirms delivery
        ↓
Buyer confirms receipt
        ↓
Order becomes FINISHED
        ↓
Both users retain order history
```

Business actions can also create persistent notifications:

```text
Goods, order, or account operation
        ↓
Spring service saves business changes and the notification
        ↓
The application publishes a domain event inside the transaction
        ↓
The database transaction commits successfully
        ↓
An AFTER_COMMIT listener handles the event
        ↓
Redis Pub/Sub distributes the real-time event
        ↓
WebSocket pushes the event to active sessions
        ↓
React refreshes the inbox and unread badge
```

MySQL remains the source of truth. WebSocket and Redis provide real-time delivery, but users do not lose business records when they are offline.

---

## Architecture

```mermaid
flowchart LR
    Browser[Browser]

    subgraph Edge[Edge and Web]
        Nginx[Nginx Reverse Proxy]
        React[React SPA]
    end

    subgraph Application[Application]
        API[Spring Boot REST API]
        Socket[WebSocket Gateway]
        Events[Transactional Events]
    end

    subgraph Data[Data Services]
        MySQL[(MySQL)]
        Redis[(Redis)]
        MinIO[(MinIO)]
    end

    Browser --> Nginx
    Nginx --> React
    Nginx -->|/api/**| API
    Nginx -->|/ws/**| Socket
    Nginx -->|/files/**| MinIO
    Nginx -->|/actuator/health| API

    API --> MySQL
    API --> Redis
    API --> MinIO
    API --> Events
    Events --> Redis
    Redis --> Socket
    Socket --> Browser
```

### Production request routing

```text
/                  → React SPA static files
/api/**            → Spring Boot REST API
/ws/**             → Spring Boot WebSocket endpoint
/actuator/health   → Spring Boot health endpoint
/files/**          → MinIO object storage
/healthz           → Nginx health endpoint
```

### Container startup order

```mermaid
flowchart TD
    MYSQL[MySQL becomes healthy]
    REDIS[Redis becomes healthy]
    MINIO[MinIO container starts]

    MINIO --> INIT[MinIO init retries until the service is ready]
    INIT --> BACKEND[Spring Boot starts]
    MYSQL --> BACKEND
    REDIS --> BACKEND

    BACKEND --> FRONTEND[Nginx and React start]
```

### Authentication flow

```mermaid
sequenceDiagram
    participant Browser
    participant Backend
    participant MySQL

    Browser->>Backend: POST login credentials
    Backend->>MySQL: Load user or administrator
    MySQL-->>Backend: Account and password hash
    Backend->>Backend: Verify password and account status
    Backend-->>Browser: Set HttpOnly JWT cookie
    Browser->>Backend: Authenticated REST request
    Backend->>Backend: Validate JWT and current account status
    Backend-->>Browser: API response
```

### Frontend data flow

```text
React page or component
        ↓
TanStack Query mutation or query
        ↓
Axios HTTP client with credentials
        ↓
Spring Boot controller
        ↓
Service business rules
        ↓
JPA repository
        ↓
MySQL / Redis / MinIO
```

---

## Business lifecycles

### Goods lifecycle

```mermaid
stateDiagram-v2
    [*] --> PENDING: Seller publishes

    PENDING --> ON_SALE: Administrator approves
    PENDING --> REJECTED: Administrator rejects

    REJECTED --> PENDING: Seller edits and resubmits

    ON_SALE --> RESERVED: Buyer creates order
    RESERVED --> ON_SALE: Order cancelled before confirmation
    RESERVED --> SOLD: Seller confirms order

    ON_SALE --> OFF_SHELF: Seller takes listing down
    OFF_SHELF --> PENDING: Seller relists

    ON_SALE --> ADMIN_REMOVED: Administrator removes listing

    PENDING --> DELETED: Seller deletes
    REJECTED --> DELETED: Seller deletes
    OFF_SHELF --> DELETED: Seller deletes

    SOLD --> [*]
    ADMIN_REMOVED --> [*]
    DELETED --> [*]
```

Goods states:

| State | Meaning | Publicly visible | Seller may relist |
|---|---|---:|---:|
| `PENDING` | Waiting for moderation | No | Not required |
| `ON_SALE` | Approved and available | Yes | No |
| `RESERVED` | Buyer created an order | No | No |
| `SOLD` | Seller confirmed the order | No | No |
| `OFF_SHELF` | Seller removed the listing | No | Yes |
| `REJECTED` | Administrator rejected the listing | No | Yes, after editing |
| `ADMIN_REMOVED` | Platform removed the listing | No | No |
| `DELETED` | Hidden from seller-facing lists | No | No |

### Order lifecycle

```mermaid
stateDiagram-v2
    [*] --> WAIT_SELLER_CONFIRM: Buyer creates order

    WAIT_SELLER_CONFIRM --> WAIT_DELIVERY: Seller confirms
    WAIT_SELLER_CONFIRM --> CANCELLED: Buyer or seller cancels

    WAIT_DELIVERY --> WAIT_RECEIVE: Seller confirms delivery
    WAIT_DELIVERY --> CANCELLED: Seller cancels

    WAIT_RECEIVE --> FINISHED: Buyer confirms receipt

    FINISHED --> [*]
    CANCELLED --> [*]
```

Order states:

| State | Goods state | Buyer action | Seller action |
|---|---|---|---|
| `WAIT_SELLER_CONFIRM` | `RESERVED` | Cancel | Confirm or cancel |
| `WAIT_DELIVERY` | `SOLD` | Wait | Confirm delivery or cancel |
| `WAIT_RECEIVE` | `SOLD` | Confirm receipt | Wait |
| `FINISHED` | `SOLD` | Hide record | Hide record |
| `CANCELLED` | Usually restored to `ON_SALE` | Hide record | Hide record |

The exact cancellation rule depends on the current order stage. Invalid transitions are rejected by the backend service layer.

---

## Real-time communication

### Chat delivery

```mermaid
sequenceDiagram
    participant Sender
    participant Backend
    participant MySQL
    participant Redis
    participant Receiver

    Sender->>Backend: WebSocket chat event
    Backend->>Backend: Validate authenticated account
    Backend->>MySQL: Persist chat message
    Backend->>Redis: Publish real-time event
    Redis-->>Backend: Deliver event to active application instance
    Backend-->>Receiver: WebSocket event
    Receiver->>Backend: Mark conversation as read
    Backend->>MySQL: Update read status
    Backend-->>Sender: MESSAGE_READ event
```

### Online presence

Each browser tab has its own WebSocket session identifier.

```text
User opens tab A → Redis stores session A
User opens tab B → Redis stores session B
User closes tab A → only session A is removed
Session B remains → user is still online
All sessions disappear or expire → user becomes offline
```

This avoids incorrectly marking a user offline when only one of several tabs is closed.

### Notification delivery

```mermaid
sequenceDiagram
    participant Service
    participant MySQL
    participant Transaction
    participant Redis
    participant WebSocket
    participant Browser

    Service->>MySQL: Save business data and notification
    MySQL-->>Transaction: Changes prepared
    Transaction->>Transaction: Commit succeeds
    Transaction->>Redis: Publish notification event
    Redis->>WebSocket: Forward event to active instance
    WebSocket->>Browser: NOTIFICATION_CREATED
    Browser->>Browser: Refresh unread count and inbox
```

Real-time delivery is an optimisation. The notification row in MySQL remains available if the user is offline or if the socket reconnects later.

---

## Technology stack

### Frontend

| Technology | Purpose |
|---|---|
| React | Component-based user interface |
| TypeScript | Static type checking |
| Vite | Development server and production build |
| React Router | Client-side routing and protected routes |
| TanStack Query | Server-state caching, invalidation, and mutations |
| Axios | HTTP client with cookie credentials |
| MUI | UI components, layout, dialogs, tables, badges, and icons |
| React Hook Form | Form state management |
| Zod | Runtime form validation |
| Recharts | Administrator dashboard charts |
| Vitest | Unit and component test runner |
| React Testing Library | User-focused component testing |
| Playwright | End-to-end browser testing |

### Backend

| Technology | Purpose |
|---|---|
| Java 21 | Backend implementation |
| Spring Boot 4.1.0 | Application framework |
| Spring Web MVC | REST controllers and request handling |
| Spring Security | Authentication and authorisation |
| Spring Data JPA | Repository abstraction |
| Hibernate | ORM implementation |
| Jakarta Validation | Request validation |
| Flyway | Database migrations |
| JWT | Authenticated session token |
| Spring WebSocket | Real-time chat and notification transport |
| Spring Data Redis | Presence, session tracking, and Pub/Sub |
| MinIO Java client | Object upload and storage access |
| JUnit | Backend test framework |
| Mockito | Unit-test mocking |
| MockMvc | MVC and security testing |
| Testcontainers | Real MySQL and Redis integration tests |

### Data and infrastructure

| Technology | Purpose |
|---|---|
| MySQL | Source-of-truth relational database |
| Redis | Presence, multi-tab sessions, cache state, and Pub/Sub |
| MinIO | Goods, avatar, and chat image storage |
| Docker | Reproducible images |
| Docker Compose | Multi-container development and deployment |
| Nginx | Static React hosting, SPA fallback, and reverse proxy |
| GitHub Actions | Continuous integration |
| Bruno | Reproducible API request collection |

---

## Quick start with Docker

### Prerequisites

Install:

- Git;
- Docker Desktop;
- Docker Compose, included with Docker Desktop.

Clone the repository:

```bash
git clone \
  https://github.com/Lance-Gan/campus-trade.git

cd campus-trade
```

Copy the production-style environment template:

```bash
cp .env.prod.example .env.prod
```

Create the local secret directory:

```bash
mkdir -p deploy/secrets
```

Generate development-only secret files:

```bash
openssl rand -hex 32 \
  > deploy/secrets/mysql.root-password

openssl rand -hex 32 \
  > deploy/secrets/mysql.password

openssl rand -hex 32 \
  > deploy/secrets/redis.password

openssl rand -hex 16 \
  > deploy/secrets/minio.access-key

openssl rand -hex 32 \
  > deploy/secrets/minio.secret-key

openssl rand -hex 64 \
  > deploy/secrets/app.jwt-secret

chmod 600 deploy/secrets/*
```

The secret filenames are intentionally mapped to application configuration by the production Compose file. Do not rename them unless the Compose secret targets and Spring configuration are updated together.

Validate the Compose configuration:

```bash
docker compose \
  --env-file .env.prod \
  --file docker-compose.prod.yml \
  config --quiet
```

Build and start the complete stack:

```bash
docker compose \
  --env-file .env.prod \
  --file docker-compose.prod.yml \
  up -d --build
```

Check every container:

```bash
docker compose \
  --env-file .env.prod \
  --file docker-compose.prod.yml \
  ps --all
```

Expected service state:

```text
mysql       Up (healthy)
redis       Up (healthy)
minio       Up
minio-init  Exited (0)
backend     Up (healthy)
frontend    Up (healthy)
```

Open:

```text
Application:
http://127.0.0.1:8088

Nginx health:
http://127.0.0.1:8088/healthz

Application health:
http://127.0.0.1:8088/actuator/health

MinIO Console:
http://127.0.0.1:9001
```

Check health from the terminal:

```bash
curl --fail \
  http://127.0.0.1:8088/healthz

curl --fail \
  http://127.0.0.1:8088/actuator/health
```

View logs:

```bash
docker compose \
  --env-file .env.prod \
  --file docker-compose.prod.yml \
  logs --follow
```

View one service:

```bash
docker compose \
  --env-file .env.prod \
  --file docker-compose.prod.yml \
  logs --follow backend
```

Stop without deleting data:

```bash
docker compose \
  --env-file .env.prod \
  --file docker-compose.prod.yml \
  down
```

Do not add `--volumes` unless you intentionally want to delete MySQL, Redis, and MinIO persistent data.

---

## First-run setup

### Database migrations

Flyway migrations run when the Spring Boot backend starts.

Migration files are stored in:

```text
backend/src/main/resources/db/migration
```

The backend uses Hibernate schema validation rather than allowing Hibernate to create or silently modify the production schema.

### MinIO bucket

The `minio-init` Compose service:

1. starts after the MinIO container starts;
2. retries the MinIO connection until the service is ready;
3. creates the configured bucket when it does not exist;
4. configures the current public download policy used by the project;
5. exits successfully.

The current public-read approach is convenient for a portfolio deployment but is documented as a security limitation. A future production version should use private objects and signed URLs.

### Administrator credentials

This README intentionally does not publish a default administrator password.

Use a local-only migration, development seed, or controlled database update to create the first administrator. Change all development credentials before making the repository public or deploying the application.

### Demo data

For portfolio screenshots, create fictional users, goods, orders, chat messages, and notifications. Do not publish real personal information.

Recommended demo data:

```text
Users:
student_seller
student_buyer

Categories:
Electronics
Books
Furniture
Tickets

Goods:
MacBook Air M2
Data Structures Textbook
IKEA Study Desk
Campus Event Ticket
```

---

## Local development

The production-style Compose stack is the easiest way to run the entire application. The following setup is useful while actively editing backend or frontend code.

### Start development infrastructure

From the repository root:

```bash
docker compose up -d
```

The development Compose file should start the local dependencies used by the application, typically:

```text
MySQL
Redis
MinIO
```

Check them:

```bash
docker compose ps
```

### Backend development

```bash
cd backend

chmod +x mvnw

./mvnw spring-boot:run
```

Backend:

```text
http://127.0.0.1:8080
```

Actuator health:

```text
http://127.0.0.1:8080/actuator/health
```

The default profile is `local`. Keep real local credentials out of Git.

### Frontend development

In a second terminal:

```bash
cd frontend

npm ci

npm run dev
```

Frontend:

```text
http://127.0.0.1:5173
```

The local frontend communicates directly with the Spring Boot API and WebSocket endpoints according to the Vite environment configuration.

### Stop local infrastructure

```bash
cd ..

docker compose down
```

This keeps persistent volumes unless the Compose file is explicitly stopped with a volume-removal option.

---

## API overview

CampusTrade exposes REST APIs under:

```text
/api
```

Most successful responses use a shared envelope:

```json
{
  "code": 200,
  "message": "success",
  "data": {}
}
```

Example business error:

```json
{
  "code": 400,
  "message": "Category name already exists.",
  "data": null
}
```

The tables below provide a high-level route inventory. The controller classes and Bruno collection remain the source of truth for exact request fields and lifecycle-action paths.

### Authentication

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| `POST` | `/api/auth/user/register` | Public | Register a user |
| `POST` | `/api/auth/user/login` | Public | Sign in as a user |
| `POST` | `/api/auth/admin/login` | Public | Sign in as an administrator |
| `GET` | `/api/auth/me` | Authenticated | Return the current account |
| `POST` | `/api/auth/logout` | Authenticated | Clear the authentication cookie |

### Public content

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| `GET` | `/api/categories` | Public | List active categories |
| `GET` | `/api/notices` | Public | List active notices |
| `GET` | `/api/notices/{id}` | Public | Read a notice |
| `GET` | `/api/banners` | Public | List active banners |

### Goods

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| `GET` | `/api/goods` | Public | Search and filter active goods |
| `GET` | `/api/goods/latest` | Public | List latest active goods |
| `GET` | `/api/goods/{id}` | Public | Read a public goods listing |
| `GET` | `/api/goods/my` | User | List seller-owned goods |
| `GET` | `/api/goods/my/{id}` | User | Read seller-owned goods details |
| `POST` | `/api/goods` | User | Publish goods |
| `PUT` | `/api/goods/{id}` | User | Edit seller-owned goods |
| `DELETE` | `/api/goods/{id}` | User | Hide or delete seller-owned goods |

Additional seller lifecycle endpoints cover off-shelf, relist, and resubmission operations. Check `GoodsController` for their exact paths.

### Collections

Collection APIs support:

```text
List current user's collections
Check whether goods are collected
Collect goods
Remove collection
List collection records for administrators
```

Check the collection controller and Bruno requests for exact paths.

### Addresses

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| `GET` | `/api/addresses/my` | User | List current user's addresses |
| `POST` | `/api/addresses` | User | Create an address |
| `PUT` | `/api/addresses/{id}` | User | Update an address |
| `DELETE` | `/api/addresses/{id}` | User | Delete an address |
| `PUT` | `/api/addresses/{id}/default` | User | Set the default address |
| `GET` | `/api/admin/addresses` | Admin | List address records |

### Orders

Order APIs support:

| Operation | Access | Purpose |
|---|---|---|
| Create order | User | Reserve available goods and store an order snapshot |
| List purchases | User | List orders where the current user is buyer |
| List sales | User | List orders where the current user is seller |
| View order detail | Buyer or seller | Read the transaction snapshot and current state |
| Cancel order | Buyer or seller under valid rules | Cancel an eligible order |
| Confirm order | Seller | Move the order to delivery preparation |
| Confirm delivery | Seller | Move the order to receipt confirmation |
| Confirm receipt | Buyer | Complete the order |
| Hide order record | Buyer or seller | Hide only the current role's record |
| List all orders | Admin | Review and search platform orders |

Check `OrderController` and `AdminOrderController` for exact action paths.

### Chat

The chat REST API supports:

```text
List conversations
Load conversation history
Load initial chat context
Return total unread count
Mark a conversation as read
Hide a conversation
Return online status
```

Real-time WebSocket endpoint:

```text
/ws/chat
```

Representative WebSocket event types:

```text
CHAT_MESSAGE
MESSAGE_READ
PRESENCE_CHANGED
NOTIFICATION_CREATED
NOTIFICATION_UPDATED
```

### Notifications

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| `GET` | `/api/notifications` | User | List the notification inbox |
| `GET` | `/api/notifications/unread-count` | User | Return unread count |
| `POST` | `/api/notifications/{id}/read` | User | Mark one notification as read |
| `POST` | `/api/notifications/{id}/unread` | User | Mark one notification as unread |
| `POST` | `/api/notifications/read-all` | User | Mark all visible notifications as read |
| `DELETE` | `/api/notifications/{id}` | User | Archive a notification |

Administrators can also send in-app messages to selected users through the administrator notification controller.

### User account

User-account APIs cover:

```text
Read profile
Update profile
Update avatar
Change password
```

### File upload

Representative upload operation:

```text
POST /api/file/upload
Content-Type: multipart/form-data
```

Typical logical folders:

```text
avatars
goods
banners
chat
```

The backend validates file type and stores the object through MinIO.

### Administrator APIs

Administrator routes are grouped under:

```text
/api/admin/**
```

Administrator modules include:

```text
Dashboard
Users
Administrators
Categories
Notices
Banners
Goods
Collections
Addresses
Orders
Chat logs
Notifications
```

### Dashboard

Representative dashboard endpoints:

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| `GET` | `/api/admin/dashboard/summary` | Admin | Summary metrics |
| `GET` | `/api/admin/dashboard/goods-status` | Admin | Goods status distribution |
| `GET` | `/api/admin/dashboard/order-status` | Admin | Order status distribution |
| `GET` | `/api/admin/dashboard/category-goods` | Admin | Goods by category |
| `GET` | `/api/admin/dashboard/recent-activities` | Admin | Recent platform activities |

### Bruno collection

The `bruno` directory contains reproducible API requests grouped by module.

Do not commit:

```text
Real passwords
Production cookies
JWT values
Private user data
```

A local Bruno environment should normally contain only a safe base URL such as:

```text
baseUrl=http://127.0.0.1:8080
```

---

## Testing and code quality

### Backend

Docker must be available for Testcontainers integration tests.

Run:

```bash
cd backend

./mvnw -B -ntp clean test
```

Backend coverage includes:

- service unit tests;
- Mockito business-rule tests;
- application context startup;
- Flyway migration validation;
- real MySQL Testcontainers integration;
- registration and login tests;
- disabled-account tests;
- administrator API security tests;
- order lifecycle tests;
- chat tests;
- notification tests;
- Actuator health tests.

Test reports are written to:

```text
backend/target/surefire-reports
backend/target/failsafe-reports
```

### Frontend

Install the locked dependency set:

```bash
cd frontend

npm ci
```

Run lint:

```bash
npm run lint
```

Run TypeScript checks:

```bash
npm run test:typecheck
```

Run unit and component tests:

```bash
npm run test:unit
```

Run coverage:

```bash
npm run test:coverage
```

Run the production build:

```bash
npm run build
```

Install Playwright Chromium when required:

```bash
npx playwright install --with-deps chromium
```

Run browser tests:

```bash
npm run test:e2e
```

Run the complete frontend suite:

```bash
npm run test:all
```

Generated output:

```text
frontend/coverage
frontend/playwright-report
frontend/test-results
```

These directories are ignored by Git.

### Continuous integration

GitHub Actions runs on pushes, pull requests, and manual workflow dispatch.

The workflow validates:

```text
Backend Tests
Frontend Checks
Playwright E2E
Production Compose Validation
Docker Build Validation
CI Success
```

The workflow file is:

```text
.github/workflows/ci.yml
```

The workflow uses read-only repository permissions and cancels obsolete runs for the same branch or pull request.

---

## Project structure

```text
campus-trade/
├── .github/
│   └── workflows/
│       └── ci.yml
├── backend/
│   ├── src/
│   │   ├── main/
│   │   │   ├── java/com/campus/trade/
│   │   │   │   ├── common/
│   │   │   │   ├── config/
│   │   │   │   ├── controller/
│   │   │   │   ├── dto/
│   │   │   │   ├── entity/
│   │   │   │   ├── enums/
│   │   │   │   ├── exception/
│   │   │   │   ├── repository/
│   │   │   │   ├── security/
│   │   │   │   ├── service/
│   │   │   │   ├── util/
│   │   │   │   └── websocket/
│   │   │   └── resources/
│   │   │       ├── db/migration/
│   │   │       ├── application.yml
│   │   │       ├── application-local.yml
│   │   │       └── application-prod.yml
│   │   └── test/
│   ├── Dockerfile
│   ├── pom.xml
│   ├── mvnw
│   └── README.md
├── frontend/
│   ├── src/
│   │   ├── api/
│   │   ├── components/
│   │   ├── hooks/
│   │   ├── layouts/
│   │   ├── pages/
│   │   │   ├── admin/
│   │   │   └── user/
│   │   ├── schemas/
│   │   ├── types/
│   │   └── utils/
│   ├── tests/
│   │   ├── unit/
│   │   └── e2e/
│   ├── Dockerfile
│   ├── nginx/
│   │   └── default.conf
│   ├── playwright.config.ts
│   ├── vitest.config.ts
│   ├── package.json
│   └── README.md
├── bruno/
├── deploy/
│   ├── minio/
│   │   └── start-minio.sh
│   ├── redis/
│   │   └── start-redis.sh
│   └── secrets/
│       ├── .gitignore
│       └── README.md
├── docs/
│   ├── api/
│   ├── architecture/
│   ├── database/
│   ├── deployment/
│   ├── portfolio/
│   ├── screenshots/
│   └── testing/
├── .env.prod.example
├── .gitignore
├── docker-compose.yml
├── docker-compose.prod.yml
├── SECURITY.md
└── README.md
```

Keep this section aligned with the actual repository whenever files or packages are moved.

---

## Configuration

### Spring profiles

The backend uses:

| Profile | Purpose |
|---|---|
| `local` | Developer machine configuration |
| `test` | Automated integration-test configuration |
| `prod` | Container and deployment configuration |

The shared application configuration is stored in:

```text
backend/src/main/resources/application.yml
```

`application-local.yml` is intended only for localhost development. Any development credentials in that file must not be reused for staging or production, and production secrets remain outside Git through Docker Secrets.

### Production environment variables

The non-secret production template is:

```text
.env.prod.example
```

Important variables:

| Variable | Purpose | Typical local value |
|---|---|---|
| `APP_VERSION` | Image and application version | `1.0.0` |
| `TZ` | Container timezone | `Australia/Melbourne` |
| `APP_BIND_ADDRESS` | Host binding address | `127.0.0.1` |
| `APP_PORT` | Public Nginx port | `8088` |
| `MYSQL_DATABASE` | Application database | `campus_trade` |
| `MYSQL_USER` | Application database user | `campus_trade` |
| `DB_POOL_MAX_SIZE` | Maximum Hikari pool size | `10` |
| `DB_POOL_MIN_IDLE` | Minimum idle connections | `2` |
| `REDIS_PORT` | Internal Redis port | `6379` |
| `MINIO_BUCKET_NAME` | Object bucket | `campus-trade` |
| `MINIO_CONSOLE_PORT` | Locally bound management console | `9001` |
| `APP_JWT_EXPIRATION` | JWT lifetime in milliseconds | `86400000` |
| `APP_ALLOWED_ORIGINS` | Browser origin allowlist | `http://localhost:8088` |
| `APP_COOKIE_SECURE` | Require HTTPS for auth cookie | `false` locally |
| `APP_COOKIE_SAME_SITE` | Cookie SameSite policy | `Lax` |

### Docker secret files

Production-style secrets are mounted through Docker Compose:

| File | Purpose |
|---|---|
| `mysql.root-password` | MySQL root password |
| `mysql.password` | MySQL application-user password |
| `redis.password` | Redis authentication password |
| `minio.access-key` | MinIO access key |
| `minio.secret-key` | MinIO secret key |
| `app.jwt-secret` | JWT signing secret |

Inside the backend container, Compose maps the application secrets to Spring configuration-tree filenames such as:

```text
/run/secrets/spring.datasource.password
/run/secrets/spring.data.redis.password
/run/secrets/app.jwt.secret
/run/secrets/app.minio.access-key
/run/secrets/app.minio.secret-key
```

Never commit:

```text
.env.prod
deploy/secrets/*
application-backup.yml
production credentials
authentication cookies
```

---

## Health checks and error handling

### Nginx health

```text
GET /healthz
```

This confirms that the public Nginx container is responding.

### Spring Boot Actuator

```text
Production Nginx route:
GET /actuator/health

Direct local backend routes:
GET /actuator/health
GET /actuator/info
```

The production Nginx configuration proxies only the health endpoint. The local backend can expose application information for development without publishing it through the production-facing proxy.

### Container health

The production Compose stack defines health checks for:

```text
MySQL
Redis
Spring Boot backend
Nginx frontend
```

MinIO readiness is handled by the retry loop in the one-time `minio-init` service. Dependent containers wait for healthy services or for the successful completion of their required initialisation step rather than only waiting for a container process to start.

### Unified API errors

Validation and business-rule failures are handled centrally.

Example:

```json
{
  "code": 400,
  "message": "Goods cannot be purchased in the current status.",
  "data": null
}
```

The frontend extracts the backend `message` and presents it to the user instead of only displaying a generic Axios status-code error.

### Frontend states

The frontend provides:

- loading indicators;
- empty-state messages;
- validation messages;
- API error alerts;
- mutation success feedback;
- confirmation dialogs for destructive operations;
- disabled actions while requests are pending.

### Logs

Spring Boot, Nginx, MySQL, Redis, and MinIO logs are available through Docker Compose.

This portfolio version does not include centralised log aggregation, distributed tracing, or a production alerting platform.

---

## Security notes

This repository applies several engineering safeguards:

- passwords are stored using one-way hashing;
- JWT authentication is stored in an HttpOnly cookie;
- cookie security options are environment-specific;
- browser origins are allowlisted;
- REST endpoints use role-based authorisation;
- WebSocket handshakes validate authentication and account status;
- disabled accounts are rejected after their status changes;
- sensitive production values are loaded from environment variables and Docker secrets;
- GitHub Actions uses minimal read permissions;
- MySQL, Redis, MinIO API, and the Spring Boot backend are not directly exposed by the production Compose stack;
- the backend runtime image uses a non-root user;
- request payloads are validated;
- central exception handling avoids returning backend stack traces to normal API clients;
- test data and screenshots should remain fictional.

Before public deployment:

```text
Use HTTPS
Set APP_COOKIE_SECURE=true
Use a real domain in APP_ALLOWED_ORIGINS
Rotate all development credentials
Add rate limiting
Review CSRF protection for cookie authentication
Restrict the MinIO console
Use private object storage and signed URLs
Configure firewall rules
Automate backups
Add monitoring and alerting
Perform dependency and security scanning
Conduct an independent security review
```

Do not expose the current local Compose stack directly to the public internet.

---

## Data retention and deletion rules

CampusTrade intentionally distinguishes user-facing deletion from physical database deletion.

### Goods

- Seller deletion hides the listing from seller-facing pages.
- Historical `SOLD` and `ADMIN_REMOVED` states can remain available to administrators.
- Listings referenced by orders should not be physically removed through normal user workflows.

### Orders

- Buyers can hide completed or cancelled purchase records.
- Sellers can independently hide completed or cancelled sales records.
- One role hiding a record does not hide it for the other role.
- Administrators retain the complete order record.

### Conversations

- Deleting a conversation hides messages created before the current user's hidden timestamp.
- The other participant still retains the conversation.
- Administrators can retain access for moderation and audit purposes.
- A new message can make the conversation visible again.

### Notifications

- Archive operations set an archive timestamp.
- Notification rows are not physically deleted by normal user actions.

### Categories and content configuration

- Categories, notices, and banners are normally disabled or archived when historical references matter.
- Database schema changes must use Flyway migrations.
- Direct manual production-database edits should be exceptional, documented, backed up, and reviewed.

---

## Known limitations

- CampusTrade does not process real payments.
- The order flow represents a campus exchange rather than courier fulfilment or payment settlement.
- There is no integrated delivery-carrier tracking.
- There is no dispute, refund, review, or reputation system.
- There is no email verification, password-reset email, or multi-factor authentication.
- There is no CAPTCHA or production-grade rate limiting.
- Cookie authentication requires a complete CSRF review before public deployment.
- The MinIO bucket currently uses public object access for convenient image URLs; anyone who knows an object URL may be able to access it.
- Banner management currently accepts an image URL instead of uploading banner images through the MinIO file-upload workflow.
- MySQL, Redis, and MinIO run as single instances in the provided Compose deployment.
- The repository does not provide cloud infrastructure-as-code.
- TLS termination is not included in the local Nginx configuration.
- Some administrator lists may use client-side filtering instead of backend pagination.
- Search uses relational queries rather than a dedicated full-text search engine.
- No centralised logging, tracing, metrics dashboard, or alert manager is included.
- Backup commands are documented, but scheduled backup retention is not automated.
- Administrator moderation does not yet include a complete audit-log or appeal workflow.
- The project has not been externally penetration-tested.

---

## Roadmap

Reasonable future extensions include:

- private MinIO buckets and time-limited signed URLs;
- email verification and password recovery;
- multi-factor authentication;
- CSRF token protection and request-rate limiting;
- administrator audit logs;
- goods reports and moderation appeals;
- buyer and seller ratings;
- dispute and refund workflows;
- pagination and server-side filtering for every large administrator table;
- OpenAPI generation and published API schemas;
- PostgreSQL support;
- Elasticsearch or OpenSearch for advanced marketplace search;
- background job processing;
- scheduled backup and restore verification;
- Prometheus metrics and Grafana dashboards;
- OpenTelemetry tracing;
- cloud deployment with managed MySQL, Redis, and object storage;
- rolling or blue-green deployment;
- accessibility and mobile UX audits;
- localisation and multilingual UI support.

These are extensions rather than requirements for the current portfolio version.

---

## Portfolio talking points

This project demonstrates:

- full-stack application design;
- REST API design with Spring Boot;
- React and TypeScript frontend architecture;
- relational data modelling;
- Flyway database migration management;
- role-based authentication and authorisation;
- JWT cookie authentication;
- explicit goods and order state machines;
- soft deletion and role-specific data hiding;
- real-time WebSocket communication;
- Redis-backed online presence;
- multi-tab session tracking;
- Redis Pub/Sub multi-instance event delivery;
- persistent offline notifications;
- MinIO object storage;
- reusable frontend components and validation;
- backend unit and integration testing;
- frontend component and browser testing;
- Docker multi-stage builds;
- Nginx reverse proxying;
- Docker Compose secrets and health checks;
- GitHub Actions CI;
- deployment and operational documentation.

### Example résumé bullets

- Built a full-stack campus marketplace using React, TypeScript, Spring Boot, Spring Security, Spring Data JPA, MySQL, Redis, MinIO, and WebSocket.
- Implemented role-based authentication, goods moderation, collections, delivery addresses, buyer and seller order workflows, real-time chat, and persistent in-app notifications.
- Designed explicit goods and order state transitions to reject invalid business operations while preserving transaction and moderation history.
- Developed Redis-backed online presence, multi-tab WebSocket session tracking, unread synchronisation, and Redis Pub/Sub delivery for real-time events.
- Added backend, integration, frontend, and browser tests using JUnit, Mockito, MockMvc, Testcontainers, Vitest, React Testing Library, and Playwright.
- Containerised the complete application with multi-stage Docker builds, Nginx, Docker Compose secrets, health checks, private service networking, and persistent volumes.
- Created a GitHub Actions pipeline that validates Java tests, TypeScript checks, frontend coverage, Playwright tests, Compose configuration, and Docker builds.

### Interview summary

CampusTrade is a campus second-hand marketplace with separate user and administrator experiences. Users publish goods, manage addresses and orders, communicate in real time, and receive persistent notifications. Administrators moderate listings, manage accounts and content, inspect operational records, and review dashboard metrics.

The most technically challenging parts were:

```text
Designing consistent goods and order lifecycles
Keeping unread and online state correct across multiple tabs
Authenticating WebSocket connections through HttpOnly cookies
Publishing real-time notifications only after transaction commit
Preserving history while still allowing users to hide records
Creating repeatable automated tests and deployment workflows
```

---

## Acknowledgements

- Spring Boot and the Spring ecosystem for backend infrastructure.
- React and Vite for the frontend application.
- MUI for the component library.
- TanStack Query for server-state management.
- Recharts for dashboard visualisation.
- MySQL for relational persistence.
- Redis for real-time state and Pub/Sub.
- MinIO for S3-compatible object storage.
- Testcontainers for realistic integration testing.
- Playwright and Vitest for frontend automation.
- Docker and Nginx for reproducible local deployment.
- GitHub Actions for continuous integration.

---

## Author

**Kaicheng Gan(Lance)**

- GitHub: [Lance-Gan](https://github.com/Lance-Gan)
- Repository: [CampusTrade](https://github.com/Lance-Gan/campus-trade)

