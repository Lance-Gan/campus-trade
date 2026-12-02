# CampusTrade Architecture

For CampusTrade Next, see the [system, transaction, recovery and trust diagrams](../showcase/engineering.md). The architecture below describes the original release.

## Overview

CampusTrade uses a frontend-backend separation architecture.

In production, the React application is compiled into static files and served
by Nginx. The Spring Boot application provides both REST API endpoints and the
WebSocket gateway.

```mermaid
flowchart TB
    User[User Browser]
    Admin[Administrator Browser]

    subgraph Web[Web Layer]
        Nginx[Nginx Reverse Proxy and Static Hosting]
        React[React SPA Static Files]
    end

    subgraph Application[Spring Boot Application]
        REST[REST API]
        WS[WebSocket Gateway]
        Events[Transactional Event Handling]
    end

    subgraph Data[Data Services]
        MySQL[(MySQL)]
        Redis[(Redis)]
        MinIO[(MinIO Object Storage)]
    end

    User --> Nginx
    Admin --> Nginx

    Nginx --> React
    Nginx -->|/api/**| REST
    Nginx -->|/ws/**| WS
    Nginx -->|/actuator/health| REST
    Nginx -->|/files/**| MinIO

    REST --> MySQL
    REST --> Redis
    REST --> MinIO
    REST --> Events

    WS --> MySQL
    WS --> Redis

    Events --> Redis
    Redis --> WS
```

The `REST`, `WebSocket Gateway`, and transactional event components shown
above are parts of the same Spring Boot application rather than separate
deployed backend services.

---

## Request Routing

Production requests enter through Nginx.

```text
/                  → React SPA static files
/api/**            → Spring Boot REST API
/ws/**             → Spring Boot WebSocket endpoint
/actuator/health   → Spring Boot health endpoint
/files/**          → MinIO object storage
/healthz           → Nginx health endpoint
```

The production proxy does not expose every Spring Boot Actuator endpoint.
Only the health endpoint required by the deployment is proxied through Nginx.

---

## Frontend Data Flow

```text
React page or component
        ↓
TanStack Query query or mutation
        ↓
Axios HTTP client with cookie credentials
        ↓
Spring Boot controller
        ↓
Service business rules
        ↓
Spring Data JPA repository
        ↓
MySQL / Redis / MinIO
```

TanStack Query manages server-state caching, invalidation, loading states, and
mutations. Axios sends the HttpOnly authentication cookie automatically through
credential-enabled requests.

---

## Authentication Flow

```mermaid
sequenceDiagram
    participant Browser
    participant Backend as Spring Boot
    participant MySQL

    Browser->>Backend: POST login credentials
    Backend->>MySQL: Load user or administrator
    MySQL-->>Backend: Account and password hash
    Backend->>Backend: Verify password and account status
    Backend-->>Browser: Set HttpOnly JWT cookie

    Browser->>Backend: Authenticated REST request with cookie
    Backend->>Backend: Validate JWT
    Backend->>MySQL: Check current account status
    MySQL-->>Backend: Active or disabled account
    Backend-->>Browser: API response
```

The JWT is stored in an HttpOnly cookie rather than browser-accessible storage.

For WebSocket connections, the browser sends the same cookie during the
handshake. The backend validates both the JWT and the current account status
before accepting the connection.

Disabled users are rejected by both REST authentication and WebSocket
authentication.

---

## Goods Lifecycle

```mermaid
stateDiagram-v2
    [*] --> PENDING: Seller publishes

    PENDING --> ON_SALE: Administrator approves
    PENDING --> REJECTED: Administrator rejects
    PENDING --> DELETED: Seller deletes

    REJECTED --> PENDING: Seller edits and resubmits
    REJECTED --> DELETED: Seller deletes

    ON_SALE --> PENDING: Seller edits and resubmits
    ON_SALE --> RESERVED: Buyer creates order
    ON_SALE --> OFF_SHELF: Seller takes listing down
    ON_SALE --> ADMIN_REMOVED: Administrator removes listing
    ON_SALE --> DELETED: Seller deletes

    RESERVED --> SOLD: Seller confirms order
    RESERVED --> ON_SALE: Order cancelled before confirmation

    OFF_SHELF --> PENDING: Seller relists
    OFF_SHELF --> DELETED: Seller deletes

    SOLD --> [*]
    ADMIN_REMOVED --> [*]
    DELETED --> [*]
```

### Goods states

| State | Meaning | Publicly visible | Seller can relist |
|---|---|---:|---:|
| `PENDING` | Waiting for administrator moderation | No | Not required |
| `ON_SALE` | Approved and available for purchase | Yes | No |
| `RESERVED` | A buyer created an order, but the seller has not confirmed | No | No |
| `SOLD` | The seller confirmed the order | No | No |
| `OFF_SHELF` | The seller voluntarily removed the listing | No | Yes |
| `REJECTED` | The administrator rejected the listing | No | Yes, after editing |
| `ADMIN_REMOVED` | The platform removed the listing | No | No |
| `DELETED` | The seller deleted and hid the listing | No | No |

Editing an active listing sends it back to `PENDING` so that the changed
content can be moderated again.

For `SOLD`, `RESERVED`, and `ADMIN_REMOVED` goods, a seller may hide the
record from the seller interface without changing the underlying business
state. Administrators retain access to the historical record.

---

## Order Lifecycle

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

### Order and goods state relationship

