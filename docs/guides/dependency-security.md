# 套件與 CI 供應鏈安全檢查

[文件中心](../README.md) · [CI/CD 照做手冊](ci-cd.md) · [專案現況](../project-status.md) · [瀏覽器版](dependency-security.html)

## 稽核範圍與結果

**2026-12-31：** `96082c8` 的開發工具完整鎖檔有 3 High、1 Moderate、2 Low，正式相依未列出公告。`83df58c` 僅在既有主版範圍內覆寫間接套件；沒有關閉掃描。查詢 npm 發布時間均超過 24 小時，保留原本的 minimatch 3.1.5。更新路徑及公告：

- Wrangler → Miniflare → ws 8.23.0 → 8.23.4：[記憶體耗盡](https://github.com/advisories/GHSA-rx28-c24h-x234)、[框架解析錯誤](https://github.com/advisories/GHSA-w7p6-25gg-jppr)。
- ESLint → @eslint/eslintrc → js-yaml 4.3.2 → 4.3.3：[資源耗盡](https://github.com/advisories/GHSA-2xrw-5p2q-h55j)。
- @typescript-eslint/typescript-estree → minimatch 11.0.10 → 11.0.31：[編譯消耗](https://github.com/advisories/GHSA-p9q2-3w37-w9wr)、[快取鍵](https://github.com/advisories/GHSA-49wm-jrhm-7jr8)、[預設值繼承](https://github.com/advisories/GHSA-2mvf-44v5-7m6v)。

`frontend/pnpm-lock.yaml`（原檔與提交一致）SHA-256 由 `e9e6a7503ab37a0a9e443bc2f0c6f2d1ec417f80d6c777e08e42ebff9ba52b0c` 變為 `3f31c5e86e14c240ead26a3cbc81f85f4659da62c8a35eba9041d99d534f55d4`。更新後 `pnpm audit:all`、`pnpm audit:prod` 未列已知漏洞；禁用安裝腳本的凍結安裝、Lint、測試、型別、建置、乾跑與[分支 CI](https://github.com/helloapple080/HsuFamily/actions/runs/52880474823) 通過。這是當日鎖檔與相容性驗證，並非保證沒有未知漏洞。

**2026-12-24（工作分支）：** 完整稽核列出 1 High、1 Moderate；正式相依僅 1 Moderate。測試環境 jsdom 引入的 [parse5 高風險公告](https://github.com/advisories/GHSA-wp8c-jm64-5g84)以 8.x 範圍覆寫從 8.0.1 修至 8.1.1；[Axios 中風險公告](https://github.com/advisories/GHSA-26pv-57r2-4g6r)將最低版本調至 1.22.0，鎖檔從 1.21.1 更新至 1.23.0。保留 24 小時發布緩衝與禁止安裝腳本，凍結安裝後重跑完整與正式稽核均未列已知漏洞。這是依賴檢查，不是遭入侵的證據。發布狀態看[專案現況](../project-status.md)。

**2026-12-19 追加檢查（本機）：** 同一則 [semver 中度公告](https://github.com/advisories/GHSA-rfgr-cjwv-66j6) 影響鎖檔內兩個版本。沿用 pnpm 覆寫限制，分別修至 6.3.2 和 7.8.6，不新增服務。重建鎖檔，停用安裝腳本並以凍結鎖檔安裝；`pnpm audit` 與 `pnpm audit:all` 均未列出已知漏洞。建置與測試見[專案現況](../project-status.md)，不代表線上已更新。

前一輪於 2026-12-07（台北）檢查 Cloudflare 工作分支：先量測鎖檔現況，再修受影響的開發及 CI 工具、重掃、重跑三種建置。這是本機稽核，不是已部署站的掃描或入侵調查；未變更帳戶、雲端資源或家族資料。

| 範圍 | 修正前 | 修正後 |
| --- | --- | --- |
| npm 正式相依（含間接及選用套件） | 無已知公告 | 無已知公告 |
| npm 完整相依樹（含開發、測試、建置） | 1 Critical、23 High、26 Moderate、4 Low | 無已知公告 |
| pnpm CLI（分開比對，未計入上兩列） | 10.33.0：npm 回報 11 High、7 Moderate | 11.29.0：npm 未回報公告；也涵蓋此輪另核對的上游修補 |

數字是稽核回傳的公告條目數，不代表同數量的獨立漏洞或可利用路徑。這批套件公告落在開發與建置範圍，不能據此說線上 Worker 存在同樣問題。

## 修復與防止再發

| 項目 | 修正與參考 |
| --- | --- |
| Vite、Vitest 與 coverage | Vite `8.1.5 → 8.1.7`；Vitest 與 coverage 一起升到 `4.1.12`。例如 [Vite 開發工具公告](https://github.com/advisories/GHSA-587h-7wmj-h5pm)。 |
| 間接套件 | 鎖檔更新並以範圍限制 `@humanfs/node`、`minimatch`、`brace-expansion`、`cross-spawn`、`js-yaml`、`undici`；實際版號以工作區設定和鎖檔為準。代表公告：[cross-spawn](https://github.com/advisories/GHSA-ghv9-86vm-4v8m)。沒有為清空報表而排除公告。 |
| pnpm 與安裝限制 | `10.33.0 → 11.29.0`，涵蓋 [v10 分支的路徑修補](https://github.com/pnpm/pnpm/releases/tag/v10.34.9) 和 [11.28.1 修正的解壓資源耗盡](https://github.com/pnpm/pnpm/security/advisories/GHSA-8phr-vrxr-cgqc)。依 [pnpm v11 設定](https://pnpm.io/11.x/settings) 限制新解析版本的發布時間（至少 24 小時）和非一般登錄站來源的間接套件。關閉指令隱式安裝，先掃鎖檔；再明確依鎖檔安裝並禁止安裝腳本。24 小時只是緩衝，不是信任保證。 |
| GitHub Actions、Trivy 與 Pages | 外部 Actions 固定完整提交 SHA；Checkout 不將憑證保留給後續一般步驟。Trivy 固定 CLI 版本。Pages 保留 `.nojekyll`，同時禁止其他隱藏檔進入公開產物。重跑方式見 [CI/CD 照做手冊](ci-cd.md)。 |

## 本機驗證與發布前要做什麼

- Node.js `22.23.5`（核對官方校驗和）與 pnpm `11.29.0`：確認乾淨目錄可先掃鎖檔、不會建立 `node_modules`，再依鎖檔安裝。Lint、TypeScript、172 項測試、Vite／Worker、Next.js 回退版與私人路由、CSP 皆通過。隔離設定乾跑只有 D1 與三個身分／來源設定；Pages 產物封裝保留 `.nojekyll`，額外隱藏項目會被拒。
- Trivy `0.77.0`：對 Git 來源工作快照掃描套件（含開發相依）與機密，無 High／Critical 相依發現；未掃本機私密設定或雲端資料。CycloneDX SBOM 是元件清單，不是安全認證。
- ESLint 已更新至 `9.39.5`，但 [9.x 已結束支援](https://eslint.org/version-support/)。現用 Next.js lint 組合仍有外掛未支援 ESLint 10；等上游相容再升主版，不強制覆寫相容性或關閉規則。
- [Node.js 12 月安全更新](https://nodejs.org/en/blog/vulnerability/december-2026-security-releases/)後的本機複驗見[專案現況](../project-status.md)。發布前仍須核對 22.x 最新安全版；CI 已要求取最新 22.x 修補。歷史套件稽核不能代表今天的公告狀態，也不涵蓋 Node.js 或 Cloudflare 託管執行環境。
- 前次本機稽核時未推送。2026-12-21 工作分支 `90bccb4` 的 [CI](https://github.com/helloapple080/HsuFamily/actions/runs/50653745528) 完成鎖檔稽核、Trivy 與 SBOM 產製。另下載並解析 `sbom.cdx.json`：CycloneDX 1.7，含 699 個元件，semver 為 6.3.2、7.8.6。這不是已部署證明。掃描資料庫會變動；之後新增或升級相依，重跑 `pnpm audit:all` 並核對上游公告和鎖檔差異，不跳過 High／Critical。
