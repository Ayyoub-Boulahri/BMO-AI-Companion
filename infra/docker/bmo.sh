#!/usr/bin/env bash
# BMO launcher (Linux).
#   bmo.sh start [--monitoring]   start the containers, then the BMO window
#                                 (--monitoring: also Grafana/Prometheus/Loki; on by default
#                                  when installed with --monitoring)
#   bmo.sh stop        close BMO and stop the containers (frees the model's memory)
#   bmo.sh restart
#   bmo.sh status
#   bmo.sh logs
#   bmo.sh dashboard   open Grafana (starts the monitoring containers if needed)
#   bmo.sh test-alert  send a fake alert, to hear BMO say it (it clears after 2 minutes)
#   bmo.sh uninstall [--purge]   remove shortcuts and containers (--purge: also the downloaded models)
# Quitting BMO from its tray menu stops the containers too.
set -uo pipefail

DOCKER_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$DOCKER_DIR/../.." && pwd)" # the project folder
COMPOSE=(docker compose -f "$DOCKER_DIR/docker-compose.yml")
PIDFILE="$DOCKER_DIR/.bmo.pid"
LOG="$DOCKER_DIR/bmo.log"
ELECTRON="$ROOT/node_modules/.bin/electron"

BMO_VOICE=1
BMO_MONITORING=0
BMO_GPU=0
if [ -f "$DOCKER_DIR/.env" ]; then set -a; . "$DOCKER_DIR/.env"; set +a; fi
# The AI model on the NVIDIA GPU (install.sh sets BMO_GPU=1 once Docker can use it)
if [ "$BMO_GPU" = 1 ]; then COMPOSE+=(-f "$DOCKER_DIR/gpu.yml"); fi
[ "${2:-}" = --monitoring ] && BMO_MONITORING=1
# Lets stop/down/ps include the monitoring containers too (start names its services).
export COMPOSE_PROFILES=monitoring
GRAFANA_URL=http://localhost:3030
MONITORING_SERVICES="otel-collector prometheus alertmanager loki grafana"

# Messages go to the terminal, or to a desktop notification when started from a shortcut.
say() {
  echo "BMO: $*"
  if [ ! -t 1 ] && command -v notify-send >/dev/null; then
    notify-send -i "$ROOT/assets/icon.png" BMO "$*" 2>/dev/null || true
  fi
}

