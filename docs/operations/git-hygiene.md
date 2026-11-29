# Git 卫生：分支 / 引用 / 检查点清理

> 这份文档解决一个反复出现的问题：**干完活之后，本地会攒下一堆看不见的引用**。
> 2026-11-29 实测清理前：6 个已合并的 `origin/*` 缓存引用、2 个 agent 检查点引用、1050 个松散对象。

## 1. 为什么会攒出来

| 来源 | 说明 |
| --- | --- |
| **远端分支删除后本地缓存还在** | `gh pr merge --delete-branch` 删的是远端分支；本地 `origin/*` 只是缓存，必须 `git fetch --prune` 才会消失。没跑就是一直留着 |
| **凭据过期时删除静默失败** | 2026-11-28 出现过：`failed to delete remote branch: HTTP 401`，远端分支其实还在，本地缓存也留着 |
| **squash 合并让「已合并」看不出来** | `git branch --merged main` 对 squash 分支无效（提交被压成一个新提交，原分支的 commit 不在 main 历史里）→ 容易误判为"还没合" |
| **AI 编辑器 / agent 检查点** | Cline 等工具会写 `refs/cline/checkpoints/<session>/<run>`、`refs/agents/<uuid>/checkpoints/turn/<n>`，用于撤销。不推送、不参与构建，但会让 `git for-each-ref` 变长 |
| **临时验证分支 / stash** | 手动 `git branch xxx main` 做连通性测试、`git stash` 忘 pop 等 |
| **两个 agent 共用一个工作区** | 另一个 agent 会切分支、提交、合并，你的 `git status` 与分支列表就会莫名变化（见第 5 节） |

## 2. 每次任务收尾必查（30 秒）

```powershell
git status -sb                      # 期望：## main...origin/main（甲方无 ahead/behind，工作区无改动）
git branch -a                       # 期望：只有 main + origin/main + origin/HEAD
git stash list                      # 期望：空
git for-each-ref --format='%(refname)' | Where-Object { $_ -notmatch '^refs/(heads|remotes|tags)' }
                                    # 期望：空（这里出现 refs/agents/*、refs/cline/* 就是检查点残留）
git ls-remote --heads origin        # 期望：只有 refs/heads/main
```

任何一条不符合，按第 3 节清理，再重新跑一遍。

## 3. 清理命令

```powershell
# ① 同步远端真实状态，顺手删掉已不存在的 origin/* 缓存
git fetch --prune origin

# ② 删掉本地已合并但没清理的分支（squash 合并的分支只能靠 -D）
git branch --merged main | Where-Object { $_ -notmatch '^\*' } | ForEach-Object { git branch -d $_.Trim() }

# ③ 删掉 agent / 编辑器检查点引用（本地撤销用，删了不影响代码与仓库）
git for-each-ref --format='%(refname)' refs/agents refs/cline |
  ForEach-Object { git update-ref -d $_.Trim() }

# ④ 压缩松散对象（1050 个 → 0，仓库从 4.96 MiB 松散文件变成 1.5 MiB 打包）
git gc --quiet

# ⑤ 万一远端分支是"删失败"留下的，显式删一次
gh api -X DELETE repos/<owner>/<repo>/git/refs/heads/<branch>
```

> ⚠️ `git gc --prune=now` 会连 reflog 里还能找回的提交一起清掉；只想整理就**别加** `--prune=now`（默认保留两周宽限）。

## 4. 每次「改完代码」还要查的 4 件事（比 git 更重要）

| 检查 | 命令 / 方法 | 期望 |
| --- | --- | --- |
| 类型 / 文案 / 单测 | `npm run typecheck`、`npm run check:i18n`、`npm test` | 全绿（CI 也会跑，但本地先跑能省一轮） |
| 构建 | `npm run build`（改了 app/ 路由或 metadata） | 成功，且新增路由出现在路由表 |
| 部署后线上 | `curl -s https://offlineinvest.com/api/health` | `{"status":"ok","database":{"reachable":true}}` |
| 变量没丢 | `npx wrangler versions view <id> --name data-insider` | 7 个 Secret + 7 个 Environment Variable 都在 |

## 5. 两个 agent 共用一个工作区的注意事项

现象：另一个 agent（workbuddy 等）和你都在 `D:\AI_Projects\TideWhale` 里 `checkout` / `commit` /
`merge`，于是：

- 你看到的 `HEAD` 可能已经不是你以为的分支
- 两边同时改同一个文件，后写的会静默覆盖前面的
- 对方的 `git pull` / `git checkout` 会把你未提交的改动一起卷走

建议（挑一个）：

1. 给每个 agent 单独 `git clone` 一份（最干净）
2. 或者约定：各自只在自己的前缀分支干活（我 `feat/*`/`fix/*`/`chore/*`，对方 `cline/*`），动手前先 `git status` 确认没有别人的未提交改动

## 6. 2026-11-29 实测记录

```text
清理前：
  origin/chore/ci-and-deps、origin/ignore-agent-state、origin/toolchain-upgrade、
  origin/docs/correct-workers-builds-advice、origin/feat/ban-reason-and-seo、
  origin/fix/workers-builds-deploy        ← 6 个已合并分支的缓存引用
  refs/agents/8f74.../checkpoints/turn/0  ← 11-22 的 agent 基线检查点
  refs/cline/checkpoints/1795.../53       ← 当天的 cline 检查点
  loose objects: 1050（4.96 MiB）

执行：git fetch --prune origin → git update-ref -d ×2 → git gc --quiet

清理后：
  git branch -a   → * main / remotes/origin/main / origin/HEAD
  git ls-remote   → 只有 refs/heads/main
  loose objects   → 0（in-pack 2465，1.52 MiB）
```
