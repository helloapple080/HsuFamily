# 許氏入口網 CI/CD：從改程式、檢查到部署與回復

[專案現況](../project-status.md) · [開發者手冊](developer.md) · [家人使用手冊](user.md) · [Cloudflare 實作紀錄](cloudflare-staging.md) · [套件安全](dependency-security.md) · [瀏覽器版](ci-cd.html)

CI 是「送出程式後自動檢查」；CD 是「把通過檢查的版本交付到網站」。**在這個專案，CI 綠燈不等於私人站已更新。** 目前保留 Cloudflare Workers Free＋Access＋D1；不新增部署權杖、不接 R2／Images、不切換正式站。Vercel／Supabase 只保留作回退評估，不是這條發布流程；Resend 和自訂網域目前不用。

## 1. 先認清三個目的地

1. **工作分支 `codex/cloudflare-react`：** 推送會跑程式檢查，不會發布公開展示或私人站。程式和本文以這個分支為準，`main` 不是同一個版本。
2. **公開 [GitHub Pages 展示站](https://helloapple080.github.io/HsuFamily/)：** 對 `main` 送出 PR 會組建及檢查展示；只有程式推到 `main` 且組建成功，才自動部署。永遠只放虛構資料、唯讀、不含登入或私人 API。不要為了更新私人測試站推送 `main`。
3. **私人 [Cloudflare 測試站](https://hsu-family-staging.helloapple080.workers.dev/)：** 維運者確認 CI 綠燈後，用本機 Wrangler 手動發布；Access 白名單、D1、Worker 都是測試專用。沒有 GitHub → Cloudflare 自動部署，也沒有正式切換。

## 2. 第一次準備與日常開發

準備 Git、Node.js 22 的最新版安全修補；pnpm 以 `frontend/package.json` 的 `packageManager` 為準。GitHub CLI 選用，不裝也能從 GitHub Actions 頁查結果。已在專案資料夾就跳過 `git clone`。切分支前先看 `git status`，保留自己的未提交變更。

```sh
git clone https://github.com/helloapple080/HsuFamily.git
cd HsuFamily
git switch codex/cloudflare-react
git pull --ff-only
cd frontend
node --version
corepack enable pnpm
pnpm --version
```

若 `pnpm --version` 不是專案鎖定版本，或機器沒有 Corepack，核對 `packageManager` 後，按 [pnpm 官方安裝說明](https://pnpm.io/11.x/installation)安裝該版本再確認。同一個工作樹首次換 pnpm 主版時，套件管理器可能重建可重新安裝的 `node_modules`；若要保留舊版本環境，在另一個工作樹安裝，不要為了排除版本錯誤重生鎖檔。

在 `frontend` 執行：

```sh
pnpm audit:all
pnpm install --frozen-lockfile --ignore-scripts
pnpm lint
pnpm test
pnpm exec tsc --noEmit
pnpm check:cloudflare
pnpm build
pnpm test:csp
pnpm build:pages && pnpm test:pages
```

每行都應成功才繼續。`check:cloudflare` 在本機產生 Vite 靜態檔、檢查按鈕／邊框等主題色和深色變體確實出現在 CSS，再做 Worker 打包乾跑，不會部署。改介面時另用瀏覽器檢查深淺色和桌面／手機尺寸；若主題樣式檢查失敗，先確認 `globals.css` 將現有色票連到 Tailwind 的語義類別。 `build` 是檢查 Next.js 回退版，`build:pages` 則產生唯讀展示。若只改文件，專案根目錄另跑 `ruby docs/guides/render.rb`、`ruby docs/guides/render.rb --check`、`git diff --check`，Markdown 與對應 HTML 要一起提交。

要單獨重跑 Cloudflare 私人 API 的權限演練，在 `frontend` 執行：

```sh
pnpm test edge/tests/access-lifecycle.test.ts
```

確認該檔全部通過，包括月曆摘要只給核准家人且不含備忘全文、唯讀拒寫、未核准拒讀、停權後舊權杖拒讀、管理員跨站寫入遭拒，以及備忘權限、筆數限制、日期和舊客戶端相容性。測試使用合成簽章權杖、實際 Worker API 與 [Wrangler 本機 D1](https://developers.cloudflare.com/workers/wrangler/api/#getplatformproxy)。完整 `pnpm test` 和 CI 都會執行；不需真實信箱或雲端 D1，也不算真人登入或手機驗收。

改完用 `git status`、`git diff` 確認只有這次的檔案，再用 `git add <這次修改的實際檔案>`、英文 Conventional Commit 訊息提交，最後執行 `git push origin codex/cloudflare-react`。不要加入 `.env`、`wrangler.staging.local.jsonc`、權杖、D1 匯出、驗證碼、信箱或原始照片。新開的一般工作分支不在 CI 的推送名單裡；若要走 PR 檢查，先核對目標為 `main`，但不要未經驗收就合併。

### 圖文手冊如何更新

1. 先核對[專案現況](../project-status.md)。只改對應 Markdown；家人操作放 `user.md`，帳號、費用與交接放 `owner.md`。未上線畫面要標示為預覽。
2. 只用本機合成資料截圖，不截取登入憑證、地址或真實家人。將 PNG 放入 `docs/guides/images/`，每張圖以獨立一行的 Markdown 圖片語法加入，路徑如 `images/home.png`，替代文字說明所在畫面和要按哪裡。
3. 依本節指令產生及檢查 HTML。在手機寬度打開家人手冊，試點「本頁目錄」並展開「看圖」。提交或複製時保留圖片相對路徑，單獨傳 HTML 會缺圖；勿提交瀏覽器暫存及測試紀錄。

## 3. 在 GitHub 看結果與排除失敗

### GitHub CLI 憑證失效

這是 GitHub 的推送與查詢權限，不是家人的入口網登入，也不是 Wrangler 的 Cloudflare 憑證。先保存工作和未提交修改；使用 HTTPS 遠端且依賴 `gh` 認證時，在專案根目錄依序處理：

1. 執行 `gh auth status --hostname github.com` 核對是對此儲存庫有寫入權限的帳號。已登入但憑證失效時先試 `gh auth refresh -h github.com`。若刷新失敗，用 `gh auth login --hostname github.com --git-protocol https --web` 重新登入；帳號持有人在瀏覽器完成授權，不把驗證碼或權杖貼到對話。
2. 重跑 `gh auth status --hostname github.com`。只有當 `gh` 已正確登入、但 Git 仍使用不相符的 HTTPS 認證，才執行 `gh auth setup-git --hostname github.com`。若遠端使用 SSH，改查既有 SSH 身分，不擅自改遠端協定。
3. 看 `git status --short --branch`，確認目前是工作分支、準備推送的是已審閱的提交，再依本手冊推送。若仍被權限拒絕，到此停止，保留本機工作；不要直接用 Wrangler 繞過發布檢查。

參考：[重新登入](https://cli.github.com/manual/gh_auth_login) · [刷新授權](https://cli.github.com/manual/gh_auth_refresh) · [HTTPS Git 認證](https://cli.github.com/manual/gh_auth_setup-git)。

### 查自動檢查結果

打開 [Actions → CI](https://github.com/helloapple080/HsuFamily/actions/workflows/ci.yml)，用分支選 `codex/cloudflare-react`，點最新一筆，對照頁面上的提交 SHA 是否等於 `git rev-parse HEAD`。應看到 `Frontend`、`Supply Chain` 都綠燈。也可在已登入 `gh` 的專案根目錄執行：

```sh
gh run list --workflow ci.yml --branch codex/cloudflare-react --commit "$(git rev-parse HEAD)" --limit 5
# 把下方 123456789 換成上一行對應的執行編號；不是提交 SHA。
gh run watch 123456789 --compact --exit-status
```

**目前工作分支內有哪些自動化：**

- `.github/workflows/ci.yml`：推送 `main`、`codex/supabase-portal`、`codex/cloudflare-react`，或 PR 目標為 `main` 時執行。`Frontend` 取最新 Node 22 修補，先對完整鎖檔稽核（含開發和測試相依，阻擋 High／Critical），再依鎖檔安裝且不執行安裝腳本。接著跑 Lint、測試、Cloudflare 乾跑、Next.js 回退版、私人 API 路由、CSP 與 Pages 靜態產物。`Supply Chain` 用 Trivy 掃含開發在內的相依並阻擋 HIGH／CRITICAL，另輸出 CycloneDX SBOM；在該次執行頁下方 Artifacts 下載 `sbom-cyclonedx`，保留 30 天。SBOM 是元件清單，不是安全通過證明。
- `.github/workflows/codeql.yml`：`main` 的推送、以 `main` 為目標的 PR、以及預設分支每週排程會掃描 JavaScript／TypeScript；一般工作分支的 push 不會執行。從 [CodeQL 執行紀錄](https://github.com/helloapple080/HsuFamily/actions/workflows/codeql.yml)和 Security → Code scanning 查看；掃描執行成功不表示沒有告警。
- `.github/workflows/pages.yml`：在 `main` 的 push／PR 先稽核完整鎖檔，再測試、Lint、組建並驗證 `frontend/out`；只允許 `.nojekyll` 這一個隱藏檔。PR 不上傳、不發布。`main` 的 push 才上傳公開產物，交由 `github-pages` 環境部署。GitHub Settings → Pages → Source 為 GitHub Actions，部署權限只在 Pages 部署工作使用。
- `.github/dependabot.yml`：每週檢查 `frontend` 套件及 GitHub Actions 版本，開更新 PR；不會自行合併或發布。應檢查更新內容、鎖檔、CI 與安全結果再決定是否接受。

**紅燈怎麼辦：** 打開失敗的工作，先讀第一個失敗步驟。Lint／Test 紅燈，在本機跑同名指令重現；依賴稽核／Trivy 紅燈先確認套件或檔案，不要降低嚴重度門檻；Pages 紅燈先重跑 `pnpm build:pages && pnpm test:pages`，不要略過靜態檔驗證。如果只是網路或 runner 暫時錯誤，在同一執行頁選 **Re-run failed jobs**，或執行 `gh run rerun 123456789 --failed`。程式有問題則修好、提交新 SHA 再推，不要部署失敗或取消的版本。

**CI 版本維護（2026-11-17）：** 兩個 CI 工作都固定使用 `ubuntu-26.04`，避免隨 [GitHub 的 `ubuntu-latest` 別名](https://github.com/actions/runner-images/issues/14748) 切換作業系統版本。`Upload SBOM` 更新到 [GitHub 官方 `upload-artifact` v7.0.2](https://github.com/actions/upload-artifact/releases/tag/v7.0.2)，以完整提交 SHA 固定；這個動作使用 Node.js 24，專案的建置仍用 Node.js 22。後續更新時，在工作分支推送，確認兩個 CI 工作通過，並下載該次的 `sbom-cyclonedx`，核對壓縮檔內有 `sbom.cdx.json`。不需要部署 Worker，也不影響 Pages 或 CodeQL 的設定。

GitHub Actions 以 [完整提交 SHA](https://docs.github.com/en/actions/reference/security/secure-use) 固定來源，不改成可移動的版本標籤。更新時核對官方 release 與 SHA 是否相符、看外層 Action 引用的其他 Action，並重跑對應工作。若只想檢查正式依賴，可用 `pnpm audit:prod` 釐清範圍，但不能取代 `pnpm audit:all`。

目前 `main` 未啟用強制通過檢查的分支規則；上面的綠燈是維運者必須手動把關的條件，GitHub 不會替你阻擋所有不合規合併。要變更合併規則時先核對實際回報的檢查名稱，並另外驗證 Pages 發布。

這是公開儲存庫，現有工作使用 GitHub 標準代管 runner，依 [GitHub Actions 計費說明](https://docs.github.com/en/billing/concepts/product-billing/github-actions)不收這類運算分鐘費。不要改用較大型付費 runner，也不要把資料或憑證放到公開日誌、產物或分支。

## 4. 私人測試站更新：只部署 CI 已通過的同一個 SHA

以下只適用於**已建立及保護的** `hsu-family-staging`。首次建立、設定 Access、確認 Free 方案，請照 [Cloudflare 實作紀錄](cloudflare-staging.md)；如果沒有 `wrangler.staging.local.jsonc` 或不是該帳戶，先停，不可改用共用 `wrangler.jsonc` 執行遠端部署。本節只有第 3 步會發布新程式；發布命令不會變更 D1 資料。資料庫升級需另外備份、驗證及執行；衝突演練限隔離資料。

1. 從乾淨工作樹確認 `git rev-parse HEAD` 是 Actions 綠燈的同一個 SHA。在 `frontend` 執行前置檢查；`whoami` 若未登入，才執行 `pnpm exec wrangler login`，由帳戶持有人在瀏覽器授權，再重跑。 先核對帳戶方案、當期費用及免費額度；不確定就停。下列指令逐行執行，任一步失敗都不要繼續。

```sh
git status --short
git rev-parse HEAD
git check-ignore wrangler.staging.local.jsonc
pnpm check:free
pnpm exec wrangler whoami
pnpm build:cloudflare
pnpm exec wrangler deploy --dry-run --config wrangler.staging.local.jsonc
pnpm exec wrangler deployments status --config wrangler.staging.local.jsonc
pnpm exec wrangler d1 migrations list DB --remote --config wrangler.staging.local.jsonc
```

2. 核對乾跑輸出：Worker 與 D1 名稱是 `hsu-family-staging`，資料庫綁定只有 `DB`，其他只有 Access／來源的三個變數；`preview_urls` 為 `false`，無 R2、Images、排程或自訂網域。抄下目前 Worker version ID 到私密維運筆記。若發現待套 D1 遷移，不要接著執行下方部署：先做測試備份和還原演練，確認新舊版本與資料結構相容，才依隔離手冊另行套用及驗證。純前端、文件更新不要重跑資料遷移。

   家庭首頁及保養版**必須先套用 `0005_household_maintenance.sql`**，不是純前端更新。照[隔離站手冊](cloudflare-staging.md)先在本機還原副本驗證欄位及版本，保留原備份，再核對唯一待套遷移、核准的資料庫、升級後筆數與完整性。重新跑第 1 步，待套為零才可往下。
3. 確認沒有要回復或升級的提示後，僅在真的有私站程式變更時執行發布。文件更新不必部署。

```sh
pnpm exec wrangler deploy --config wrangler.staging.local.jsonc
```

4. 用**無痕瀏覽器**開首頁，應先出現 Cloudflare 登入頁；再檢查下列無登入請求，預期兩行都是 `302`。不用 `-L`，也不要貼含暫時登入參數的完整回應標頭。

```sh
stage_url='https://hsu-family-staging.helloapple080.workers.dev'
curl -sS --max-time 15 -o /dev/null -w '%{http_code}\n' "$stage_url/"
curl -sS --max-time 15 -o /dev/null -w '%{http_code}\n' "$stage_url/api/hosted/auth/me"
```

5. 白名單管理員登入，確認身分正確；若沒有行事曆資料，預期顯示空白。家用備忘版本須驗證匿名 `/household`、`/api/hosted/household` 都回 `302`；登入後從底部導覽開啟，檢查表單的兩個選填日期欄和取消按鈕，無須寫入假資料。日期排序、跨年、寫入和唯讀先用本機隔離測試；真實家人帳號和手機鍵盤另驗。記下「日期／Git SHA／CI 連結／前後 Worker 版本／測試結果／仍未驗收項目」。CI 綠燈不能代替這些驗收。 新版從根網址確認五區與搜尋、月曆七欄及跨日定位、行程同行者、保養預覽與取消、受限 Drive 連結、日曆匯入、只有管理員看得到匯出。涉及寫入、下載或分享的測試先用隔離假資料；不在私人庫塞樣本。

6. 回退前先停寫、備份並保存新版變更；`0003` 建備忘表，`0004` 加日期，`0005` 加週期與歷史。舊版看不到全部欄位，還可能刪除整筆紀錄。只回退相容 Worker，維持停寫直到核對版本及資料，不刪欄位、不覆寫現有庫。

行程區間與月曆摘要不需要資料遷移。用本機隔離資料驗證跨月或跨年行程、只查行程結束當天仍找得到、備忘有到期日才出現。隔離站線上驗收時，匿名開啟 `/api/hosted/agenda` 應導向 Access；管理員可先確認搜尋欄、行程表單及月曆選日，沒有測試資料時不必寫入正式或臨時紀錄。

### 有改儲存或版本控制時：驗證舊編輯不會蓋掉新資料

1. 先在本機執行 `pnpm test edge/tests/access-lifecycle.test.ts` 核對版本衝突。若另有可丟棄且已核准的隔離資料，才用同一管理員開兩個頁籤，記下同一筆假規則的原始備註，兩頁都按「編輯」。舊的演練資料已移除，不補回、不拿家庭資料測試，也不為此另開站。
2. 兩頁各填不同備註（例如「驗收 A」、「驗收 B」）。先在 A 頁籤按「儲存規則」，確認清單顯示 A。接著在**未重新整理**的 B 頁籤儲存。
3. B 應看到「其他人已更新這筆資料」的衝突提示（HTTP `409`），表單保留 B 的草稿。重新整理 B 頁面後，清單應只看到 A，沒有 B。若要保留 B 草稿，請先複製再重新整理。
4. 在已重新整理的頁籤，用表單把備註改回原值，再重新開啟編輯核對。這是一次正常儲存，版本會再增加；不用手動下調版本。若看到不是這次演練寫入的內容，停止，不要覆蓋。這只驗證同筆資料的寫入衝突，不代替兩個帳號的權限驗收。

每次發布可直接複製這份紀錄格式（不放信箱、權杖或資料庫內容）：

```text
日期／環境：
Git SHA／CI 執行網址：
Worker 前一版本 → 新版本：
匿名與管理員驗證：
資料庫遷移／回復方式：
尚未驗收項目：
```

## 5. 公開展示發布與兩種回復

- **公開展示**：有意更新展示才走 PR 審查與 `main` 合併，先確認 PR 的 CI、Pages 建置與 CodeQL 檢查。合併後到 [Pages 工作流](https://github.com/helloapple080/HsuFamily/actions/workflows/pages.yml) 看 `Build Pages Demo`、`Deploy Pages Demo` 兩個工作，以首頁 `200`、`/HsuFamily/api/hosted/auth/me` `404` 再驗證。發布錯版時，用新的 PR 撤銷那次程式變更，再走同一路徑重新發布；不要強制推送或把私人出口改指到 Pages。
- **私人測試 Worker**：若只是程式錯版且 D1 相容，Cloudflare → Workers & Pages → `hsu-family-staging` → Deployments 選上次已驗證的版本，使用 Rollback；CLI 也可用下方命令。回復後重做匿名及管理員驗證。它回復的是程式、資產及版本設定，**不會把 D1 資料或 Access 政策倒回去**。[Cloudflare Worker 回復說明](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/)

```sh
pnpm exec wrangler deployments list --config wrangler.staging.local.jsonc
# 把 PREVIOUS_VERSION_ID 換成事前記錄、相容且已驗證的 Worker UUID，再確認提示。
pnpm exec wrangler rollback PREVIOUS_VERSION_ID --config wrangler.staging.local.jsonc
```

如果未登入居然看得到私人內容、目標接錯，或 D1 遷移無法回復，先停寫並關閉測試站的 `workers.dev` 路由。Access 登入保護要保留，預覽網址要保持關閉，不要為了讓畫面恢復而停用登入保護。先保全資料與紀錄，依 [Cloudflare 實作紀錄](cloudflare-staging.md)處理備份及隔離還原，不要自動覆蓋資料庫。

## 6. 歷次發布驗證紀錄

2026-12-24（台北時間）：比對 [286c935 的 CI](https://github.com/helloapple080/HsuFamily/actions/runs/51479440813)、遠端分支與乾淨副本。兩項 CI 成功，離線凍結安裝後重跑 232 項測試、Lint、型別及建置。確認免費方案與本期用量，`check:free` 與指定私人設定的乾跑通過，只有原 D1 和三個變數，無待套遷移。記下舊版後於 09:12 在原站發布，核對新版本與部署回報一致、流量 100%。未重跑 0005、變更權限或合併 `main`。匿名檢查及待驗事項見[專案現況](../project-status.md)。

2026-12-21（台北時間）：工作分支 [90bccb4 的兩項檢查](https://github.com/helloapple080/HsuFamily/actions/runs/50653745528) 均通過。比對遠端與乾淨副本的提交，離線依鎖檔安裝、測試及建置；核對免費方案、當期用量、單一 D1、Access、來源和舊版流量。保留雲端還原點、本機加密備份與前後版本紀錄。先在記憶體還原試套，才在目標 D1 執行唯一待套的 0005。核對筆數、版本、日期及索引後，01:46 更新同站 Worker，新版承接 100% 流量，未合併 main。匿名與管理員範圍見[專案現況](../project-status.md)。

2026-11-17（台北時間）：工作分支 `516fb08` 的 [CI](https://github.com/helloapple080/HsuFamily/actions/runs/43899310996) 已通過；公開展示的 [`main` 發布](https://github.com/helloapple080/HsuFamily/actions/runs/30146143974)及 [CodeQL 排程](https://github.com/helloapple080/HsuFamily/actions/runs/42736931107) 取自另一個提交 `bbe6168`，不算工作分支的 CodeQL 結果。重新驗證公開首頁 `200`／私人路徑 `404`、Cloudflare 匿名首頁／身分／拜拜 API `302`；測試 Worker 單一版本承接 100% 流量，D1 沒有待套遷移。本次文件更新不需要重新發布 Worker。

2026-11-19（台北時間）：家用備忘 `100bf80` 的 [CI](https://github.com/helloapple080/HsuFamily/actions/runs/44343814555) 通過，本機 157 項測試通過。隔離站已按第 4 節發布：先備份還原再套用 `0003_household_notes.sql`，重新核對備忘 0 筆及既有資料筆數；Worker `fb8f7f0f…` → `db82dcf4…`，匿名與管理員空白頁驗收通過。沒有合併 `main`、部署公開展示或切換正式站。仍待真機和另一核准家人帳號驗收；詳細操作見[隔離站紀錄](cloudflare-staging.md)。

先前隔離站的衝突演練：A 儲存後 D1 版本 `1 → 2`；B 被拒、草稿留在表單，D1 仍是版本 `2` 且保留 A。重新整理可見 A，還原空白備註後 D1 版本為 `3`。當時用的是一筆假規則；該演練資料目前已不在，不用補回。

2026-11-19（台北時間）：手機及備忘日期 `e09ccab` 的 [CI](https://github.com/helloapple080/HsuFamily/actions/runs/44351620775) 通過。依第 4 節備份還原後，只套用 D1 `0004_household_dates.sql`，遷移後待套數為 0，紀錄／照片／備忘皆 0 筆。隔離 Worker `db82dcf4…` → `c156f8c6…`，承接 100% 流量。未登入三路徑都回 `302`；原管理員實測手機尺寸下開關備忘表單，沒有寫入或擴大權限。未切換正式站、未連計費服務。

2026-11-27（台北時間）：活動月曆 `88fdefa` 的 [CI](https://github.com/helloapple080/HsuFamily/actions/runs/46004520144) 通過。依第 4 節先建置、乾跑並確認隔離 D1 沒有待套遷移，未執行遷移。隔離 Worker `c156f8c6…` → `ab34ea2f…`，新版承接 100% 流量。未登入開首頁、`/calendar` 或 `/api/hosted/auth/me` 仍導向 Access；以已登入的管理員在 Chrome 確認預設開啟「活動月曆」、可切換「拜拜日期」再切回、重新整理後仍預設月曆。沒有寫入家族資料，不改 Access、費用方案、正式站或公開展示。

查目前生效版本、待發布工作與未驗收項目，一律回[專案現況](../project-status.md)；本節只保留當次發布的證據。
