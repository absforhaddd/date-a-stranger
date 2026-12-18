FROM oven/bun:1-alpine

WORKDIR /app

COPY package.json ./
RUN bun install --production

COPY src ./src

# Writable SQLite directory for Hugging Face Spaces non-root UID 1000
RUN mkdir -p /app/data && chmod 777 /app/data

ENV PORT=7860
ENV NODE_ENV=production
ENV SERVE_FRONTEND=0
ENV DAS_DB_PATH=/app/data/das.sqlite
EXPOSE 7860

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:7860/health || exit 1

CMD ["bun", "run", "src/index.ts"]
