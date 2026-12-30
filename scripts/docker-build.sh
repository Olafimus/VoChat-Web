#!/bin/sh
# Usage: scripts/docker-build.sh [--repo olafimus/olivers-master-repo] [--tag 0.1.0] [--push] [--platform linux/arm64]
# Images: <repo>:vochat-backend-<tag>, <repo>:vochat-web-<tag>, <repo>:vochat-caddy-<tag> (+ -latest, wenn tag != latest)
#
#   --push     baut für amd64 + arm64 (Raspberry Pi) und lädt direkt nach Docker Hub hoch (vorher "docker login")
#   ohne --push baut nur für die lokale Plattform und lädt die Images in den lokalen Docker
set -e
cd "$(dirname "$0")/.."
IMAGE_REPO="${IMAGE_REPO:-olafimus/olivers-master-repo}"; TAG="${TAG:-latest}"; PUSH=0; PLATFORM=""
while [ $# -gt 0 ]; do
  case "$1" in
    --repo) IMAGE_REPO="$2"; shift ;;
    --tag) TAG="$2"; shift ;;
    --platform) PLATFORM="$2"; shift ;;
    --push) PUSH=1 ;;
    *) echo "unknown arg $1"; exit 1 ;;
  esac
  shift
done

BUILDER=vochat-builder
docker buildx inspect "$BUILDER" >/dev/null 2>&1 || docker buildx create --name "$BUILDER" --driver docker-container

if [ "$PUSH" = 1 ]; then OUT="--push"; PLATFORM="${PLATFORM:-linux/amd64,linux/arm64}"
else
  OUT="--load"; PLATFORM="${PLATFORM:-linux/amd64}"
  case "$PLATFORM" in *,*) echo "Mehrere Plattformen gehen nur mit --push"; exit 1 ;; esac
fi

COMMIT="$(git rev-parse --short HEAD 2>/dev/null || true)" # steht in der App unter Profil -> App

for app in backend web caddy; do
  DIR="$app"; [ "$app" = caddy ] && DIR=deploy/raspi/caddy
  TAGS="-t ${IMAGE_REPO}:vochat-$app-$TAG"
  [ "$TAG" != latest ] && TAGS="$TAGS -t ${IMAGE_REPO}:vochat-$app-latest"
  ARGS=""; [ "$app" = web ] && ARGS="--build-arg APP_COMMIT=$COMMIT"
  echo "==> ${IMAGE_REPO}:vochat-$app-$TAG ($PLATFORM)"
  docker buildx build --builder "$BUILDER" --platform "$PLATFORM" $OUT -f "$DIR/Dockerfile" $ARGS $TAGS .
done
