#!/usr/bin/env bash
# 增量部署：默认全部前端；-b 后端；-a 前后端；也可指定一个或多个相对路径。
set -Eeuo pipefail
trap 'status=$?; printf "部署失败（第 %s 行，退出码 %s）。\n" "$LINENO" "$status" >&2; exit "$status"' ERR

HOST="root@106.14.218.12"
KEY="$HOME/.ssh/id_ed25519"
SSH_OPTS=(-o ConnectTimeout=10 -o StrictHostKeyChecking=yes -o BatchMode=yes -i "$KEY")
PROJECT_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
cd -- "$PROJECT_ROOT"

fail() { printf '%s\n' "$1" >&2; exit 2; }
selected=()
restart_backend=false
has_frontend=false
arcade_excludes=()
shopt -s nullglob

case "${1:-}" in
    -b|-a)
        [[ $# -eq 1 ]] || fail "-b / -a 不可与文件参数混用。"
        [[ "$1" != -a ]] || selected+=(frontend)
        backend_files=(backend/*.py)
        [[ ${#backend_files[@]} -gt 0 ]] || fail "没有找到后端 Python 文件。"
        selected+=("${backend_files[@]}")
        restart_backend=true
        ;;
    "") selected=(frontend) ;;
    *)
        for supplied in "$@"; do
            case "$supplied" in
                frontend|frontend/*|backend/*) relative="$supplied" ;;
                -*) fail "不支持的选项：$supplied" ;;
                *) relative="frontend/$supplied" ;;
            esac
            selected+=("$relative")
        done
        ;;
esac

# 先检查所有参数，防止传到一半才发现路径无效；不上传链接指向的外部文件。
for relative in "${selected[@]}"; do
    [[ "$relative" != *$'\n'* && "$relative" != *$'\r'* ]] || fail "路径不能包含换行。"
    [[ -e "$relative" ]] || fail "找不到：$relative"
    resolved="$(realpath -- "$relative")"
    case "$resolved" in
        "$PROJECT_ROOT/frontend"|"$PROJECT_ROOT/frontend/"*) has_frontend=true ;;
        "$PROJECT_ROOT/backend/"*) restart_backend=true ;;
        *) fail "仅允许部署 frontend / backend 内的文件：$relative" ;;
    esac
    [[ "$relative" != /* && "/$relative/" != */../* && "/$relative/" != */./* ]] || fail "请使用不含 . 或 .. 的项目相对路径。"
    [[ ! -L "$relative" ]] || fail "不部署符号链接：$relative"
    [[ -z "$(find "$relative" -type l -print -quit)" ]] || fail "目录包含符号链接：$relative"
done

# 只读取有界的游戏 QA 规则区块；绝不把全局 Docker 规则或 ! 例外传给 tar。
# 本地检查必须早于任何 SSH，后端单独部署不需要前端规则文件。
if "$has_frontend"; then
    [[ -f .dockerignore ]] || fail "缺少 .dockerignore，无法检查小游戏发布范围。"
    in_arcade_block=false
    arcade_begin=false
    arcade_end=false
    while IFS= read -r rule || [[ -n "$rule" ]]; do
        rule="${rule#"${rule%%[![:space:]]*}"}"
        rule="${rule%"${rule##*[![:space:]]}"}"
        if [[ "$rule" == '# BEGIN ARCADE_QA_EXCLUDES' ]]; then
            ! "$arcade_begin" || fail "小游戏 QA 规则区块重复。"
            arcade_begin=true
            in_arcade_block=true
        elif [[ "$rule" == '# END ARCADE_QA_EXCLUDES' ]]; then
            "$in_arcade_block" || fail "小游戏 QA 规则区块结束标记无效。"
            in_arcade_block=false
            arcade_end=true
        elif "$in_arcade_block"; then
            [[ -n "$rule" && "$rule" != \#* ]] || continue
            [[ "$rule" =~ ^frontend/games/[A-Za-z0-9_./*?-]+$ && "/$rule/" != */../* && "/$rule/" != */./* && "$rule" != *//* ]] || fail "小游戏 QA 规则越界或格式无效：$rule"
            arcade_excludes+=("--exclude=$rule")
        fi
    done < .dockerignore
    "$arcade_begin" && "$arcade_end" && ! "$in_arcade_block" && [[ ${#arcade_excludes[@]} -gt 0 ]] || fail "小游戏 QA 规则区块缺失或为空。"
fi

if "$restart_backend"; then
    printf '先检查服务器 JWT 配置（不显示密钥）。\n'
    ssh "${SSH_OPTS[@]}" "$HOST" '/opt/blog/.venv/bin/python -' <<'BLOG_JWT_CHECK'
from dotenv import dotenv_values
secret = (dotenv_values('/opt/blog/.env').get('JWT_SECRET_KEY') or '').strip()
if not secret or secret == 'blog-dev-secret-key-change-in-production':
    raise SystemExit('服务器尚未配置独立 JWT_SECRET_KEY，已停止部署；请先补全配置。')
BLOG_JWT_CHECK
fi

printf '准备上传 %s 个文件或目录。\n' "${#selected[@]}"
ssh "${SSH_OPTS[@]}" "$HOST" 'mkdir -p /opt/blog/frontend /opt/blog/backend'
# tar 保留相对目录层级并递归包含 vendor；远端命令不拼接用户传入的路径。
tar "${arcade_excludes[@]}" -cf - -- "${selected[@]}" | ssh "${SSH_OPTS[@]}" "$HOST" 'tar -xf - -C /opt/blog'
if "$restart_backend"; then
    printf '文件已上传，等待服务重启和健康检查。\n'
    ssh "${SSH_OPTS[@]}" "$HOST" 'systemctl restart blog.service && systemctl is-active --quiet blog.service && curl --fail --silent --show-error --retry 30 --retry-delay 1 --retry-connrefused --retry-max-time 60 --max-time 5 http://127.0.0.1:8000/api/v1/health >/dev/null'
fi
printf '部署完成。\n'
