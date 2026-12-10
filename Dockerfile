FROM node:22-slim

WORKDIR /app

# Install production dependencies first for better layer caching
COPY package*.json ./
RUN npm ci --omit=dev

# Copy application source
COPY server ./server
COPY agents ./agents
COPY services ./services
COPY data ./data
COPY public ./public
COPY scripts ./scripts
COPY tests/fixtures ./tests/fixtures

# Create uploads directory and run as non-root user
RUN mkdir -p /app/uploads && chown -R node:node /app
USER node

ENV NODE_ENV=production
ENV PORT=8080

EXPOSE 8080

CMD ["node", "server/index.js"]
