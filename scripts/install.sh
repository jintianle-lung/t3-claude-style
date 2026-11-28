#!/usr/bin/env bash
# T3 Claude Style — macOS / Linux One-Line Installer
# Usage: curl -fsSL https://raw.githubusercontent.com/jintianle-lung/t3-claude-style/main/scripts/install.sh | bash
set -euo pipefail

export PATH="/opt/homebrew/bin:/opt/homebrew/opt/node/bin:/usr/local/bin:/usr/local/opt/node/bin:/opt/local/bin:${HOME}/.volta/bin:${HOME}/.fnm/current/bin:${HOME}/Library/Application Support/fnm/aliases/default/bin:${HOME}/.asdf/shims:${HOME}/.local/share/mise/shims:${HOME}/.nodenv/shims:${PATH}"
if [ -d "${HOME}/.nvm/versions/node" ]; then
  LATEST_NVM="$(ls -1 "${HOME}/.nvm/versions/node" 2>/dev/null | sed 's/^v//' | sort -t. -k1,1n -k2,2n -k3,3n | tail -n 1 || true)"
  if [ -n "${LATEST_NVM}" ]; then
    if [ -d "${HOME}/.nvm/versions/node/v${LATEST_NVM}/bin" ]; then
      export PATH="${HOME}/.nvm/versions/node/v${LATEST_NVM}/bin:${PATH}"
    elif [ -d "${HOME}/.nvm/versions/node/${LATEST_NVM}/bin" ]; then
      export PATH="${HOME}/.nvm/versions/node/${LATEST_NVM}/bin:${PATH}"
    fi
  fi
fi
if ! command -v node >/dev/null 2>&1; then
  USER_SHELL_NODE="$("${SHELL:-/bin/zsh}" -lc 'command -v node' 2>/dev/null || true)"
  if [ -n "${USER_SHELL_NODE}" ] && [ -x "${USER_SHELL_NODE}" ]; then
    export PATH="$(dirname "${USER_SHELL_NODE}"):${PATH}"
  fi
fi
unset ELECTRON_RUN_AS_NODE

REPO_URL="https://github.com/jintianle-lung/t3-claude-style"
TAR_URL="${REPO_URL}/archive/refs/heads/main.tar.gz"
INSTALL_DIR="${HOME}/.t3-claude-style"
OS_NAME="$(uname -s)"

echo ""
echo "✦ 正在安装 T3 Claude Style (${OS_NAME})..."

if ! command -v node >/dev/null 2>&1; then
  if [ "${OS_NAME}" = "Darwin" ]; then
    echo "[!] 未检测到 Node.js，请先安装 Node.js >= 18：brew install node 或前往 https://nodejs.org/" >&2
  else
    echo "[!] 未检测到 Node.js，请先安装 Node.js >= 18 (https://nodejs.org/)" >&2
  fi
  exit 1
fi

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "${NODE_MAJOR}" -lt 18 ]; then
  echo "[!] 当前 Node.js 版本为 $(node -v)，需要 Node.js >= 18（推荐：brew upgrade node）。" >&2
  exit 1
fi

TMP_DIR="$(mktemp -d)"
cleanup() { rm -rf "${TMP_DIR}"; }
trap cleanup EXIT

echo "[1/3] 下载最新版本 (${TAR_URL})..."
curl -fsSL "${TAR_URL}" -o "${TMP_DIR}/repo.tar.gz"
tar -xzf "${TMP_DIR}/repo.tar.gz" -C "${TMP_DIR}"
EXTRACTED="$(find "${TMP_DIR}" -mindepth 1 -maxdepth 1 -type d | head -n 1)"

SAVED_CFG=""
if [ -f "${INSTALL_DIR}/config.json" ]; then
  SAVED_CFG="$(cat "${INSTALL_DIR}/config.json")"
fi

echo "[2/3] 写入目录 ${INSTALL_DIR} ..."
mkdir -p "${INSTALL_DIR}"
cp -R "${EXTRACTED}/." "${INSTALL_DIR}/"
chmod +x "${INSTALL_DIR}/bin/cli.js" "${INSTALL_DIR}/scripts/install.sh"
if [ -d "${INSTALL_DIR}/macos" ]; then
  chmod +x "${INSTALL_DIR}/macos/"*.command 2>/dev/null || true
fi
if [ "${OS_NAME}" = "Darwin" ] && command -v xattr >/dev/null 2>&1; then
  xattr -dr com.apple.quarantine "${INSTALL_DIR}" 2>/dev/null || true
fi

if [ -n "${SAVED_CFG}" ]; then
  printf '%s' "${SAVED_CFG}" > "${INSTALL_DIR}/config.json"
elif [ ! -f "${INSTALL_DIR}/config.json" ] && [ -f "${INSTALL_DIR}/config.example.json" ]; then
  cp "${INSTALL_DIR}/config.example.json" "${INSTALL_DIR}/config.json"
fi

LINK_CREATED=""
for BIN_DIR in "/opt/homebrew/bin" "/usr/local/bin" "${HOME}/.local/bin"; do
  if [ "${BIN_DIR}" = "${HOME}/.local/bin" ]; then
    mkdir -p "${BIN_DIR}" 2>/dev/null || true
  fi
  if [ -d "${BIN_DIR}" ] && [ -w "${BIN_DIR}" ]; then
    if ln -sf "${INSTALL_DIR}/bin/cli.js" "${BIN_DIR}/t3-claude-style" 2>/dev/null; then
      LINK_CREATED="${BIN_DIR}/t3-claude-style"
      break
    fi
  fi
done

echo "[3/3] 检查运行状态..."
node "${INSTALL_DIR}/bin/cli.js" status || true

echo ""
echo "[✓] 安装完成！目录：${INSTALL_DIR}"
if [ -n "${LINK_CREATED}" ]; then
  echo "    • CLI 快捷命令已链接至：${LINK_CREATED}"
fi
if [ "${OS_NAME}" = "Darwin" ]; then
  echo "    • 立即带 CDP 启动并后台守护 ：node \"${INSTALL_DIR}/bin/cli.js\" launch --detach"
  echo "      （或在 Finder 中双击 ${INSTALL_DIR}/macos/launch.command）"
  echo "    • 开启 macOS 开机自启       ：node \"${INSTALL_DIR}/bin/cli.js\" autostart on"
  echo "    • 排错诊断报告              ：node \"${INSTALL_DIR}/bin/cli.js\" doctor"
  echo "    • 无痕还原原生界面          ：node \"${INSTALL_DIR}/bin/cli.js\" remove"
else
  echo "    • 立即带 CDP 启动并后台守护 ：node \"${INSTALL_DIR}/bin/cli.js\" launch --detach"
  echo "    • 查看自启配置方式          ：node \"${INSTALL_DIR}/bin/cli.js\" autostart on"
  echo "    • 排错诊断报告              ：node \"${INSTALL_DIR}/bin/cli.js\" doctor"
  echo "    • 无痕还原原生界面          ：node \"${INSTALL_DIR}/bin/cli.js\" remove"
fi
echo ""
