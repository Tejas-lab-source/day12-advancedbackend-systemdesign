# Step 1: build the static files.
FROM node:26.15.1-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Vite writes these addresses into the page, so they are needed at build time.
ARG VITE_SERVER_A_URL VITE_SERVER_B_URL VITE_WORKERS_URL
RUN npm run build

# Step 2: a small web server with only the finished files.
FROM nginx:1.30.9-alpine
COPY --from=build /app/dist /usr/share/nginx/html
