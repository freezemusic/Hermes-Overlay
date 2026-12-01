# 給協作者與代理

改 Hermes Overlay 之前先讀根目錄的 [REQUIREMENTS.md](REQUIREMENTS.md) 同 [SPEC.md](SPEC.md)。REQUIREMENTS.md 係驗收依據。同 SPEC.md 衝突時以 REQUIREMENTS.md 為準。SPEC.md 係實作細節。

每一項改動完成前，逐條核對受影響的條文：行為要符合規格，測試要能對上條號。與 README、註解或較早的說明衝突、而且 REQUIREMENTS.md 冇覆蓋時，以 SPEC.md 為準。

每一次改動都要重核 REQUIREMENTS.md §1–§11。commit message 或報告必須列出今次修咗同重新驗過嘅項目 ID。

未獲明確要求，不要建立 git tag 或 GitHub Release。

## Pull request 證據

每個 PR（包括代理開嘅）描述一定要有下面兩段。Workflow **Evidence** 嘅 job `pr-body` 會檢查；未填、只留 HTML 註解、或者範本原句，都算失敗。

1. **條文 / Requirements**：寫低覆蓋嘅 REQUIREMENTS.md 條號（`R-CT-01` 呢種）同／或 SPEC.md 章節（`SPEC §11`、`SPEC.md §3.6`）。冇產品條文就寫 `none`，並用一句話講原因。
2. **證據 / Evidence**：至少一項。測試要寫低測試檔名（例如 `src/foo.test.js`、`scripts/foo_test.rs`）或者 `npm test`／`cargo test`，而且係改前失敗、改後通過。UI 改動就附截圖或短片（`.png`、`.jpg`、`.webp`、`.gif`、`.mp4`、`.webm`，或者寫明「截圖」「錄影」）。

## 自動合併

冇碰到 `.github/CODEOWNERS` 入面路徑嘅 PR，workflow **Auto-merge** 會喺下面全部成立時開 **squash auto-merge**：

- 目標分支係預設分支
- 最後一次 push 至少 60 分鐘之前。GitHub 嘅 `pushedDate` 喺呢個 repo 係空，所以用 head SHA 上最早嗰個 check run 嘅 `started_at`（GitHub 喺 CI 開始時寫低，通常係 push 之後幾秒；重跑唔會挪後）。唔用 git committer date，因為作者可以改。排程每 15 分鐘行一次，所以實際大約係 60–75 分鐘，再加上 GitHub 排程延遲
- `pr-body` 同現有 CI（`test`、`linux-build`、`windows-nsis`、`windows-clickthrough`）都完成而且通過，ruleset 額外要求嘅檢查亦都通過
- 描述有齊上面兩段
- 冇 `hold` 標籤
- 冇人 Request changes
- `main` 已經有下面嘅 code owner 規則同必過檢查。未設定之前，workflow 唔會開 auto-merge

有碰到受保護路徑就一定要 @freezemusic 審。即使已經批准，workflow 都會關掉 auto-merge；呢類 PR 要用人手撳合併。加 `hold` 標籤可以暫停。Auto-merge 用預設分支上嘅 workflow，唔會 checkout PR head。

`npm test` 用 `src/*.test.js` 同 `scripts/*.test.js`。新測試檔唔使改 `package.json`；改依賴先要改 manifest，而 manifest 係 CODEOWNERS 路徑。

## 倉庫設定（要人手改）

下面嘅開關唔可以靠檔案改。寫呢段時（2026-12-01）：`allow_auto_merge` 係關，`allow_squash_merge` 係開，`GET /repos/freezemusic/Hermes-Overlay/rules/branches/main` 回空陣列。Workflow permissions 用呢個 token 讀係 403，要你喺設定頁確認。Squash 合併如果由 `GITHUB_TOKEN` 做，唔會再開 `push` workflow。Release workflow 只係 tag 同 `workflow_dispatch`，唔受影響。唔好加 PAT。

**Settings → General → Pull Requests**

