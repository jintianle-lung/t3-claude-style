#!/usr/bin/env bash
# T3 Claude Style — macOS / Linux One-Line Installer
# Usage: curl -fsSL https://raw.githubusercontent.com/jintianle-lung/t3-claude-style/main/scripts/install.sh | bash
set -euo pipefail

REPO_URL="https://github.com/jintianle-lung/t3-claude-style"
TAR_URL="${REPO_URL}/archive/refs/heads/main.tar.gz"
INSTALL_DIR="${HOME}/.t3-claude-style"

echo ""
echo "✦ 正在安装 T3 Claude Style..."

if ! command -v node >/dev/null 2>&1; then
  echo "[!] 未检测到 Node.js，请先安装 Node.js >= 22 (https://nodejs.org/)" >&2
  exit 1
fi

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "${NODE_MAJOR}" -lt 22 ]; then
  echo "[!] 当前 Node.js 版本为 $(node -v)，需要 Node.js >= 22。" >&2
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

if [ -n "${SAVED_CFG}" ]; then
  printf '%s' "${SAVED_CFG}" > "${INSTALL_DIR}/config.json"
elif [ ! -f "${INSTALL_DIR}/config.json" ] && [ -f "${INSTALL_DIR}/config.example.json" ]; then
  cp "${INSTALL_DIR}/config.example.json" "${INSTALL_DIR}/config.json"
fi

echo "[3/3] 检查运行状态..."
node "${INSTALL_DIR}/bin/cli.js" status || true

echo ""
echo "[✓] 安装完成！目录：${INSTALL_DIR}"
echo "    • 带 CDP 启动 T3 Code 并注入：node \"${INSTALL_DIR}/bin/cli.js\" launch"
echo "    • 开启 macOS 开机自启       ：node \"${INSTALL_DIR}/bin/cli.js\" autostart on"
echo "    • 无痕还原原生界面          ：node \"${INSTALL_DIR}/bin/cli.js\" remove"
echo ""
