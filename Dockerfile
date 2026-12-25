FROM node:20-alpine AS build
WORKDIR /app
COPY package*.json tsconfig.json ./
COPY sdk/typescript ./sdk/typescript
RUN npm ci
COPY src ./src
COPY policies ./policies
RUN npm run build

FROM node:20-alpine
WORKDIR /app
ENV HOST=0.0.0.0 PORT=8787
COPY --from=build /app/dist/src ./src
COPY --from=build /app/dist/policies ./policies
COPY src/blasto-node.mjs ./src/
COPY generated/blasto ./generated/blasto
COPY package.json LICENSE NOTICE ./
USER node
EXPOSE 8787
CMD ["node", "src/cli.js"]
