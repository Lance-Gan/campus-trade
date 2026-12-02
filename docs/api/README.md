# CampusTrade API Reference

CampusTrade Next serves `/api/v2`. Start with the [trade and room contract](next-trade-v2.json), [Want Board](next-want-board-v2.json), [reputation](next-reputation-v2.json), [casework](next-casework.md), [seller reports](next-seller-v2.json), [operations reporting](next-operations-v2.json) and [scoped controls](next-ops-controls-v2.json). The reference below describes the original release.

## Overview

CampusTrade exposes REST APIs under:

```text
/api
```

Authentication is stored in an HttpOnly cookie. Authenticated browser requests
must include credentials so that the browser sends the cookie automatically.

For Axios, this normally means:

```ts
withCredentials: true
```

The WebSocket endpoint is configured separately from the REST controllers:

```text
/ws/chat
```

---

## Standard Response

Successful and failed API responses use a standard envelope:

```json
{
  "code": 200,
  "message": "success",
  "data": {}
}
```

Example business or validation error:

```json
{
  "code": 400,
  "message": "Category name already exists.",
  "data": null
}
```

The HTTP status and the envelope `code` should describe the same outcome.

---

## Common HTTP Status Codes

| Status | Meaning |
|---|---|
| `200` | Request completed successfully |
| `400` | Validation failure, invalid state transition, or business-rule failure |
| `401` | Authentication failed, the cookie is missing or invalid, or the account is disabled |
| `403` | The authenticated account does not have the required role or permission |
| `404` | The requested route or resource was not found |
| `500` | Unexpected server error |

> Some current service-layer “not found” cases may still be returned as `400`
> when they are represented by `IllegalArgumentException`. Keep this table
> aligned with `GlobalExceptionHandler`.

---

# Authentication

Base path:

```text
/api/auth
```

| Method | Endpoint | Access | Description |
|---|---|---|---|
| `POST` | `/api/auth/user/register` | Public | Register a user |
| `POST` | `/api/auth/user/login` | Public | Sign in as a user |
| `POST` | `/api/auth/admin/login` | Public | Sign in as an administrator |
| `GET` | `/api/auth/me` | Authenticated | Return the current account |
| `POST` | `/api/auth/logout` | Authenticated | Clear the authentication cookie |

## User registration request

```json
{
  "username": "student01",
  "password": "replace-with-password",
  "nickname": "Student One"
}
```

The exact validation limits are defined by the request DTOs.

---

# Public Content

## Categories

| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/api/categories` | Public | List active categories |

## Notices

| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/api/notices` | Public | List active notices |
| `GET` | `/api/notices/{id}` | Public | Get notice details |

## Banners

| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/api/banners` | Public | List active banners |

---

# Goods

Base path:

```text
/api/goods
```

| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/api/goods` | Public | Search and filter publicly available goods |
| `GET` | `/api/goods/latest` | Public | List latest publicly available goods |
| `GET` | `/api/goods/{id}` | Public | Get public goods details |
| `GET` | `/api/goods/my` | User | List the current seller's visible goods records |
| `GET` | `/api/goods/my/{id}` | User | Get seller-owned goods details |
| `POST` | `/api/goods` | User | Publish goods and enter the moderation flow |
| `PUT` | `/api/goods/{id}` | User | Edit seller-owned goods |
| `PUT` | `/api/goods/{id}/off-shelf` | User | Take an eligible listing off shelf |
| `PUT` | `/api/goods/{id}/relist` | User | Relist eligible goods and return them to moderation |
| `DELETE` | `/api/goods/{id}` | User | Delete or hide seller-owned goods according to lifecycle rules |

There is no separate `/resubmit` controller mapping. Editing or relisting is
responsible for returning eligible goods to the required moderation state.

---

# Collections

Base path:

```text
/api/collects
```

| Method | Endpoint | Access | Description |
|---|---|---|---|
| `POST` | `/api/collects/{goodsId}` | User | Collect goods |
| `DELETE` | `/api/collects/{goodsId}` | User | Remove goods from collections |
| `GET` | `/api/collects/check/{goodsId}` | User | Check whether the current user collected the goods |
| `GET` | `/api/collects/my` | User | List the current user's collections |
| `GET` | `/api/admin/collects` | Admin | List platform collection records |

