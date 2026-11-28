# syntax=docker/dockerfile:1
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Public values only: everything VITE_* is compiled into the page that ships to the browser.
ARG VITE_API_URL
ARG VITE_PAYMENT_API_URL
ARG VITE_PAYMENT_PUBLIC_KEY
ENV VITE_API_URL=$VITE_API_URL \
    VITE_PAYMENT_API_URL=$VITE_PAYMENT_API_URL \
    VITE_PAYMENT_PUBLIC_KEY=$VITE_PAYMENT_PUBLIC_KEY
RUN npm run build

FROM nginxinc/nginx-unprivileged:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -qO- http://127.0.0.1:8080/ >/dev/null || exit 1
