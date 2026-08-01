# CampusTrade Resume Description

## One-line Version

Built a full-stack campus second-hand marketplace using React, TypeScript, Spring Boot, MySQL, Redis, MinIO, WebSocket, Docker, and GitHub Actions.

## Resume Version — Full Stack

**CampusTrade — Full-Stack Campus Marketplace**

* Developed a full-stack marketplace with React, TypeScript, Spring Boot, Spring Security, Spring Data JPA, MySQL, Redis, MinIO, and WebSocket.
* Implemented role-based authentication, goods moderation, collections, delivery addresses, buyer and seller order workflows, realtime chat, in-site notifications, and an administration dashboard.
* Designed explicit goods and order lifecycle state transitions to preserve transaction history and prevent invalid business operations.
* Built Redis-backed online presence, multi-tab WebSocket session tracking, unread-message synchronisation, and Redis Pub/Sub realtime delivery.
* Added automated backend, integration, frontend, and browser tests using JUnit, Mockito, MockMvc, Testcontainers, Vitest, React Testing Library, and Playwright.
* Containerised the complete platform with multi-stage Docker builds, Nginx reverse proxying, Docker Compose secrets, health checks, and persistent volumes.
* Created a GitHub Actions pipeline that validates backend tests, frontend checks, browser tests, Compose configuration, and Docker image builds.

## Resume Version — Backend Focus

**CampusTrade — Java Backend and Distributed Application Project**

* Built a Spring Boot backend using Java 21, Spring Security, Spring Data JPA, Hibernate, Flyway, MySQL, Redis, MinIO, and WebSocket.
* Implemented authentication, role-based authorisation, account invalidation, goods moderation, order state machines, chat history, and persistent notification workflows.
* Used transaction-aware events and Redis Pub/Sub to deliver realtime notifications after successful database commits.
* Added Redis-backed connection tracking to preserve correct online status across multiple browser tabs and application instances.
* Created automated unit and integration tests with JUnit, Mockito, MockMvc, Flyway, MySQL Testcontainers, and Redis Testcontainers.
* Packaged the backend in a non-root multi-stage Docker image with health checks and production environment configuration.

## Resume Version — Software Engineering Focus

**CampusTrade — Production-Style Software Engineering Project**

* Delivered a complete full-stack marketplace covering authentication, marketplace operations, orders, realtime communication, notifications, administration, testing, and deployment.
* Separated local, test, and production configurations while protecting credentials through environment variables and Docker Compose secrets.
* Added CI validation for Java tests, TypeScript checks, Vitest coverage, Playwright E2E tests, Compose configuration, and Docker builds.
* Documented architecture, API endpoints, database relationships, test procedures, deployment procedures, and operational safety requirements.
* Used Git branches, Pull Requests, required status checks, and protected-branch rules to model a professional development workflow.

## Interview Summary

CampusTrade is a campus second-hand trading platform with separate user and administrator experiences. Users can publish and collect goods, manage addresses and orders, chat in realtime, and receive persistent in-site notifications. Administrators can moderate listings, manage accounts, inspect platform records, and view operational dashboards.

The most technically challenging parts were designing consistent goods and order state transitions, keeping realtime unread and online states correct across multiple tabs, delivering notifications only after database transactions committed, and creating a repeatable deployment and CI workflow.

## Skills Demonstrated

```text
Java
Spring Boot
Spring Security
Spring Data JPA
Hibernate
Flyway
MySQL
Redis
MinIO
WebSocket
React
TypeScript
TanStack Query
MUI
Docker
Docker Compose
Nginx
GitHub Actions
JUnit
Mockito
MockMvc
Testcontainers
Vitest
React Testing Library
Playwright
REST API design
State-machine modelling
Environment and secret management
CI and deployment documentation
```
