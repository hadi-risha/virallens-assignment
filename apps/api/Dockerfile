# Build context is the repo root:  docker build -f apps/api/Dockerfile .
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --workspace apps/api --include-workspace-root
COPY apps/api apps/api
RUN npm run build -w apps/api

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --omit=dev --workspace apps/api --include-workspace-root
# Fetch the embedding model now so the first upload isn't waiting on a download.
RUN node -e "import('@huggingface/transformers').then(m => m.pipeline('feature-extraction','Xenova/bge-small-en-v1.5',{dtype:'q8'})).then(()=>console.log('model cached'))"
COPY --from=build /app/apps/api/dist apps/api/dist
RUN chown -R node:node /app
USER node
EXPOSE 4000
CMD ["node", "apps/api/dist/server.js"]
