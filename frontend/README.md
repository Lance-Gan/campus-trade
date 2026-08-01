# CampusTrade Frontend

React and TypeScript frontend for CampusTrade, a full-stack campus second-hand
marketplace.

The frontend provides:

- public marketplace pages;
- user authentication interfaces;
- seller goods management;
- collections;
- address management;
- purchases and sales;
- real-time chat;
- in-app notifications;
- profile and security pages;
- administrator management pages;
- dashboard charts;
- responsive layouts.

---

## Technology Stack

```text
React
TypeScript
Vite
React Router
TanStack Query
Axios
MUI
React Hook Form
Zod
Recharts
Vitest
jsdom
React Testing Library
Playwright
ESLint
Nginx
```

---

## Project Structure

```text
frontend
├── src
│   ├── api
│   ├── assets
│   ├── components
│   ├── hooks
│   ├── layouts
│   ├── pages
│   │   ├── admin
│   │   ├── common
│   │   └── user
│   ├── schemas
│   ├── utils
│   ├── App.tsx
│   └── main.tsx
│
├── tests
│   ├── unit
│   │   ├── api
│   │   ├── components
│   │   ├── schemas
│   │   ├── utils
│   │   ├── setup.ts
│   │   └── test-utils.tsx
│   └── e2e
│       ├── helpers
│       ├── mobile.spec.ts
│       └── public-pages.spec.ts
│
├── nginx
│   └── default.conf
├── Dockerfile
├── package.json
├── package-lock.json
├── playwright.config.ts
├── vite.config.ts
├── vitest.config.ts
├── tsconfig.app.json
├── tsconfig.test.json
└── README.md
```

---

## Requirements

Install:

```text
Node.js 22
npm
```

Check versions:

```bash
node -v
npm -v
```

The CI workflow uses Node.js 22.

---

## Install Dependencies

Enter the frontend directory:

```bash
cd frontend
```

Install the exact dependency versions from `package-lock.json`:

```bash
npm ci
```

For normal dependency development, commit both:

```text
package.json
package-lock.json
```

---

## Run Locally

Start the Vite development server:

```bash
npm run dev
```

Default development URL:

```text
http://localhost:5173
```

The backend and development infrastructure should also be running for full
application functionality.

From the repository root, start the local infrastructure:

```bash
docker compose up -d
```

The Spring Boot backend normally runs at:

```text
http://localhost:8080
```

Development API routing is configured in:

```text
vite.config.ts
```

---

## Authentication

CampusTrade stores authentication in an HttpOnly cookie.

Frontend requests must include credentials so the browser sends the cookie.

The shared Axios client is responsible for credential-enabled requests.

The JWT is not expected to be read directly by frontend JavaScript.

Route guards protect:

```text
Authenticated user pages
Administrator pages
```

Backend authorisation remains authoritative even when the frontend hides or
disables an action.

---

## Server State

TanStack Query manages server state, including:

```text
API loading states
Caching
Refetching
Mutation state
Query invalidation
Error state
```

Query caches are invalidated after operations such as:

```text
Goods updates
Order transitions
Chat read actions
Notification updates
Profile updates
Administrator moderation
```

---

## Real-Time Communication

The frontend uses a global WebSocket connection for:

```text
Chat messages
Message-read events
Presence changes
Notification events
Unread badge updates
```

The browser sends the authentication cookie during the WebSocket handshake.

Redis Pub/Sub on the backend allows events to reach users connected to
different application instances.

---

## Available Scripts

Display all scripts defined in `package.json`:

```bash
npm run
```

The commands below must remain aligned with the actual scripts.

### Development server

```bash
npm run dev
```

### ESLint

```bash
npm run lint
```

### TypeScript checks

```bash
npm run test:typecheck
```

### Unit and component tests

```bash
npm run test:unit
```

### Coverage

```bash
npm run test:coverage
```

Coverage output:

```text
coverage/
```

### Production build

```bash
npm run build
```

Generated production files:

```text
dist/
```

### Playwright browser tests

Install Chromium when required:

```bash
npx playwright install chromium
```

Run:

```bash
npm run test:e2e
```

Generated reports may include:

```text
playwright-report/
test-results/
```

### Complete frontend suite

```bash
npm run test:all
```

The exact tasks executed by `test:all` are defined in `package.json`.

---

## Test Structure

```text
tests
├── unit
│   ├── api
│   ├── components
│   ├── schemas
│   ├── utils
│   ├── setup.ts
│   └── test-utils.tsx
└── e2e
    ├── helpers
    ├── mobile.spec.ts
    └── public-pages.spec.ts
```

Vitest configuration:

```text
vitest.config.ts
```

Playwright configuration:

```text
playwright.config.ts
```

Test-specific TypeScript configuration:

```text
tsconfig.test.json
```

See the full testing guide:

```text
../docs/testing/README.md
```

---

## Production Build

Build the React application:

```bash
npm run build
```

The output in:

```text
dist/
```

is static content.

In production, the React files are served by Nginx.

Nginx also proxies:

```text
/api/**             → Spring Boot REST API
/ws/**              → Spring Boot WebSocket
/actuator/health    → Spring Boot health endpoint
/files/**           → MinIO object storage
/healthz            → Nginx health endpoint
```

The Nginx configuration is stored in:

```text
nginx/default.conf
```

---

## Docker Image

Build the frontend image from the repository root:

```bash
docker build \
  --tag campus-trade-frontend:local \
  ./frontend
```

The Dockerfile uses a multi-stage build:

```text
Node.js build stage
        ↓
Vite production build
        ↓
Nginx runtime stage
```

---

## Environment Configuration

Frontend environment variables intended for browser code must use the Vite
prefix:

```text
VITE_
```

Do not place secrets in Vite environment variables.

Anything included in a frontend build can be inspected by users in the browser.

Safe frontend configuration may include:

```text
Public API base path
Public WebSocket path
Public application metadata
```

Unsafe frontend configuration includes:

```text
Database passwords
JWT signing secrets
Redis passwords
MinIO secret keys
Private administrator credentials
```

---

## Generated Files

These generated directories should not normally be committed:

```text
node_modules/
dist/
coverage/
playwright-report/
test-results/
```

Confirm that they are excluded through `.gitignore`.

---

## Code Quality

Before pushing a significant frontend change, run:

```bash
npm run lint
npm run test:typecheck
npm run test:coverage
npm run build
npm run test:e2e
```

Or run the combined script when available:

```bash
npm run test:all
```

GitHub Actions performs clean-environment verification after the code is
pushed.

---

## Troubleshooting

### Port 5173 is already in use

Stop the existing Vite process or start on another port:

```bash
npm run dev -- --port 5174
```

### API requests fail

Check:

```text
Spring Boot is running
Vite proxy configuration is correct
Axios sends credentials
CORS allows the development origin
The authentication cookie is present
```

### WebSocket does not connect

Check:

```text
The backend is running
The WebSocket path matches the backend configuration
The browser sends the authentication cookie
The account is active
The allowed Origin configuration includes the frontend
```

### Playwright browser is missing

```bash
npx playwright install chromium
```

### ESLint scans generated coverage files

Ensure the ESLint flat configuration ignores:

```text
coverage/**
dist/**
```

---

## Useful Commands

Install:

```bash
npm ci
```

Run:

```bash
npm run dev
```

Check:

```bash
npm run lint
npm run test:typecheck
```

Test:

```bash
npm run test:unit
npm run test:coverage
npm run test:e2e
```

Build:

```bash
npm run build
```

Complete suite:

```bash
npm run test:all
```