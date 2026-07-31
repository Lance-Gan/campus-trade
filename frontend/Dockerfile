# syntax=docker/dockerfile:1

FROM node:22-alpine AS build

WORKDIR /app

COPY package.json package-lock.json ./

RUN npm ci

COPY . .

RUN npm run build


FROM nginx:stable-alpine AS runtime

COPY \
    nginx/default.conf \
    /etc/nginx/conf.d/default.conf

RUN rm -rf /usr/share/nginx/html/*

COPY \
    --from=build \
    /app/dist/ \
    /usr/share/nginx/html/

EXPOSE 80

HEALTHCHECK \
    --interval=30s \
    --timeout=5s \
    --start-period=10s \
    --retries=3 \
    CMD wget \
        -q \
        -O /dev/null \
        http://127.0.0.1/healthz \
        || exit 1