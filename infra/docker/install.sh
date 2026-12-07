#!/usr/bin/env bash
# One-time BMO setup (Linux): app packages, Docker containers, AI model, desktop shortcuts.
#
#   infra/docker/install.sh [--model NAME] [--no-voice] [--stt-model NAME] [--monitoring] [--no-gpu] [--no-shortcuts]
#
#   --model NAME      Ollama model to download (default llama3.1:8b, ~4.9 GB; llama3.2:3b is ~2 GB)
#   --no-voice        skip the voice container (no talking / push-to-talk, saves ~1.5 GB)
#   --stt-model NAME  Whisper model for push-to-talk (default small.en; base.en is smaller)
#   --monitoring      also install the monitoring stack (Grafana on http://localhost:3030,
#                     ~1.5 GB) and start it with BMO
#   --no-gpu          run the AI model on the CPU even if there is an NVIDIA GPU (slower)
#   --no-shortcuts    don't create the desktop / app-menu shortcuts
#
# Safe to run again (to change the model, or after pulling new code).
set -euo pipefail

DOCKER_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$DOCKER_DIR/../.." && pwd)" # the project folder
COMPOSE=(docker compose -f "$DOCKER_DIR/docker-compose.yml")

MODEL=llama3.1:8b
VOICE=1
STT_MODEL=small.en
SHORTCUTS=1
MONITORING=0
GPU=1
while [ $# -gt 0 ]; do
  case "$1" in
    --model) MODEL="$2"; shift 2 ;;
    --no-voice) VOICE=0; shift ;;
    --stt-model) STT_MODEL="$2"; shift 2 ;;
    --monitoring) MONITORING=1; shift ;;
    --no-gpu) GPU=0; shift ;;
    --no-shortcuts) SHORTCUTS=0; shift ;;
    -h|--help) sed -n 2,14p "$0"; exit 0 ;;
    *) echo "Unknown option: $1 (see --help)"; exit 2 ;;
  esac
done

step() { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
die() { printf '\033[1;31mError:\033[0m %s\n' "$*" >&2; exit 1; }

# ---------- checks ----------
step "Checking what's needed"
command -v docker >/dev/null || die "Docker is not installed: https://docs.docker.com/engine/install/"
docker compose version >/dev/null 2>&1 || die "Docker Compose v2 is missing (the docker-compose-plugin package)."
docker info >/dev/null 2>&1 || die "Can't reach Docker. Is it running, and is your user in the 'docker' group?"
command -v npm >/dev/null || die "Node.js is not installed (version 20 or newer): https://nodejs.org"
echo "Docker, Docker Compose and Node.js found."

# Rough space needed, in GB: Ollama image + model + voice image and Whisper model + Electron
# + monitoring images.
case "$MODEL" in
  *70b*) model_gb=40 ;; *13b*|*14b*) model_gb=9 ;; *7b*|*8b*|*9b*) model_gb=5 ;;
  *3b*|*4b*) model_gb=2 ;; *1b*|*2b*|*mini*) model_gb=1 ;; *) model_gb=5 ;;
esac
need_gb=$((3 + model_gb + VOICE * 2 + 1 + MONITORING * 2))
docker_root="$(docker info -f '{{.DockerRootDir}}' 2>/dev/null || echo /var/lib/docker)"
free_kb="$(df -Pk "$docker_root" 2>/dev/null | awk 'NR==2 {print $4}')"
[ -n "$free_kb" ] || free_kb="$(df -Pk "$(dirname "$docker_root")" | awk 'NR==2 {print $4}')"
free_gb=$((free_kb / 1024 / 1024))
echo "Space: about ${need_gb} GB needed, ${free_gb} GB free on the Docker disk."
if [ "$free_gb" -lt "$need_gb" ]; then
  echo "Not enough free space. Ideas: 'docker builder prune', 'docker image prune', or a smaller --model."
  if [ -t 0 ]; then
    read -r -p "Continue anyway? [y/N] " ans
    [[ "$ans" =~ ^[Yy] ]] || exit 1
  else
    exit 1
  fi
fi

# ---------- app ----------
step "Installing the app's packages (npm)"
(cd "$ROOT" && npm ci --no-audit --no-fund)

