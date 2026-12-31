FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY client ./client
RUN npm run build

FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY schema.sql grants.sql ./
COPY --from=build /app/public ./public
ENV NODE_ENV=production
CMD ["node", "src/server.js"]
