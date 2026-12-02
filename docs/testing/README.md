# CampusTrade Testing

CampusTrade Next has a [real-stack CI matrix](../../.github/workflows/next.yml), [measured acceptance results](../evidence/t12-5/README.md#acceptance-receipt) and a [release test plan](../TEST_PLAN.md). The commands and test suites below cover the original release.

CampusTrade includes backend unit and integration tests, frontend unit and
component tests, and Playwright browser tests.

The automated test suite is also executed by GitHub Actions whenever the
configured workflow is triggered.

---

## Test Structure

```text
campus-trade
├── backend
│   └── src
│       └── test
│           ├── java
│           │   └── com/campus/trade
│           │       ├── integration
│           │       └── service
│           └── resources
│               └── application-test.yml
│
├── frontend
│   └── tests
│       ├── unit
│       │   ├── api
│       │   ├── components
│       │   ├── schemas
│       │   ├── utils
│       │   ├── setup.ts
│       │   └── test-utils.tsx
│       └── e2e
│           ├── helpers
│           ├── mobile.spec.ts
│           └── public-pages.spec.ts
│
└── .github
    └── workflows
        └── ci.yml
```

---

# Backend Tests

The backend test suite uses:

```text
JUnit
Mockito
MockMvc
Spring Boot Test
Spring Security Test
Testcontainers
MySQL
Redis
Flyway
```

## Requirements

Before running the complete backend test suite, ensure that:

```text
Java 21 is available
Docker Desktop is running
The Maven Wrapper is executable
```

Check Java:

```bash
java -version
```

Check Maven Wrapper:

```bash
cd backend
./mvnw -version
```

Check Docker:

```bash
docker version
```

Testcontainers requires Docker because the integration tests start temporary
MySQL and Redis containers.

---

## Run All Backend Tests

From the repository root:

```bash
cd backend
./mvnw -B -ntp clean test
```

Command options:

```text
-B:
Runs Maven in batch mode.

-ntp:
Disables transfer-progress output.

clean:
Removes previous build output.

test:
Compiles and runs the backend test suite.
```

A successful run ends with:

```text
BUILD SUCCESS
```

---

## Backend Test Coverage

The backend test suite covers areas including:

- service unit tests;
- Mockito-based business-rule tests;
- Spring application context loading;
- MockMvc authentication and authorisation tests;
- Testcontainers MySQL integration;
- Testcontainers Redis integration;
- Flyway migration validation;
- user registration and login;
- invalid login handling;
- disabled-account checks;
- administrator API security;
- order lifecycle transitions;
- goods and order state relationships;
- chat persistence and read behaviour;
- in-app notification behaviour;
- Actuator health endpoints.

The exact test classes are located under:

```text
backend/src/test/java
```

---

## Run a Specific Backend Test Class

Example:

```bash
cd backend

./mvnw \
  -Dtest=AccountStatusServiceTest \
  test
```

Run the integration test class:

```bash
./mvnw \
  -Dtest=CampusTradeApplicationIntegrationTest \
  test
```

---

## Backend Test Reports

Maven Surefire reports are generated in:

```text
backend/target/surefire-reports/
```

Inspect the directory:

```bash
find backend/target/surefire-reports \
  -maxdepth 1 \
  -type f \
  -print
```

A Failsafe report directory is generated only when the Maven Failsafe Plugin is
configured and integration tests are executed through the integration-test and
verify phases:

```text
backend/target/failsafe-reports/
```

Do not assume this directory exists unless the current `pom.xml` configures the
Failsafe Plugin.

---

## Backend Test Database

Integration tests do not use the normal development database.

Testcontainers starts temporary services for the test run:

```text
Temporary MySQL container
Temporary Redis container
```

Flyway applies the real migration files to the temporary MySQL database.

After the test run finishes, the temporary containers and test data are
removed.

The test profile is configured in:

```text
backend/src/test/resources/application-test.yml
```

---

# Frontend Tests

The frontend test suite uses:

```text
ESLint
TypeScript
Vitest
jsdom
React Testing Library
Playwright
Chromium
```

---

## Install Frontend Dependencies

From the repository root:

```bash
cd frontend
npm ci
```

`npm ci` installs the exact dependency versions recorded in:

```text
frontend/package-lock.json
```

It is preferred for CI and clean-environment verification.

For normal local development, dependencies do not need to be reinstalled before
every test run.

---

## List Available Frontend Scripts

The authoritative list of frontend commands is stored in:

```text
frontend/package.json
```

Display the available scripts:

```bash
cd frontend
npm run
```

The documented commands below must remain aligned with `package.json`.

---

## Run ESLint

```bash
npm run lint
```

ESLint checks for:

- invalid React Hooks usage;
- unused imports and variables;
- TypeScript-related lint problems;
- inconsistent or unsafe code patterns;
- project-specific lint rules.

Generated directories such as `coverage` and `dist` must be excluded from
ESLint.

---

## Run TypeScript Checks

```bash
npm run test:typecheck
```

This checks the TypeScript types used by the application and test files without
emitting production files.

---

## Run Unit and Component Tests

```bash
npm run test:unit
```

Vitest unit tests are stored under:

```text
frontend/tests/unit
```

They include tests for areas such as:

- API result handling;
- formatting utilities;
- status utilities;
- search utilities;
- Zod form schemas;
- confirmation dialogs;
- search components;
- route guards;
- status components;
- dashboard components.

---

## Run Tests with Coverage

```bash
npm run test:coverage
```

Coverage output is generated in:

```text
frontend/coverage/
```

The HTML report can normally be opened from:

```text
frontend/coverage/index.html
```

Coverage reports include metrics such as:

```text
Statements
Branches
Functions
Lines
```

Coverage is a guide for finding untested code. A high percentage does not by
itself prove that all business rules are correct.

---

## Run the Production Build

```bash
npm run build
```

A successful production build generates:

```text
frontend/dist/
```

This step verifies that:

- TypeScript application code compiles;
- Vite can bundle the application;
- production imports resolve correctly;
- the React application can be prepared for Nginx hosting.

---

## Run Playwright Browser Tests

Install the Chromium browser when required:

```bash
npx playwright install chromium
```

On Linux or CI environments, install browser system dependencies as well:

```bash
npx playwright install chromium --with-deps
```

Run the browser tests:

```bash
npm run test:e2e
```

Playwright tests are stored under:

```text
frontend/tests/e2e
```

The browser suite checks public pages and responsive behaviour using a real
Chromium browser.

---

## Playwright Reports

Playwright may generate:

```text
frontend/playwright-report/
frontend/test-results/
```

Depending on the Playwright configuration, these directories may contain:

- HTML reports;
- screenshots;
- videos;
- traces;
- error context;
- failed-test artifacts.

Open the most recent Playwright report with:

```bash
npx playwright show-report
```

---

## Run the Complete Frontend Suite

```bash
npm run test:all
```

The exact tasks included in this command are defined in:

```text
frontend/package.json
```

Before documenting the contents of `test:all`, inspect its current script
definition.

---

# Local Full Test Run

Run the complete backend suite:

```bash
cd backend
./mvnw -B -ntp clean test
```

Then run the complete frontend suite:

```bash
cd ../frontend
npm ci
npm run test:all
```

Run the production frontend build separately when it is not already part of
`test:all`:

```bash
npm run build
```

---

# Continuous Integration

GitHub Actions automatically runs the project checks defined in:

```text
.github/workflows/ci.yml
```

The workflow contains these jobs:

```text
Backend Tests
Frontend Checks
Playwright E2E
Production Compose Validation
Docker Build Validation
CI Success
```

## Backend Tests

Runs:

```bash
./mvnw -B -ntp clean test
```

## Frontend Checks

Runs:

```bash
npm ci
npm run lint
npm run test:typecheck
npm run test:coverage
npm run build
```

## Playwright E2E

Runs:

```bash
npm ci
npx playwright install chromium --with-deps
npm run test:e2e
```

## Production Compose Validation

Runs Docker Compose configuration validation without starting the production
stack.

## Docker Build Validation

Builds the backend and frontend images without pushing them to an image
registry.

## CI Success

Checks that all required jobs completed successfully.

---

# Generated Output

The following generated directories should not normally be committed to Git:

```text
backend/target/
frontend/dist/
frontend/coverage/
frontend/playwright-report/
frontend/test-results/
frontend/node_modules/
```

Confirm that they are ignored in the appropriate `.gitignore` files.

---

# Troubleshooting

## Docker is not running

Testcontainers tests may fail with an error indicating that no Docker
environment is available.

Start Docker Desktop and run:

```bash
docker version
```

Then rerun:

```bash
cd backend
./mvnw -B -ntp clean test
```

## MySQL connection refused during tests

Integration tests should use the `test` profile and Testcontainers.

Confirm that the test class activates the test profile and that the test
configuration is stored under:

```text
backend/src/test/resources/application-test.yml
```

The integration tests must not connect to the normal local or production
database.

## Playwright browser is missing

Install Chromium:

```bash
cd frontend
npx playwright install chromium
```

## Coverage files cause ESLint warnings

Generated coverage files must be ignored in the ESLint flat configuration:

```text
coverage/**
```

They should also be ignored by Git:

```text
frontend/coverage/
```

---

# Before Publishing Changes

Before pushing an important change:

```bash
cd backend
./mvnw -B -ntp clean test
```

```bash
cd ../frontend
npm run lint
npm run test:typecheck
npm run test:coverage
npm run build
npm run test:e2e
```

The GitHub Actions result remains the final clean-environment verification.