# Ubuntu 23.10+ restricts what Chromium's sandbox falls back on, so Electron only starts when
# its sandbox helper is owned by root with the setuid bit. npm resets it on every install.
sandbox="$ROOT/node_modules/electron/dist/chrome-sandbox"
if [ -f "$sandbox" ] && [ "$(sysctl -n kernel.apparmor_restrict_unprivileged_userns 2>/dev/null)" = 1 ] \
  && [ "$(stat -c '%u %a' "$sandbox")" != "0 4755" ]; then
  step "Setting up Electron's sandbox (needs your password once)"
  echo "This system only lets Electron start when chrome-sandbox is owned by root (setuid)."
  sudo chown root:root "$sandbox" && sudo chmod 4755 "$sandbox" \
    || die "Couldn't set it up. Run: sudo chown root:root '$sandbox' && sudo chmod 4755 '$sandbox'"
fi

# ---------- containers ----------
step "Getting the containers ready"
"${COMPOSE[@]}" pull ollama

# ---------- GPU ----------
# Docker only hands an NVIDIA GPU to containers through the NVIDIA Container Toolkit. Without
# it, Ollama silently runs on the CPU: an 8B model then answers several times slower.
gpu_works() { # can a container see the GPU? (the toolkit puts nvidia-smi inside it)
  docker run --rm --gpus all --entrypoint nvidia-smi ollama/ollama:latest -L >/dev/null 2>&1
}
wait_docker() { for _ in $(seq 1 30); do docker info >/dev/null 2>&1 && return 0; sleep 1; done; return 1; }
install_toolkit() { # Debian / Ubuntu (https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/)
  local key=/usr/share/keyrings/nvidia-container-toolkit-keyring.gpg
  curl -fsSL https://nvidia.github.io/libnvidia-container/gpgkey | sudo gpg --dearmor --yes -o "$key" \
    && curl -fsSL https://nvidia.github.io/libnvidia-container/stable/deb/nvidia-container-toolkit.list \
      | sed "s#deb https://#deb [signed-by=$key] https://#g" \
      | sudo tee /etc/apt/sources.list.d/nvidia-container-toolkit.list >/dev/null \
    && sudo apt-get update && sudo apt-get install -y nvidia-container-toolkit
}
BMO_GPU=0
if [ "$GPU" = 1 ] && command -v nvidia-smi >/dev/null && nvidia-smi -L >/dev/null 2>&1; then
  step "Setting up the NVIDIA GPU for the AI model"
  nvidia-smi -L | sed 's/ (UUID.*//'
  if ! gpu_works; then
    echo "Docker can't use the GPU yet: it needs the NVIDIA Container Toolkit."
    if ! command -v nvidia-ctk >/dev/null; then
      if command -v apt-get >/dev/null && [ -t 0 ]; then
        read -r -p "Install it now, so the AI model runs on the GPU (much faster; needs your password)? [Y/n] " ans
        if [[ ! "$ans" =~ ^[Nn] ]]; then install_toolkit || echo "Couldn't install the NVIDIA Container Toolkit."; fi
      else
        echo "Install it (https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/install-guide.html), then run install.sh again."
      fi
    fi
    if command -v nvidia-ctk >/dev/null; then
      echo "Connecting it to Docker (restarts Docker; needs your password)."
      sudo nvidia-ctk runtime configure --runtime=docker && sudo systemctl restart docker && wait_docker \
        || echo "Couldn't set up Docker for the GPU."
    fi
  fi
  if gpu_works; then
    BMO_GPU=1
    echo "The AI model will run on the GPU."
  else
    echo "The GPU isn't usable from Docker, so the AI model runs on the CPU (slower)."
  fi
fi
if [ "$BMO_GPU" = 1 ]; then COMPOSE+=(-f "$DOCKER_DIR/gpu.yml"); fi

cat >"$DOCKER_DIR/.env" <<EOF
# Written by install.sh, read by docker-compose and bmo.sh.
BMO_VOICE=$VOICE
BMO_STT_MODEL=$STT_MODEL
BMO_MONITORING=$MONITORING
BMO_GPU=$BMO_GPU
EOF

# Ollama installed on this computer usually listens on the same port (11434).
if [ -z "$(docker ps -q -f name='^bmo-ollama$' -f status=running)" ] && (exec 3<>/dev/tcp/127.0.0.1/11434) 2>/dev/null; then
  die "Port 11434 is already in use, probably by Ollama installed on this computer.
