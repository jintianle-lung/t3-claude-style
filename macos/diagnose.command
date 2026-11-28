#!/usr/bin/env bash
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

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${ROOT_DIR}"

echo "✦ T3 Claude Style macOS 诊断工具"
echo "--------------------------------"
if ! command -v node >/dev/null 2>&1; then
  echo "[!] 未检测到 Node.js，当前 PATH=${PATH}"
  read -r -p "按回车键退出..."
  exit 1
fi

node "${ROOT_DIR}/bin/cli.js" doctor || true
echo ""
read -r -p "诊断输出完毕（可复制上方内容反馈排查），按回车键关闭窗口..."
