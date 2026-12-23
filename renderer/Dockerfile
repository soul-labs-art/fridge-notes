# syntax=docker/dockerfile:1
FROM mcr.microsoft.com/playwright:v1.61.1-noble
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.mjs ./
USER pwuser
CMD ["node", "server.mjs"]
