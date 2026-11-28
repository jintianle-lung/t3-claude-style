#!/usr/bin/env bash
set -euo pipefail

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

echo "✦ 启动 T3 Claude Style 前台热更新守护（按 Ctrl+C 停止）..."
node "${ROOT_DIR}/bin/cli.js" watch
