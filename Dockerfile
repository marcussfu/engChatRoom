# One image for the whole site (docs/PLAN.md "部署"): the Go realtime server
# serves the built web app, /ws and /token from the same origin.
#   docker build -t engchatroom .
#   docker run -p 8787:8787 --env-file realtime/.env engchatroom

# --- web: Babylon.js + React -> static files in web/dist
FROM node:22-alpine AS web
WORKDIR /src
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY web/package.json web/
RUN pnpm install --frozen-lockfile --filter web...
COPY web/ web/
RUN pnpm --filter web build

# --- realtime: Go server -> one static binary
FROM golang:1.21-alpine AS server
WORKDIR /src
COPY realtime/go.mod realtime/go.sum ./
RUN go mod download
COPY realtime/ ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/server ./cmd/server

# --- runtime: just the binary, the web files and CA certificates (for
# HTTPS calls to Gemini and LiveKit)
FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=server /out/server /app/server
COPY --from=web /src/web/dist /app/web
ENV STATIC_DIR=/app/web \
    PORT=8787
EXPOSE 8787
USER nonroot
ENTRYPOINT ["/app/server"]