- **Allow squash merging**：保持開。
- **Allow auto-merge**：打開。
- 唔好開 **Require merge queue**。開咗嘅分支唔再用 Allow auto-merge 呢個開關。
- **Allow merge commits** 同 **Allow rebase merging** 可維持現狀。Workflow 每次都指定 squash。

**Settings → Actions → General → Workflow permissions**

- 揀 **Read and write permissions**。Workflow 檔入面嘅 `permissions` 唔可以超過呢個上限。
- **Allow GitHub Actions to create and approve pull requests**：預設唔使開。只有 `gh pr merge --auto` 回 `Resource not accessible by integration` 先至打開。呢套流程唔用 token 去批准 PR。

**`main` 用 ruleset 或者 classic branch protection，兩邊揀一邊。** 唔好再疊一條把 Required approvals 設成 1 或以上嘅規則。`GITHUB_TOKEN` 唔可以批准 PR，所以 approvals ≥ 1 會令非核心 PR 永遠自動合併唔到。

Ruleset：**Settings → Rules → Rulesets → New branch ruleset**

- **Ruleset Name**：`main`
- **Enforcement status**：**Active**
- **Target branches**：Include default branch，或者 Include by pattern `main`
- **Bypass list**：留空。唔好把 `github-actions[bot]` 放入 bypass。
- **Restrict deletions**：開（預設）
- **Block force pushes**：開（預設）
- **Require a pull request before merging**
  - **Required approvals**：`0`
  - **Require review from Code Owners**：開
  - **Require approval of the most recent reviewable push**：關
  - **Dismiss stale pull request approvals when new commits are pushed**：關
  - **Require conversation resolution before merging**：關。未解決嘅討論會擋住 auto-merge。
  - **Additional approval for unattributed Copilot pull requests**：Required approvals 係 0 時冇作用，可維持預設。
- **Require status checks to pass before merging**
  - **Require branches to be up to date before merging**：開。PR 落後就唔合併；Update branch 係一次新 push，60 分鐘會重新計。
  - 必過檢查用 check run 嘅 `name`（呢個 repo 而家係呢啲名，唔係 `CI / test`）：`test`、`linux-build`、`windows-nsis`、`windows-clickthrough`、`pr-body`
  - `pr-body` 要 Evidence workflow 喺呢個 repo 跑過至少一次先會出現喺選擇器。
  - 唔好加 `auto-merge`。

Classic branch protection：**Settings → Branches → Add branch protection rule**（或 **Add classic branch protection rule**）

- **Branch name pattern**：`main`
- **Require a pull request before merging**（文件亦叫 **Require pull request reviews before merging**）
  - **Required number of approvals before merging**：`0`。如果呢個下拉選單去唔到 0，改用上面嘅 ruleset。
  - **Require review from Code Owners**：開
  - **Require approval of the most recent reviewable push**：關
  - **Dismiss stale pull request approvals when new commits are pushed**：關
  - **Require conversation resolution before merging**：關
- **Require status checks to pass before merging**
  - **Require branches to be up to date before merging**：開
  - 同一組五個檢查：`test`、`linux-build`、`windows-nsis`、`windows-clickthrough`、`pr-body`
- **Do not allow bypassing the above settings**：關。咁樣你仍然可以人手合併受保護路徑。`github-actions` token 唔係 admin，繞唔到。
- **Restrict who can push to matching branches**：關。開咗又冇把 bot 列入允許名單，auto-merge 會失敗。個人 repo 可能冇呢個選項。
- **Allow force pushes**：關
- **Allow deletions**：關
- 唔好開 **Require merge queue**

CODEOWNERS 喺未開 **Require review from Code Owners** 之前只會請求審查，唔會擋住合併。`@freezemusic` 要有 write（repo owner 已經有）。

`hold` 標籤由 Auto-merge workflow 建立。加上去就暫停；除咗之後，下一次符合條件嘅 run 先會再開 auto-merge。

Auto-merge workflow 要呢個 PR 合併入 `main` 之後先至會跑。規則未出現喺 `GET /repos/freezemusic/Hermes-Overlay/rules/branches/main` 之前，佢會拒絕開 auto-merge。
