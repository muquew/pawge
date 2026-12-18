#!/usr/bin/env bash
# 一次性分支清理（2026-12-18 盘点，Linxi 已确认）。
# 先给 10 个旧分支各打一个 archive/<原分支名> 标签，全部推送成功后再删除这些远端分支。
# main、next、gh-pages 和仍在进行中的 PR 分支不在清单里，不会被动到。
# 每次删除都锁定到盘点时的提交：分支若在这期间有新提交，会被跳过并报告。
#
# 用法（需要对 muquew/pawge 有写权限的 git 登录）：
#   bash tools/maintenance/cleanup-branches.sh            # 只预览
#   bash tools/maintenance/cleanup-branches.sh --apply    # 真正执行
# 恢复某个分支：git push origin refs/tags/archive/<分支名>:refs/heads/<分支名>
set -uo pipefail

REMOTE=${REMOTE:-origin}
APPLY=0
[ "${1:-}" = "--apply" ] && APPLY=1

# 分支名 盘点时的提交
BRANCHES=(
  "claude/diag-site-ff-1797511347 4d23a196b4d77e445dd7cbc50e345e0267447887"
  "claude/p1-5-studio-1797322259 b599910a5916f4549f80246716a717e9b8faf9d1"
  "claude/p2-2-kit-skills-1797323789 6d8f86976e17b71529192da409e19615bda4c6d8"
  "claude/project-thread-oipnwk d67463a06c8fc5e6833b27c3073560d101ddc9e0"
  "docs/blueprint-0-to-1 d67463a06c8fc5e6833b27c3073560d101ddc9e0"
  "docs/bookmark-3d-modeling-spec 722559d4962072804b45c0593fecfca36af250c4"
  "docs/pet-3d-architecture 5a822250a5e625e743a088d5140209a0201a5120"
  "feat/3d-skeleton-demo 51248640803c3ceb6fa41dcce60e89a3a5381f22"
  "preview-test 33d4b13fba7a3c1f7ae2c22e8f49f0782185a7e5"
  "task/34.1-skeletal-kernel ba0fb23663b05e88378a859ce2f807cd9067c451"
)

run() {
  echo "+ $*"
  if [ "$APPLY" = 1 ]; then "$@"; fi
}

git fetch "$REMOTE" --prune --quiet || { echo "fetch 失败"; exit 1; }

echo "== 1/2 推送存档标签"
for row in "${BRANCHES[@]}"; do
  read -r b sha <<<"$row"
  if ! git cat-file -e "$sha^{commit}" 2>/dev/null; then
    echo "本地没有提交 $sha（$b），中止"; exit 1
  fi
  run git push "$REMOTE" "$sha:refs/tags/archive/$b" || { echo "标签 archive/$b 推送失败，中止，没有删除任何分支"; exit 1; }
done

echo "== 2/2 删除分支"
skipped=()
for row in "${BRANCHES[@]}"; do
  read -r b sha <<<"$row"
  run git push "$REMOTE" "--force-with-lease=refs/heads/$b:$sha" ":refs/heads/$b" || skipped+=("$b")
done

[ "${#skipped[@]}" -gt 0 ] && echo "跳过（分支有变动或已不存在）：${skipped[*]}"
if [ "$APPLY" = 1 ]; then
  echo "== 剩余分支"
  git ls-remote --heads "$REMOTE"
else
  echo "以上为预览。确认无误后加 --apply 执行。"
fi
