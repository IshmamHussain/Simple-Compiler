FROM node:20-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    flex \
    bison \
    default-jdk \
    make \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy and build the Flex + Bison C compiler backend
COPY Makefile ./
COPY src ./src
RUN make

# Copy and build the Next.js web app
COPY web/package.json web/package-lock.json ./web/
RUN cd web && npm ci

COPY web ./web
RUN cd web && npm run build

WORKDIR /app/web
ENV NODE_ENV=production
ENV PORT=3000
EXPOSE 3000

CMD ["npm", "start"]
