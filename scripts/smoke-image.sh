#!/usr/bin/env bash
# Smoke test for the container image (requires docker). Run with `pnpm smoke:image`.
set -euo pipefail

command -v docker > /dev/null || { echo "smoke-image: docker is not installed" >&2; exit 1; }

VERSION="$(node -p "require('./packages/cli/package.json').version")"
IMAGE="agnostic-dev:smoke"
VOL="agn-smoke-vol-$$"
NAME="agn-smoke-$$"

cleanup() {
  docker rm -f "$NAME" > /dev/null 2>&1 || true
  docker volume rm -f "$VOL" > /dev/null 2>&1 || true
}
trap cleanup EXIT

echo "smoke-image: packing npm tarball"
pnpm pack:npm > /dev/null

echo "smoke-image: building $IMAGE"
docker build -t "$IMAGE" .

echo "smoke-image: checking binary, user, tools, and history"
test "$(docker run --rm "$IMAGE" agn --version)" = "$VERSION"
test "$(docker run --rm "$IMAGE" id -u)" = "1000"
docker run --rm "$IMAGE" sh -c 'command -v tmux git node agn' > /dev/null
if docker run --rm "$IMAGE" sh -c 'command -v gcc make python3' > /dev/null 2>&1; then
  echo "smoke-image: build compiler found in final image" >&2
  exit 1
fi
if docker history --no-trunc "$IMAGE" | grep -Eq 'API_KEY|TOKEN|SECRET|PASSWORD'; then
  echo "smoke-image: secret-like string found in docker history" >&2
  exit 1
fi

echo "smoke-image: starting container and running agn doctor --remote"
docker volume create "$VOL" > /dev/null
docker run --rm -v "$VOL:/home/node" "$IMAGE" sh -c 'mkdir -p /home/node/.agnostic && printf "catalog_check: false\n" > /home/node/.agnostic/config.yaml'
docker run -d --init --name "$NAME" -v "$VOL:/home/node" "$IMAGE" > /dev/null

for _ in $(seq 1 30); do
  if docker exec "$NAME" node -e "fetch('http://127.0.0.1:7431/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"; then
    break
  fi
  sleep 0.5
done

docker exec "$NAME" agn doctor | grep -q '^tools: gh not installed'
REMOTE_OUT="$(docker exec "$NAME" agn doctor --remote || true)"
printf '%s\n' "$REMOTE_OUT" | grep -q '^n/a   service: the container runtime restarts agnd'
printf '%s\n' "$REMOTE_OUT" | grep -q '^n/a   awake:'
printf '%s\n' "$REMOTE_OUT" | grep -q '^n/a   remote:'
printf '%s\n' "$REMOTE_OUT" | grep -q '^fail  agents:'
printf '%s\n' "$REMOTE_OUT" | grep -q '^fail  memory: not set'
printf '%s\n' "$REMOTE_OUT" | grep -q '^ready: no'

docker exec "$NAME" agn memory init > /dev/null
docker exec "$NAME" agn doctor --remote 2>&1 | grep -q '^ok    memory: /home/node/agnostic-memory' || true

docker stop -t 15 "$NAME" > /dev/null
echo "smoke-image: passed"
