# Full-Stack Single-Container Dockerfile (Option A: 1-Click Deploy on Hugging Face Spaces Free Docker)
FROM oven/bun:1-alpine

WORKDIR /app

COPY server/package.json ./server/
RUN cd server && bun install --production

COPY server/src ./server/src
COPY frontend ./frontend

# Writable SQLite directory for Hugging Face Spaces non-root UID 1000
RUN mkdir -p /app/server/data && chmod 777 /app/server/data

ENV PORT=7860
ENV NODE_ENV=production
ENV SERVE_FRONTEND=1
ENV DAS_DB_PATH=/app/server/data/das.sqlite
EXPOSE 7860

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:7860/health || exit 1

WORKDIR /app/server
CMD ["bun", "run", "src/index.ts"]
