# ── Stage 1: deps ────────────────────────────────────────────────────────────
FROM node:20-alpine AS deps
WORKDIR /app

# Install build tools for native addons (better-sqlite3)
RUN apk add --no-cache python3 make g++

COPY package*.json ./
RUN npm ci --ignore-scripts

# Rebuild better-sqlite3 native binding for this platform
RUN npm rebuild better-sqlite3

# ── Stage 2: builder ─────────────────────────────────────────────────────────
FROM node:20-alpine AS builder
WORKDIR /app

RUN apk add --no-cache python3 make g++

COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Build args passed at image-build time become NEXT_PUBLIC_ env vars
ARG NEXT_PUBLIC_BRAND_NAME="SMB CRM"
ARG NEXT_PUBLIC_BRAND_COLOR="#6366f1"
ARG NEXT_PUBLIC_VAPID_PUBLIC_KEY=""
ARG NEXT_PUBLIC_BRAND_LOGO_URL=""

ENV NEXT_PUBLIC_BRAND_NAME=$NEXT_PUBLIC_BRAND_NAME
ENV NEXT_PUBLIC_BRAND_COLOR=$NEXT_PUBLIC_BRAND_COLOR
ENV NEXT_PUBLIC_VAPID_PUBLIC_KEY=$NEXT_PUBLIC_VAPID_PUBLIC_KEY
ENV NEXT_PUBLIC_BRAND_LOGO_URL=$NEXT_PUBLIC_BRAND_LOGO_URL

RUN npm run build

# ── Stage 3: runner ───────────────────────────────────────────────────────────
FROM node:20-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

RUN apk add --no-cache python3 make g++

# Copy only what's needed to run
COPY --from=builder /app/public ./public
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/node_modules/better-sqlite3 ./node_modules/better-sqlite3
COPY --from=builder /app/prisma ./prisma

# Seed script needs cuid2 + better-sqlite3
COPY --from=builder /app/node_modules/@paralleldrive ./node_modules/@paralleldrive

# Create DB directory and run seed on startup
RUN mkdir -p /data
COPY prisma/seed.mjs /app/prisma/seed.mjs

EXPOSE 3000

# Startup: seed DB then start server
CMD ["sh", "-c", "node prisma/seed.mjs && node server.js"]
