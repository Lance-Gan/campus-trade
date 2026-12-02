# CampusTrade Database

CampusTrade Next uses PostgreSQL. See the [actual Flyway migrations](../../backend/next/src/main/resources/db/migration), [claim and ledger boundaries](../showcase/engineering.md) and [migration and rollback plan](../MIGRATION_PLAN.md). The MySQL schema below belongs to the original release.

## Overview

CampusTrade uses MySQL as the source of truth for durable business data,
including accounts, marketplace content, goods, collections, addresses, orders,
chat history, conversation visibility, and in-app notifications.

Other infrastructure has different responsibilities:

```text
MySQL:
Persistent relational business records.

Redis:
Online presence, active WebSocket sessions, Pub/Sub events, and other
temporary real-time state.

MinIO:
Uploaded image objects. MySQL stores the corresponding object URLs or paths.
```

Database schema changes are managed by Flyway.

Migration directory:

```text
backend/src/main/resources/db/migration
```

The migration files in this directory are the authoritative description of the
schema. JPA entities must remain compatible with the schema, but Hibernate is
configured to validate rather than create or rewrite production tables.

---

## Flyway Rules

Use the following rules for every schema change:

1. Never edit a migration that has already been applied to a shared or
   production database.
2. Create a new migration with the next available version.
3. Use a descriptive filename such as:

   ```text
   V18__add_notification_indexes.sql
   ```

4. Run backend tests so Flyway validation executes against the test database.
5. Back up production data before destructive or high-risk migrations.
6. Do not use `flyway repair` merely to conceal an accidental migration change.
   First determine whether the database history or the local migration file is
   incorrect.

Flyway maintains its own internal table:

```text
flyway_schema_history
```

This is an infrastructure table and is not part of the CampusTrade business
model.

---

## Main Business Tables

| Table | Purpose |
|---|---|
| `sys_user` | Ordinary user accounts and profile data |
| `sys_admin` | Administrator accounts |
| `category` | Goods categories and display ordering |
| `notice` | Public platform notices |
| `banner` | Home-page banner configuration |
| `goods` | Seller listings and goods lifecycle state |
| `goods_view` | One authenticated view record per user and goods pair |
| `collect` | User-to-goods collection records |
| `address` | User delivery addresses |
| `orders` | Buyer and seller orders, lifecycle state, and transaction snapshots |
| `chat_message` | Persistent text and image chat history |
| `chat_conversation_hidden` | Per-user conversation hiding timestamps |
| `notification` | Persistent in-app notifications |

Update this table whenever a new Flyway migration adds or removes a business
table.

The current portfolio version does not use MySQL tables for online presence or
Redis Pub/Sub delivery state. Those values are maintained in Redis.

---

## Entity Relationship Overview

```mermaid
erDiagram
    SYS_USER ||--o{ GOODS : publishes
    CATEGORY ||--o{ GOODS : classifies

    SYS_USER ||--o{ GOODS_VIEW : creates
    GOODS ||--o{ GOODS_VIEW : receives

    SYS_USER ||--o{ COLLECT : creates
    GOODS ||--o{ COLLECT : receives

    SYS_USER ||--o{ ADDRESS : owns

    SYS_USER ||--o{ ORDERS : buys
    SYS_USER ||--o{ ORDERS : sells
    GOODS ||--o{ ORDERS : referenced_by
    ADDRESS o|--o{ ORDERS : selected_for

    SYS_USER ||--o{ CHAT_MESSAGE : sends
    SYS_USER ||--o{ CHAT_MESSAGE : receives
    GOODS o|--o{ CHAT_MESSAGE : contextualises

    SYS_USER ||--o{ CHAT_CONVERSATION_HIDDEN : owns
    SYS_USER ||--o{ CHAT_CONVERSATION_HIDDEN : targets

    SYS_USER ||--o{ NOTIFICATION : receives
    SYS_ADMIN o|--o{ NOTIFICATION : sends
```