---

# Addresses

Base path:

```text
/api/addresses
```

| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/api/addresses/my` | User | List the current user's addresses |
| `POST` | `/api/addresses` | User | Create an address |
| `PUT` | `/api/addresses/{id}` | User | Update an address |
| `DELETE` | `/api/addresses/{id}` | User | Delete an address |
| `PUT` | `/api/addresses/{id}/default` | User | Set an address as the default |
| `GET` | `/api/admin/addresses` | Admin | List platform address records |

---

# Orders

Base path:

```text
/api/orders
```

| Method | Endpoint | Access | Description |
|---|---|---|---|
| `POST` | `/api/orders` | User | Create an order for available goods |
| `GET` | `/api/orders/buy` | User | List orders where the current user is the buyer |
| `GET` | `/api/orders/sell` | User | List orders where the current user is the seller |
| `GET` | `/api/orders/{id}` | Buyer or seller | Get order details and the stored transaction snapshot |
| `PUT` | `/api/orders/{id}/seller-confirm` | Seller | Confirm the order |
| `PUT` | `/api/orders/{id}/seller-deliver` | Seller | Confirm delivery |
| `PUT` | `/api/orders/{id}/buyer-receive` | Buyer | Confirm receipt and finish the order |
| `PUT` | `/api/orders/{id}/cancel` | Buyer or seller | Cancel an eligible order |
| `DELETE` | `/api/orders/{id}` | Buyer or seller | Hide the current role's finished or cancelled order record |
| `GET` | `/api/admin/orders` | Admin | List platform orders |
| `GET` | `/api/admin/orders/{id}` | Admin | Get administrator order details |

The backend service layer validates role ownership and allowed state
transitions. Calling an endpoint does not guarantee that every order state is
eligible for that operation.

---

# Chat

Base path:

```text
/api/chat
```

| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/api/chat/sessions` | User | List the current user's conversations |
| `GET` | `/api/chat/history/{targetUserId}` | User | Load conversation history with another user |
| `POST` | `/api/chat/messages` | User | Persist and send a chat message |
| `GET` | `/api/chat/unread/count` | User | Return the total unread chat-message count |
| `PUT` | `/api/chat/read/{targetUserId}` | User | Mark eligible messages from the target user as read |
| `GET` | `/api/chat/context` | User | Load initial recipient and goods context |
| `DELETE` | `/api/chat/conversations` | User | Hide a conversation for the current user |
| `GET` | `/api/admin/chats/messages` | Admin | List chat messages for administrator review |

The history, read, context, and conversation-hide endpoints may also use query
parameters such as a goods identifier. Their exact parameter names and
required/optional rules should be copied from the controller method
signatures, because annotation-only mapping output does not include them.

## Real-time WebSocket endpoint

```text
/ws/chat
```

Typical real-time events include:

```text
CHAT_MESSAGE
MESSAGE_READ
PRESENCE_CHANGED
NOTIFICATION_CREATED
NOTIFICATION_UPDATED
```

The WebSocket endpoint is configured outside the REST controller mappings.

---

# Notifications

Base path:

```text
/api/notifications
```

| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/api/notifications` | User | List notifications in the current user's inbox |
| `GET` | `/api/notifications/unread-count` | User | Return the unread notification count |
| `POST` | `/api/notifications/{id}/read` | User | Mark a notification as read |
| `POST` | `/api/notifications/{id}/unread` | User | Mark a notification as unread |
| `POST` | `/api/notifications/read-all` | User | Mark all current notifications as read |
| `DELETE` | `/api/notifications/{id}` | User | Archive a notification |
| `POST` | `/api/admin/notifications` | Admin | Send an administrator-created in-app message |

The notification list endpoint may support filter or pagination query
parameters. Copy those details from the full controller method signature when
documenting request examples.

---

# User Account

Base path:

```text
/api/users
```

| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/api/users/me` | User | Get the current user's profile |
| `PUT` | `/api/users/me` | User | Update the current user's profile |
| `PUT` | `/api/users/me/avatar` | User | Update the current user's avatar URL |
| `PUT` | `/api/users/me/password` | User | Change the current user's password |

---

# Administrator APIs

Administrator APIs are grouped under:

```text
/api/admin/**
```

They require an authenticated administrator account.