running() { [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; }

services() {
  local s=ollama
  [ "$BMO_VOICE" = 1 ] && s="$s voice"
  [ "$BMO_MONITORING" = 1 ] && s="$s $MONITORING_SERVICES"
  echo "$s"
}

wait_ollama() {
  for _ in $(seq 1 90); do
    [ "$(docker inspect -f '{{.State.Health.Status}}' bmo-ollama 2>/dev/null)" = healthy ] && return 0
    sleep 1
  done
  return 1
}

app_env() {
  export OLLAMA_HOST=http://127.0.0.1:11434
  export BMO_DOCKER=1 # the alerts then point at the containers
  if [ "$BMO_VOICE" = 1 ]; then export BMO_VOICE_CONTAINER=bmo-voice; fi
  if [ "$BMO_MONITORING" = 1 ]; then
    export OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:4318
    export BMO_ALERTMANAGER_URL=http://127.0.0.1:9093 # BMO says the alerts out loud
  fi
}

# Ubuntu 23.10+: Electron aborts at start unless chrome-sandbox is root-owned and setuid
# (install.sh sets it up; npm install resets it).
sandbox_ok() {
  local sb="$ROOT/node_modules/electron/dist/chrome-sandbox"
  [ -f "$sb" ] || return 0
  [ "$(sysctl -n kernel.apparmor_restrict_unprivileged_userns 2>/dev/null)" = 1 ] || return 0
  [ "$(stat -c '%u %a' "$sb")" = "0 4755" ]
}

start() {
  [ -x "$ELECTRON" ] || { say "BMO isn't installed yet. Run infra/docker/install.sh first."; exit 1; }
  sandbox_ok || { say "BMO can't start until Electron's sandbox is set up: run infra/docker/install.sh again."; exit 1; }
  if running; then
    # Already running (maybe hidden in the tray): a second launch just shows the window.
    app_env; cd "$ROOT" && "$ELECTRON" . >/dev/null 2>&1
    exit 0
  fi
  docker info >/dev/null 2>&1 || { say "Docker isn't running. Start Docker and try again."; exit 1; }

  echo "BMO: starting the containers..."
  if [ -z "$(docker ps -q -f name='^bmo-ollama$' -f status=running)" ] && (exec 3<>/dev/tcp/127.0.0.1/11434) 2>/dev/null; then
    say "Port 11434 is already in use, probably by Ollama installed on this computer. Stop it (sudo systemctl stop ollama) and start BMO again."
    exit 1
  fi
  # shellcheck disable=SC2046
  "${COMPOSE[@]}" up -d $(services) >>"$LOG" 2>&1 || {
    # shellcheck disable=SC2046
    "${COMPOSE[@]}" rm -sf $(services) >>"$LOG" 2>&1 # don't leave a half-started container behind
    say "Couldn't start the containers (see $LOG)."; exit 1
  }
  wait_ollama || { say "Ollama didn't start (see $LOG)."; exit 1; }

  app_env
  # New session, so "stop" can close Electron and all its helper processes at once.
  # When BMO quits by itself (tray > Quit BMO), the containers are stopped too.
  setsid bash -c 'cd "$1" && "$2" .; "$3" stop-services' _ "$ROOT" "$ELECTRON" "$DOCKER_DIR/bmo.sh" \
    >>"$LOG" 2>&1 </dev/null &
  echo $! >"$PIDFILE"
  echo "BMO: running. Logs: $LOG"
  if [ "$BMO_MONITORING" = 1 ]; then echo "BMO: monitoring on $GRAFANA_URL"; fi
}

dashboard() {
  docker info >/dev/null 2>&1 || { say "Docker isn't running. Start Docker and try again."; exit 1; }
  # shellcheck disable=SC2086
  "${COMPOSE[@]}" up -d $MONITORING_SERVICES >>"$LOG" 2>&1 || { say "Couldn't start the monitoring containers (see $LOG)."; exit 1; }
  for _ in $(seq 1 30); do curl -sf "$GRAFANA_URL/api/health" >/dev/null 2>&1 && break; sleep 1; done
  echo "BMO: dashboard on $GRAFANA_URL"
  xdg-open "$GRAFANA_URL" >/dev/null 2>&1 &
}

test_alert() {
  local ends
  ends="$(date -u -d '+2 minutes' +%Y-%m-%dT%H:%M:%SZ)"
  curl -sf -X POST -H 'Content-Type: application/json' http://127.0.0.1:9093/api/v2/alerts -d '[{
    "labels": { "alertname": "BmoTestAlert", "severity": "warning" },
    "annotations": {
      "summary": "This is a test alert from the monitoring stack.",
      "fix": "Nothing to do, it goes away by itself in two minutes.",
      "resolved": "The test alert is over."
    },
    "endsAt": "'"$ends"'"
  }]' >/dev/null || { say "Couldn't reach Alertmanager. Start BMO with monitoring first."; exit 1; }
  echo "BMO: test alert sent. BMO says it within ~15 s, and that it's over after 2 minutes."
}

stop_services() {
  "${COMPOSE[@]}" stop >>"$LOG" 2>&1
  rm -f "$PIDFILE"
}

stop() {
  if running; then kill -TERM -- "-$(cat "$PIDFILE")" 2>/dev/null; fi
  stop_services
  say "BMO is off."
}

status() {
  if running; then echo "BMO window: running (pid $(cat "$PIDFILE"))"; else echo "BMO window: not running"; fi
  "${COMPOSE[@]}" ps --all
  # Which models are loaded, and on the GPU or the CPU
  docker exec bmo-ollama ollama ps 2>/dev/null
}

uninstall() {
  stop >/dev/null
  local desk
  desk="$(xdg-user-dir DESKTOP 2>/dev/null || echo "$HOME/Desktop")"
  rm -f "$desk/bmo.desktop" "$desk/bmo-stop.desktop" "$HOME/.local/share/applications/bmo.desktop"
  if [ "${1:-}" = --purge ]; then
    "${COMPOSE[@]}" down --volumes --rmi local
    echo "Removed the shortcuts, containers, voice image and downloaded models."
  else
    "${COMPOSE[@]}" down
    echo "Removed the shortcuts and containers. Models are kept (use --purge to delete them)."
  fi
}

case "${1:-start}" in
  start) start ;;
  stop) stop ;;
  restart) stop; start ;;
  status) status ;;
  logs) tail -n 60 "$LOG" ;;
  dashboard) dashboard ;;
  test-alert) test_alert ;;
  stop-services) stop_services ;;
  uninstall) uninstall "${2:-}" ;;
  *) echo "usage: $0 {start [--monitoring]|stop|restart|status|logs|dashboard|test-alert|uninstall [--purge]}"; exit 2 ;;
esac