### Relationship notes

- A goods listing can have multiple historical orders because cancelled orders
  remain stored and the goods may later be ordered again.
- The service layer allows only one non-cancelled active order for a goods
  listing at a time.
- `chat_message.goods_id` is optional because a conversation does not always
  need goods context.
- `notification.sender_admin_id` is optional. Automatically generated business
  notifications do not require an administrator sender.
- Orders store receiver details as a transaction snapshot in addition to the
  address reference. This keeps the order record meaningful when the user's
  address data later changes.
- `chat_conversation_hidden` references both the user hiding the conversation
  and the other participant. It hides earlier messages only for that user; it
  does not delete the underlying chat messages.

---

## Important Constraints

The exact SQL definitions remain authoritative, but the schema is designed
around these important rules.

### Account identity

```text
sys_user.username:
Unique among ordinary users.

sys_admin.username:
Unique among administrators.
```

User and administrator accounts are stored in separate tables and use separate
authentication flows.

### Goods views

```text
(goods_id, viewer_id):
Unique in goods_view.
```

This supports the current rule that the same authenticated user contributes at
most one recorded view to the same goods listing. A seller viewing their own
listing is excluded by the service layer.

### Collections

```text
(user_id, goods_id):
Unique in collect.
```

A user cannot collect the same goods listing more than once.

### Orders

```text
order_no:
Unique in orders.
```

The database preserves cancelled and completed orders. The service layer
enforces ownership and valid lifecycle transitions.

### Conversation hiding

```text
(user_id, target_user_id, goods_id):
Unique in chat_conversation_hidden.
```

The current conversation-hiding design normalises a conversation without goods
context to a sentinel goods identifier. Confirm the exact sentinel and column
definition in the applied migration before changing this rule.

### Notifications

The notification table is indexed for common inbox operations, including:

```text
recipient user
read status
archive status
creation time
business source
```

These indexes support unread-count queries and recent-inbox ordering.

---

## Core Table Responsibilities

## `sys_user`

Stores ordinary user authentication and profile information, including fields
such as:

```text
username
password hash
nickname
avatar
phone
email
account status
created and updated timestamps
```

Passwords are one-way hashes. Plain-text passwords must never be stored.

## `sys_admin`

Stores administrator credentials, profile information, and account status.

Administrator records are separate from ordinary user records so that
administrator authentication and authorisation can be handled independently.

## `category`

Stores goods categories, status, and sort order.

Categories should normally be disabled rather than physically removed once
they are referenced by goods.

## `notice`

Stores public notices shown by the application.

Notice records support status-based visibility and retain creation and update
timestamps.

## `banner`

Stores banner title, image URL, optional navigation link, status, and sort
order.

The current administrator interface accepts a banner image URL. Goods, avatars,
and chat images use the MinIO upload workflow.

## `goods`

Stores seller listings, including:

```text
seller
category
title
description
price
main image
lifecycle status
view count
seller-hidden flag
created and updated timestamps
```

The lifecycle status and `seller_hidden` serve different purposes:

```text
status:
Represents the business lifecycle.

seller_hidden:
Controls whether the seller still sees a retained historical record.
```

For example, `SOLD` and `ADMIN_REMOVED` can remain unchanged while the seller
hides the record from the seller interface.

## `goods_view`

Records authenticated users who have already contributed a view to a goods
listing.

This table prevents repeated authenticated views from continuously increasing
the view count.

## `collect`

Represents a many-to-many relationship between users and goods.

A collection record is removed when the user uncollects the goods; it is not a
transaction or audit record.

## `address`

Stores user-managed delivery addresses.

The current address model includes fields such as:

```text
full name
phone
address line 1
address line 2
suburb
state
postcode
country
default-address flag
```

## `orders`

Stores buyer and seller identifiers, goods reference, address reference,
financial amount, lifecycle status, receiver snapshot, and role-specific
visibility flags.

