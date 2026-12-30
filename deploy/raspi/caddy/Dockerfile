# Caddy mit Cloudflare-DNS-Plugin: holt Zertifikate per DNS-Challenge, ohne aus dem Internet erreichbar zu sein.
# Wird über scripts/docker-build.* gebaut (Cross-Compile, daher auch für arm64 schnell).
FROM --platform=$BUILDPLATFORM caddy:2.11.9-builder-alpine AS build
ARG TARGETOS TARGETARCH
RUN GOOS=$TARGETOS GOARCH=$TARGETARCH xcaddy build v2.11.9 \
      --with github.com/caddy-dns/cloudflare --output /caddy

FROM caddy:2.11.9-alpine
COPY --from=build /caddy /usr/bin/caddy
