FROM node:24-alpine AS dev
RUN mkdir /app && chown node:node /app
WORKDIR /app
USER node
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci
COPY --chown=node:node . .
EXPOSE 5173
CMD ["npm", "run", "dev"]

FROM dev AS build
RUN npm run build

FROM node:24-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
# Canonical and Open Graph addresses of the pages. Compose may override it, like the API's PUBLIC_ORIGIN.
ENV PUBLIC_ORIGIN=https://fridge-notes.soul-labs.art
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY server.mjs shareMetadata.ts ./
USER node
EXPOSE 3000
CMD ["node", "server.mjs"]
