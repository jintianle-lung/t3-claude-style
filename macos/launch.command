#!/usr/bin/env bash
set -euo pipefail

# Ensure Homebrew / nvm / fnm / Volta Node.js binaries are discoverable from Finder double-click
export PATH="/opt/homebrew/bin:/usr/local/bin:${HOME}/.volta/bin:${HOME}/.fnm/current/bin:${HOME}/.asdf/shims:${HOME}/.local/share/mise/shims:${PATH}"
if [ -d "${HOME}/.nvm/versions/node" ]; then
  LATEST_NVM="$(ls -1 "${HOME}/.nvm/versions/node" 2>/dev/null | sort -V | tail -n 1 || true)"
  if [ -n "${LATEST_NVM}" ] && [ -d "${HOME}/.nvm/versions/node/${LATEST_NVM}/bin" ]; then
    export PATH="${HOME}/.nvm/versions/node/${LATEST_NVM}/bin:${PATH}"
  fi
fi
unset ELECTRON_RUN_AS_NODE

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${ROOT_DIR}"

if ! command -v node >/dev/null 2>&1; then
  echo "[!] 未检测到 Node.js，请先安装 Node.js >= 22（推荐：brew install node）"
  read -r -p "按回车键退出..."
  exit 1
fi

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "${NODE_MAJOR}" -lt 22 ]; then
  echo "[!] 当前 Node.js 版本为 $(node -v)，需要 Node.js >= 22（推荐：brew upgrade node）"
  read -r -p "按回车键退出..."
  exit 1
fi

echo "✦ 启动 T3 Code 并挂载 T3 Claude Style..."
if ! node "${ROOT_DIR}/bin/cli.js" launch --detach; then
  echo ""
  echo "[!] 启动失败，请检查 T3 Code 是否已安装在 /Applications 或设置环境变量 T3_APP_PATH。"
  read -r -p "按回车键退出..."
  exit 1
fi

echo "[✓] 已启动 T3 Code 并开启后台自动美化守护！"
sleep 1.5
