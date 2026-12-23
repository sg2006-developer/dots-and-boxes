# Stage 1: run lint and unit tests so a broken build never ships.
FROM node:24-alpine AS test
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
RUN npm run lint && npm test

# Stage 2: tiny unprivileged nginx serving only the static files.
FROM nginxinc/nginx-unprivileged:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=test /app/index.html /app/favicon.svg /usr/share/nginx/html/
COPY --from=test /app/css /usr/share/nginx/html/css
COPY --from=test /app/src /usr/share/nginx/html/src
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