## Dashboard

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/admin/dashboard/summary` | Return summary metrics |
| `GET` | `/api/admin/dashboard/goods-status` | Return goods-status distribution |
| `GET` | `/api/admin/dashboard/order-status` | Return order-status distribution |
| `GET` | `/api/admin/dashboard/category-goods` | Return goods distribution by category |
| `GET` | `/api/admin/dashboard/recent-activities` | Return recent platform activities |

## Users

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/admin/users` | List user accounts |
| `PUT` | `/api/admin/users/{id}/status` | Enable or disable a user account |

## Administrator Accounts

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/admin/accounts` | List administrator accounts |
| `POST` | `/api/admin/accounts` | Create an administrator account |
| `PUT` | `/api/admin/accounts/{id}/status` | Enable or disable an administrator account |

## Categories

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/admin/categories` | List categories |
| `GET` | `/api/admin/categories/{id}` | Get category details |
| `POST` | `/api/admin/categories` | Create a category |
| `PUT` | `/api/admin/categories/{id}` | Update a category |
| `DELETE` | `/api/admin/categories/{id}` | Disable or remove a category according to service rules |

## Notices

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/admin/notices` | List notices |
| `GET` | `/api/admin/notices/{id}` | Get notice details |
| `POST` | `/api/admin/notices` | Create a notice |
| `PUT` | `/api/admin/notices/{id}` | Update a notice |
| `DELETE` | `/api/admin/notices/{id}` | Disable or remove a notice according to service rules |

## Banners

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/admin/banners` | List banners |
| `GET` | `/api/admin/banners/{id}` | Get banner details |
| `POST` | `/api/admin/banners` | Create a banner |
| `PUT` | `/api/admin/banners/{id}` | Update a banner |
| `DELETE` | `/api/admin/banners/{id}` | Disable or remove a banner according to service rules |

## Goods Moderation

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/admin/goods` | List and search platform goods |
| `GET` | `/api/admin/goods/{id}` | Get administrator goods details |
| `PUT` | `/api/admin/goods/{id}/status` | Change goods moderation or lifecycle status |

## Collections

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/admin/collects` | List collection records |

## Addresses

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/admin/addresses` | List address records |

## Orders

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/admin/orders` | List platform orders |
| `GET` | `/api/admin/orders/{id}` | Get administrator order details |

## Chat Logs

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/admin/chats/messages` | List chat messages |

## Administrator Notifications

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/admin/notifications` | Send an in-app message to a user |

---

# File Upload

Controller base path:

```text
/api/file
```

The project uses an authenticated multipart upload endpoint:

```text
POST /api/file/upload
Content-Type: multipart/form-data
```

Typical logical folders include:

```text
avatars
goods
chat
```

Banner management currently accepts an image URL rather than using the same
direct upload workflow.

The uploaded controller-mapping output shows a multiline `@PostMapping(...)`,
so it does not display the nested path and multipart options on one line.
Before publishing request-field examples, copy the exact parameter names from:

```text
backend/src/main/java/com/campus/trade/controller/FileController.java
```

Do not document a `folder`, `file`, or other multipart field name until it has
been confirmed from the method signature.

---

# Query Parameters and Request Bodies

The controller-mapping output confirms HTTP methods and endpoint paths, but it
does not show:

```text
@RequestParam names
@RequestBody DTO fields
default values
required versus optional parameters
validation constraints
pagination parameters
```

For complete request examples, inspect each controller method signature and its
request DTO. Keep the Bruno collection aligned with those definitions.

---

# Bruno Collection

The `bruno` directory contains reproducible API requests.

Do not commit real production credentials, authentication cookies, tokens, or
personal data in Bruno environment files.

Recommended environments:

```text
Local
Production Example
```

Recommended local variable:

```text
baseUrl=http://localhost:8080
```

The production example must contain placeholders rather than credentials.

Because authentication uses an HttpOnly cookie, Bruno requests should preserve
the cookie returned by the login endpoint rather than manually copying a JWT
into an exposed environment variable.

---

# Updating This Document

Whenever a controller mapping changes:

1. Update the matching Bruno request.
2. Update this API reference.
3. Update affected frontend API functions.
4. Run backend tests.
5. Run frontend lint, type checks, unit tests, and browser tests.
6. Run the GitHub Actions workflow.
