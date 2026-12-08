# Multi-stage production build for AutoQA
FROM node:22-alpine AS builder

WORKDIR /app

# Copy root and client package definitions
COPY package*.json ./
COPY client/package*.json ./client/

# Install dependencies
RUN npm install
RUN npm --prefix client install

# Copy source code and build client
COPY . .
RUN npm --prefix client run build

# Production runner stage
FROM node:22-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=5000

# Install FFmpeg
RUN apk add --no-cache ffmpeg

# Copy package manifests and production dependencies
COPY package*.json ./
RUN npm install --only=production

# Copy built server and client dist from builder
COPY --from=builder /app/server ./server
COPY --from=builder /app/client/dist ./client/dist
COPY --from=builder /app/tests ./tests

EXPOSE 5000

CMD ["node", "server/server.js"]