Stop it first (sudo systemctl stop ollama; add 'sudo systemctl disable ollama' to keep it off after a reboot), then run install.sh again."
fi
services=(ollama)
if [ "$VOICE" = 1 ]; then
  "${COMPOSE[@]}" build voice
  services+=(voice)
fi
if [ "$MONITORING" = 1 ]; then
  "${COMPOSE[@]}" --profile monitoring pull otel-collector prometheus alertmanager loki grafana
fi
"${COMPOSE[@]}" up -d "${services[@]}" || {
  "${COMPOSE[@]}" rm -sf "${services[@]}" >/dev/null 2>&1 # a half-started container would stay broken (no network)
  die "Couldn't start the containers (see the message above)."
}
echo -n "Waiting for Ollama"
for _ in $(seq 1 90); do
  [ "$(docker inspect -f '{{.State.Health.Status}}' bmo-ollama)" = healthy ] && break
  echo -n .; sleep 1
done
echo

TTY=(); [ -t 1 ] && TTY=(-t)
step "Downloading the AI model $MODEL (the big one, this takes a while)"
docker exec "${TTY[@]}" bmo-ollama ollama pull "$MODEL"
if [ "$BMO_GPU" = 1 ]; then # load it once: checks it really is on the GPU (and warms it up)
  docker exec bmo-ollama ollama run "$MODEL" "Say hi" >/dev/null 2>&1
  echo "The AI model runs on: $(docker exec bmo-ollama ollama ps | awk 'NR==2 {for (i=1; i<=NF; i++) if ($i ~ /GPU|CPU/) {print $(i-1), $i; exit}}')"
fi

if [ "$VOICE" = 1 ]; then
  step "Downloading the speech model $STT_MODEL"
  docker exec bmo-voice python -c \
    "from faster_whisper import WhisperModel; WhisperModel('$STT_MODEL', device='cpu', compute_type='int8'); print('ok')"
fi

"${COMPOSE[@]}" --profile monitoring stop >/dev/null 2>&1
chmod +x "$DOCKER_DIR/bmo.sh"

# ---------- shortcuts ----------
if [ "$SHORTCUTS" = 1 ]; then
  step "Creating shortcuts"
  desk="$(xdg-user-dir DESKTOP 2>/dev/null || echo "$HOME/Desktop")"
  apps="$HOME/.local/share/applications"
  mkdir -p "$apps"

  entry() { # name action comment
    cat <<EOF
[Desktop Entry]
Type=Application
Name=$1
Comment=$3
Exec="$DOCKER_DIR/bmo.sh" $2
Icon=$ROOT/assets/icon.png
Terminal=false
Categories=Utility;
StartupWMClass=bmo-companion
EOF
  }

  # App menu: "BMO", with "Stop BMO" (and "Open dashboard") on right-click.
  { entry BMO start "Your little desktop friend"
    if [ "$MONITORING" = 1 ]; then echo 'Actions=stop;dashboard;'; else echo 'Actions=stop;'; fi
    printf '\n[Desktop Action stop]\nName=Stop BMO\nExec="%s/bmo.sh" stop\n' "$DOCKER_DIR"
    if [ "$MONITORING" = 1 ]; then
      printf '\n[Desktop Action dashboard]\nName=Open dashboard\nExec="%s/bmo.sh" dashboard\n' "$DOCKER_DIR"
    fi
  } >"$apps/bmo.desktop"
  command -v update-desktop-database >/dev/null && update-desktop-database "$apps" 2>/dev/null || true
  echo "App menu: BMO"

  if [ -d "$desk" ]; then
    cp "$apps/bmo.desktop" "$desk/bmo.desktop"
    entry "Stop BMO" stop "Close BMO and stop its containers" >"$desk/bmo-stop.desktop"
    for f in "$desk/bmo.desktop" "$desk/bmo-stop.desktop"; do
      chmod +x "$f"
      gio set "$f" metadata::trusted true 2>/dev/null || true # GNOME: allow launching
    done
    echo "Desktop: BMO, Stop BMO ($desk)"
  fi
fi

step "Done!"
echo "Start BMO with the desktop icon, from the app menu, or: infra/docker/bmo.sh start"
echo "Stop it with 'Stop BMO', tray > Quit BMO, or: infra/docker/bmo.sh stop"
if [ "$MONITORING" = 1 ]; then
  echo "Monitoring starts with BMO: http://localhost:3030 (or right-click BMO > Open dashboard)"
fi
