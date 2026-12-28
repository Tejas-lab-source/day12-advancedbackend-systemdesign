FROM node:26.15.1-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
USER node
# Node runs TypeScript files directly, so there is no build step.
CMD ["node", "src/server-main.ts"]
