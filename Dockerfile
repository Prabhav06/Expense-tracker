FROM node:22-slim AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY src.tsx styles.css index.html vite.config.mjs tsconfig.json ./
RUN npm run build && npm prune --omit=dev
FROM node:22-slim
WORKDIR /app
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
COPY app.js store.js ./
USER node
EXPOSE 3000
CMD ["node","app.js"]
