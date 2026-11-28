#!/usr/bin/env bash
set -euo pipefail

# Ensure Homebrew / nvm / fnm / Volta / mise / asdf / MacPorts Node.js binaries are discoverable from Finder double-click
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

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${ROOT_DIR}"

if ! command -v node >/dev/null 2>&1; then
  echo "[!] 未检测到 Node.js，请先安装 Node.js >= 18（推荐：brew install node）"
  read -r -p "按回车键退出..."
  exit 1
fi

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "${NODE_MAJOR}" -lt 18 ]; then
  echo "[!] 当前 Node.js 版本为 $(node -v)，需要 Node.js >= 18（推荐：brew upgrade node）"
  read -r -p "按回车键退出..."
  exit 1
fi

echo "✦ 启动 T3 Code 并挂载 T3 Claude Style..."
if ! node "${ROOT_DIR}/bin/cli.js" launch --detach; then
  echo ""
  echo "[!] 启动或注入未完成，自动输出诊断信息供排查："
  echo ""
  node "${ROOT_DIR}/bin/cli.js" doctor || true
  echo ""
  echo "提示：若 T3 Code 安装在自定义路径，可在终端执行："
  echo "  T3_APP_PATH=\"/Applications/T3 Code (Beta).app\" node \"${ROOT_DIR}/bin/cli.js\" launch --detach"
  read -r -p "按回车键退出..."
  exit 1
fi

echo "[✓] 已启动并美化 T3 Code，后台守护进程已就绪！"
sleep 2