Important visibility fields:

```text
buyer_hidden
seller_hidden
```

These fields allow each participant to hide a finished or cancelled record
without deleting it for the other participant or for administrators.

## `chat_message`

Stores persistent chat history, including:

```text
sender
receiver
optional goods context
message type
text content or image URL
read status
creation time
```

MySQL is the source of truth for chat history. WebSocket and Redis provide
real-time delivery but do not replace persistent storage.

## `chat_conversation_hidden`

Stores the timestamp from which a specific conversation was hidden by a
specific user.

Messages created before that timestamp are omitted from that user's normal
conversation view. The other participant and administrators retain the
underlying records.

A later incoming message can make the conversation visible again.

## `notification`

Stores persistent in-app notifications, including:

```text
recipient user
optional sender administrator
notification type
severity
title
content
optional action URL
optional business source
read timestamp
archive timestamp
creation timestamp
```

MySQL persistence ensures that offline users can load notifications after they
sign in again.

---

## Data Retention and Deletion

CampusTrade intentionally distinguishes user-interface deletion from physical
database deletion.

| Business area | Retention mechanism |
|---|---|
| Goods | Lifecycle `status` plus `seller_hidden` |
| Orders | `buyer_hidden` and `seller_hidden` |
| Conversations | Per-user `hidden_at` timestamp |
| Notifications | `archived_at` timestamp |
| Categories, notices, and banners | Status-based disabling or archiving |

### Goods

Seller deletion or hiding removes the record from seller-facing pages according
to the lifecycle rules. Historical `SOLD` and `ADMIN_REMOVED` records can
remain available to administrators.

Goods referenced by orders should not be physically deleted through ordinary
user workflows.

### Orders

Buyers and sellers can independently hide eligible finished or cancelled
records.

One participant hiding a record does not hide it from:

```text
the other participant
administrators
reporting and historical queries
```

### Conversations

Deleting a conversation is implemented as per-user hiding. It does not remove
rows from `chat_message`.

### Notifications

Archiving sets `archived_at`. Normal inbox actions do not physically delete the
notification row.

### Configuration records

Categories, notices, and banners are normally disabled when historical
references or administrative history should be preserved.

---

## Timestamps

Database column names use snake case:

```text
created_at
updated_at
read_at
archived_at
hidden_at
```

Java entities expose corresponding camel-case properties:

```text
createdAt
updatedAt
readAt
archivedAt
hiddenAt
```

Documentation about the database should prefer actual SQL column names.
Documentation about Java entities may use the Java property names.

---

## Schema Verification

List migration files:

```bash
cd ~/Desktop/campus-trade

find backend/src/main/resources/db/migration \
  -maxdepth 1 \
  -type f \
  -name 'V*.sql' \
  -print \
  | sort -V
```

List tables created or changed by migrations:

```bash
grep -RnhE \
  '^[[:space:]]*(CREATE TABLE|ALTER TABLE|CREATE INDEX)' \
  backend/src/main/resources/db/migration
```

Search for the main retention and relationship columns:

```bash
grep -RnhE \
  'seller_hidden|buyer_hidden|chat_conversation_hidden|archived_at|sender_admin_id|goods_view' \
  backend/src/main/resources/db/migration
```

When the local MySQL container is running, inspect the actual schema through
DBeaver or the MySQL client and compare it with the migration directory.

The migration directory and the `flyway_schema_history` table must agree.
A Flyway validation mismatch usually means that an already-applied migration
was renamed or edited.

---

## Backup and Restore

Create a MySQL backup before:

```text
production deployment
high-risk migrations
manual data repair
major version upgrades
volume replacement
```

Follow the production backup and restore procedure in:

```text
docs/deployment/README.md
```

Backups should be tested by restoring them into a separate database. A backup
that has never been restored is not a verified recovery plan.

Do not use:

```bash
docker compose down -v
```

unless the intention is to delete persistent Docker volumes and reset the
environment.