| Order state | Goods state | Buyer action | Seller action |
|---|---|---|---|
| `WAIT_SELLER_CONFIRM` | `RESERVED` | Cancel | Confirm or cancel |
| `WAIT_DELIVERY` | `SOLD` | Wait | Confirm delivery or cancel |
| `WAIT_RECEIVE` | `SOLD` | Confirm receipt | Wait |
| `FINISHED` | `SOLD` | Hide record | Hide record |
| `CANCELLED` | Usually restored to `ON_SALE` | Hide record | Hide record |

The exact cancellation behaviour depends on the current order stage.

When a buyer or seller hides a finished or cancelled order, only that user's
view is affected. The other party and administrators retain access to the
order record.

Invalid state transitions are rejected by the backend service layer.

---

## Real-Time Messaging

Chat messages are persisted in MySQL before being delivered through the
real-time channel.

```mermaid
sequenceDiagram
    participant Sender
    participant AppA as Spring Boot Instance A
    participant MySQL
    participant Redis
    participant AppB as Spring Boot Instance B
    participant Receiver

    Sender->>AppA: WebSocket chat message
    AppA->>AppA: Validate authenticated account
    AppA->>MySQL: Persist chat message
    MySQL-->>AppA: Message saved
    AppA->>Redis: Publish chat event
    Redis-->>AppA: Deliver to local subscriber
    Redis-->>AppB: Deliver to other instance subscribers
    AppB-->>Receiver: WebSocket message event

    Receiver->>AppB: Mark conversation as read
    AppB->>MySQL: Update message read status
    AppB->>Redis: Publish MESSAGE_READ event
    Redis-->>AppA: Deliver read event
    AppA-->>Sender: WebSocket read-status update
```

Redis Pub/Sub allows an event created on one Spring Boot instance to reach a
user whose WebSocket connection belongs to another instance.

MySQL remains the source of truth. Redis and WebSocket provide real-time
delivery but are not the permanent message store.

---

## Online Presence

Each browser tab receives its own WebSocket session identifier.

```text
User opens tab A
→ Redis stores session A

User opens tab B
→ Redis stores session B

User closes tab A
→ Only session A is removed

Session B remains
→ User is still online

All sessions disappear or expire
→ User becomes offline
```

This prevents one closed browser tab from incorrectly marking a user offline
while another tab is still connected.

---

## Notification Delivery

Business notifications are stored in MySQL so that offline users do not lose
them.

```mermaid
sequenceDiagram
    participant Service
    participant MySQL
    participant EventPublisher
    participant AfterCommit as AFTER_COMMIT Listener
    participant Redis
    participant WebSocket
    participant Browser

    Service->>MySQL: Save business changes and notification
    Service->>EventPublisher: Publish domain event inside transaction
    MySQL-->>Service: Transaction commits successfully
    EventPublisher->>AfterCommit: Handle event after commit
    AfterCommit->>Redis: Publish notification event
    Redis->>WebSocket: Deliver event to active application instances
    WebSocket->>Browser: NOTIFICATION_CREATED event
    Browser->>Browser: Refresh inbox and unread badge
```

The important ordering is:

```text
Business operation
        ↓
Save business changes and notification
        ↓
Publish a domain event inside the transaction
        ↓
Database transaction commits successfully
        ↓
AFTER_COMMIT listener handles the event
        ↓
Redis Pub/Sub distributes the event
        ↓
WebSocket pushes it to active browser sessions
```

If a user is offline or real-time delivery temporarily fails, the notification
row remains in MySQL and is loaded when the user opens the inbox later.

---

## Object Storage

MinIO stores uploaded files such as:

```text
Goods images
User avatars
Chat images
```

The browser accesses configured public files through:

```text
/files/**
```

which Nginx proxies to MinIO.

Banner management currently accepts an image URL rather than using the same
direct file-upload workflow.

The current portfolio deployment uses publicly downloadable objects. A public
production system should instead use private buckets and time-limited signed
URLs where appropriate.

---

## Production Container Startup

```mermaid
flowchart TD
    MySQL[MySQL becomes healthy]
    Redis[Redis becomes healthy]
    MinIO[MinIO container starts]

    MinIO --> Init[MinIO init retries until MinIO is ready]
    Init --> Backend[Spring Boot starts]

    MySQL --> Backend
    Redis --> Backend

    Backend --> Frontend[Nginx and React start]
```

The one-time `minio-init` container retries until the MinIO API is ready,
creates the required bucket when necessary, configures the current access
policy, and exits successfully.

---

## Production Networks

The production Docker Compose stack keeps application dependencies on private
container networks.

The following services are not published directly to the host:

```text
MySQL database port
Redis port
MinIO API port
Spring Boot application port
```

Host access is limited to:

```text
Nginx application port
Locally bound MinIO management console
```

With the default local production configuration, these are bound to the
loopback interface rather than all network interfaces.

External traffic therefore enters through Nginx, while Spring Boot connects to
MySQL, Redis, and MinIO over Docker's internal network.

---

## Persistence

Docker named volumes preserve service data across ordinary container restarts.

```text
MySQL volume
Redis volume
MinIO volume
```

Stopping and recreating containers without deleting volumes preserves stored
data.

Commands that remove volumes should be used only when intentionally resetting
the environment.

---

## Security Boundaries

The current architecture includes:

- one-way password hashing;
- JWT authentication through an HttpOnly cookie;
- current-account checks for REST and WebSocket access;
- role-based user and administrator authorisation;
- private production service networking;
- Docker Compose secrets for production credentials;
- restricted Actuator exposure;
- input validation and centralised exception handling.

CampusTrade is a portfolio and educational project rather than a commercial
production service. Before public deployment, it would still require measures
such as:

- HTTPS and secure-cookie enforcement;
- stronger CSRF protection;
- rate limiting;
- private object-storage access;
- administrator audit logs;
- centralised logging, metrics, and alerting;
- an independent security review.