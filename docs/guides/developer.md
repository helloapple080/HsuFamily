# 許氏入口網開發與部署手冊

[文件中心](../README.md) · [專案現況](../project-status.md) · [家人手冊](user.md) · [CI/CD 照做手冊](ci-cd.md) · [瀏覽器版](developer.html)

## 私人入口網：Cloudflare／React＋Vite

React SPA 與 Worker 同源，瀏覽器只呼叫 `/api/hosted`。Access 擋在站點前方；Worker 還要獨立驗證 JWT 簽章、issuer、audience，查 D1 使用資格，所有寫入再驗同源；家族資料限管理員寫入，訂閱只允許本人更改自己的偏好。D1 不具 PostgreSQL RLS，也不直接提供瀏覽器存取；Worker 是授權邊界。管理員修改與刪除使用版本比對防止互蓋，寫入後重查資料，不做即時推播。

送改動、檢查 GitHub Actions、發布展示或更新隔離站，請照 [CI/CD 照做手冊](ci-cd.md)。本文描述程式能力，不代表相同功能已部署。

### 本機測試（不登入、不部署）

先照 CI/CD 手冊準備 Node.js 22 的最新安全修補與鎖定的 pnpm 版本。根目錄 `.nvmrc` 指定 CI 的主版本；若已有 nvm，可在根目錄執行 `nvm install`、`nvm use`。這個檔案不會自行安裝或切換 Node。下面是啟動 SPA 和本機 D1 的最短路徑。

```sh
cd frontend
pnpm audit:all
pnpm install --frozen-lockfile --ignore-scripts
pnpm lint
pnpm test
pnpm test:archive
pnpm check:cloudflare
pnpm exec wrangler d1 migrations apply DB --local
pnpm dev:cloudflare
```

`check:cloudflare` 建置 Vite、檢查主題樣式並乾跑 Worker 打包，不會部署。開啟 Wrangler 顯示的本機網址可查看網頁殼；私人 API 無驗簽設定回 503。沒有可部署的測試身分／驗簽後門。本機測試不構成上線許可。

macOS 若 Vitest 出現 `Cannot find native binding`，先找最內層錯誤。若是 `different Team IDs`，用 `node -p "process.execPath"` 檢查是否誤用桌面程式內建的 Node；改用獨立 Node 22，確認版本後再測。不需關閉簽章保護或刪除鎖檔。

### AI 接手與工作樹設定

在原始碼工作區，先看 `AGENTS.md`；`frontend/AGENTS.md` 內自動產生的 Next.js 說明只適用於涉及 Next.js 的工作。專案規則和工作流程放在 `.agents/rules/`、`.agents/workflows/`。需求明確的小改直接修正並驗證，重大取捨才另做設計。不要把「所有 Skill 都可用」解讀為每次要跑全部流程。

| 要處理的工作 | 到哪裡查 |
| --- | --- |
| 免登入驗證、手機備忘畫面 | `dev-start.md`、`frontend-rules.md`，先分清私人 SPA、共用頁、回退版與展示版。 |
| 審查 API 或處理多人衝突 | `code-review`、`error-handling`，確認身分、角色、來源、版本與錯誤碼。 |
| 跨年拜拜、閏月與小月 | `lunar-calendar`，沿用已測試的換算函式。 |
| Next.js 回退及靜態展示 | `nextjs-component`。展示建置暫移登入頁和代理檔，不能與其他 Next 建置或開發服務並行。 |

如有個人工作樹設定，先用 `git check-ignore .codex/config.toml` 確認不會提交，另行保管；勿把本機帳號、權限偏好或憑證加入版本庫。接手者的模型、權限及審核政策以各自實際設定為準。

驗證時從本專案新開工作，確認模型、推理及權限；改設定不等於已切換進行中的對話。要還原時，先保留本機檔案，再只移除想還原的欄位，重新開啟並確認繼承值。不要假設全域權限比工作樹更嚴格。沒裝 Codex 也可以照前節建置與測試。

### 家庭首頁、月曆和資料流（私人版）

- 私人站根路徑 `/` 由 `spa/home.tsx`、`useFamilyOverview` 組合既有查詢。以台北今天為第 0 天：逾期家務、進行中及當天項目歸「今天與待辦」；第 1–7 天含到期家務與所有拜拜；第 8–29 天只列活動、行程、生日。前兩區無拜拜，才另顯示至次年底最近一天的全部規則。定時活動按台北開始時間排序。台北跨日及切回前景會重算日期；單一來源失敗會標示、可重試，不冒充無資料。沒有背景輪詢。
- 搜尋只在送出時查詢。備忘位置依 `kind === 'household'` 和 ID 對照同一登入範圍已載入的備忘清單。讀取失敗、未填或無對應項目時只顯示標題；不顯示內文，不擴充搜尋 API、查詢次數或資料表。線上版本與驗收範圍以[專案現況](../project-status.md)為準。
- `FamilyCalendar`、`MonthGrid`、`AgendaDay` 用 `family-dates.ts` 合併日期，不複製資料。啟用成員才排生日，拜拜依規則、閏月及缺日判定；跨日行程含首尾，定時活動按台北日期。編輯重複活動影響整個系列。同行者從啟用成員挑選，保留當時名字，不連動改寫歷史。
- 定位：`/calendar#YYYY-MM-DD`、`#event-UUID`、`#worship`；行程、成員與備忘用各路徑加 `#UUID`。行程可用 `GET /api/hosted/itineraries/:id` 單筆讀取。成員與規則每頁 500 筆，以回應 `Portal-Next-Record` 接續 `?after=`，游標重複或超限則明確失敗。
- `edge/directory.ts`：兩個 POST 都驗同源、Access 與 D1。唯讀也可用 `/api/hosted/search`（1–80 字、每頁 20、關鍵字不進網址，只回分類、標題、ID 與分頁資訊；停用資料限管理員）。`/api/hosted/export` 限管理員，按 ID 讀 records／household，每頁 25 筆，含版本、修改時間及處理紀錄，不含帳號、建立者或照片。總計超過 5,000 筆或分頁內容合計超過 16 MiB、任一頁失敗即不建立下載檔。JSON 保留結構，CSV 加 BOM 和公式防護。跨頁非同一時間快照，請暫停編輯；不可取代 SQL 備份。
- 照片：`PrivatePhotos` 按需載入，`compress-photo.ts` 只在手機或電腦解碼原圖，以畫布重編碼至最長邊 1280、300,000 bytes 內。`gallery-jpeg.ts` 拒絕附帶中繼資料、不合規尺寸與不完整的基線 JPEG；這是結構檢查，不保證所有像素可解碼，也無法消除畫面本身透露的資訊。`DriveText` 只辨識特定 Drive 網址，既有相簿不搬移。
- `edge/gallery.ts`：`GET /api/hosted/photos/{kind}/{id}` 查清單，只有管理員需要全家用量。讀單張必須帶 `/{slot}?v={revision}`，同源登入、檢查父紀錄和可見性，私人回應不快取。`PUT` 原子預留總量和空位，KV 寫入成功才從 `pending` 切到 `ready`；`DELETE` 要帶照片版本 `If-Match`，先改 `removing` 再刪圖、釋放索引。中斷保留索引可清理。外鍵阻止刪除有照片的紀錄，回 `409 PHOTOS_ATTACHED`。重複活動用來源 ID；KV 未綁定時 SPA 不提供操作。不啟用舊 R2／Images 路徑。
- 個人提醒：`GET/PUT /api/hosted/reminders` 僅接受已登入家人自己的類別和家務提前天數，不接受信箱或他人 ID。預設關閉，修改綁定草稿原版本；停權、換信箱或身分異動由 `0006` 觸發器清空偏好。`calendar-file.ts` 仍支援下載單次 .ics，不同步或保證通知。
- 排程：`edge/access.ts` 以同一應用的簽章、issuer、audience、有效期及指定服務 Client ID 驗證機器 JWT，另要求空 sub 且無 email。只允許 `GET /api/hosted/digest`；家人 JWT 不可讀，機器 JWT 不能操作家族 API。`edge/digest.ts` 以台北日即時計數，不產生行事曆副本；上限為有效訂閱 50 人、每組候選查詢 500 筆，超過就拒絕整批。`scripts/family-mail.gs` 在私人 Apps Script 逐封寄送，預檢不寄信。設定及停用見[維運手冊](cloudflare-staging.md)。

### 原圖與備份（0007）

- `PrivatePhotos` 和 `usePrivatePhotos` 先保存預覽，再依單次勾選載入 `encrypt-original.ts`。瀏覽器以既有 jose 加密，JWE 採 RSA-OAEP-256 / A256GCM，版本為 kid。原圖限 4 MiB；失敗不重送預覽。Google 授權、備份私鑰都不進瀏覽器或 Worker。
- `edge/originals.ts` 僅接受管理員同源 `PUT /api/hosted/photos/{kind}/{id}/{slot}/original`：`application/jose`、`If-Match` 雙引號包住預覽 UUID、`X-Archive-Recipient` 必須與部署公鑰一致。檢查最近 48 小時內的雲端驗證、封裝、版本與 6 MiB 請求上限。Worker 看不到原圖，實際解密驗證在本機。D1 先原子占位與計算容量，再寫 KV `original/<revision>`。沒有原圖 GET。
- `portal_originals`：pending（待確認）→ ready（已暫存）→ removing（雲端獨立還原成功，清理暫存中）→ archived（只留備份與索引）。只有 archived 不占 KV 預算；其他狀態阻擋預覽移除。歸檔不會刪預覽。管理員照片清單另有公鑰、各張原圖狀態和 `portal_archive_status`；一般家人讀不到。
- `scripts/archive/`：cli 只負責設定及命令，cloudflare 操作 D1／KV，snapshot 用 age 和 SHA-256 建立、驗證與解密不可變檔案，drive 透過 rclone 只傳密文，workflow 負責驗收後清理。每日是整庫 SQL 加照片增量，不是交易日誌。備份先檢查 SQLite 外鍵、完整性、結構、JPEG 解碼與原圖認證標籤；雲端先核對密文，再於首次、每週完整或有待歸檔項目時獨立回讀。備份保留歷史，不是刪除同步。
- 本機測試需 Node 22、age 和 age-keygen。執行 `pnpm test:archive`，含錯誤金鑰、缺檔、授權設定、空間不足、同名檔、跨版本及完整還原流程。Drive 用測試替身，不能作為真實授權證據。實機設定、暫停與取回見[維運手冊](cloudflare-staging.md)。

### 獨立備援與管理頁（0008）

- 管理員首頁 → `/storage` → `useStorageSummary` → 同源 GET `/api/hosted/storage`。Access、D1 資格與角色檢查後，`edge/storage.ts` 同一批讀容量、數量與三個來源的時間、結果。不傳帳號、檔名或權杖；無資料用 null，不把未知當成 0。狀態與發布進度見[現況](../project-status.md)。
- `edge/vault.ts` 是獨立排程 Worker，沒有 fetch 路由。主庫 0008 與專用庫 `edge/vault-schema/0001_vault.sql` 分開遷移。只綁原 DB、照片 KV、新 VAULT 和既有 RSA 公鑰；原圖沿用裝置密文，JPEG 和七表 JSON 用新 JWE 封裝。分段存入 VAULT，完整回讀 SHA-256 才標記成功。快照不是 SQL 全庫，重建需同版遷移；不還原舊核對狀態或收據。
- `edge/vault-drive.ts` 僅在另設專用 Google 憑證時啟用。Google 授權不進網站 Worker，只有備援 Worker 接觸自己的 Secrets；兩把解密私鑰均不進雲端。先傳媒體再傳快照，只建立、不覆寫，核對擁有者、摘要與回讀。未重新下載的舊媒體不算本次完整演練。
- 原圖上傳資格由最近 48 小時內有效的 Mac＋Drive 驗證或獨立 Drive 核對提供，單有 VAULT 不行。原圖釋放仍需離線還原與同版收據。驗證、容量、出錯及還原步驟集中於[維運手冊](cloudflare-staging.md)。測試：`pnpm test`、`pnpm test:archive`、`pnpm check:cloudflare`，均不需真實授權。

### 家用備忘：Cloudflare 專屬

- 私人 SPA 的 `/household` 使用 React Query 呼叫 `/api/hosted/household`，只有核准家人能讀；管理員可以新增、修改或刪除。修改與刪除帶 `If-Match`，舊版本會回 `409`；缺少版本回 `428`。回應禁止共用快取。Next.js／Supabase 回退和 GitHub Pages 不提供此功能。
- `src/lib/hosted/household-contract.ts` 驗證純文字和欄位長度；`edge/router.ts` 先驗證 Access、D1 資格、同源及角色，`edge/household.ts` 用參數化 SQL 讀寫。分類為供水、店務、設備、其他，標題 100 字、位置 120 字、說明 2,000 字。D1 以同一 SQL 敘述限制新增超過 200 筆；搜尋只在瀏覽器記憶體篩選，不將關鍵字放入網址。
- `0003_household_notes.sql` 建立 `portal_household_notes` 與索引；`0004_household_dates.sql` 加入可空的 `completed_on`／`due_on`。新 API 接受 1901–2100 年的合法 `YYYY-MM-DD`；新版傳入兩欄（可各自為 `null`），舊版兩欄都沒傳時，更新會保留日期。明確傳 `null` 才會清除；舊紀錄沒有日期時視為未設定。
- 新版前端讀取備忘時送 `Portal-Household-Dates: 1`；只有帶標頭的請求才會收到擴充格式，避免舊分頁拒讀未知欄位。Worker 回退時，舊版不回能力標頭，新分頁重新整理後仍可編輯文字。編輯日期時若收到回退後的資料，保留草稿、不會默默丟棄日期。
- **先備份並在還原副本試套，再對目標 D1 套用 0005，最後發布 Worker。** 新版會讀取 `0005_household_maintenance.sql` 的 `repeat_months`（空、1、3、6、12）與 `completion_history`（預設空陣列）。新版帶 `Portal-Household-Maintenance: 1`；舊分頁省略週期時不覆蓋它。歷史只供讀取，不接受表單改寫。
- 同源管理員帶 `If-Match`，向 `POST /api/hosted/household/:id` 傳 `{ "action": "complete", "completedOn": "YYYY-MM-DD" }`。只接受台北今天；從完成日起算，月底截短，單次清除到期日；首次保留過往處理日。日期、歷史及版本一起更新，不允許同日重記或超過 240 筆。回退先停寫，保留欄位及資料，見[還原步驟](cloudflare-staging.md)。
- `civil-date.ts` 用 `Asia/Taipei` 取今天，日數運算不讀取瀏覽器時區。備忘期限排序和狀態只在前端計算，沒有排程、推播、R2、Images 或第三方搜尋。拜拜日期用同一個今天取得本年、次年的下一次出現，獨立於查詢年份，沿用原有農曆及閏月規則。

### 響應式版面與回歸驗收

- `frontend/spa/index.html` 設定手機視窗；共用 `PortalLayout` 以 `md` 斷點切換手機底部導覽和桌面側欄。手機主導覽觸控高度至少 48 CSS px，標示 `aria-current`，右上選單只放帳號與顯示設定。私人版五個入口，七欄月曆應在 320 px 同時可見。`spa/public/manifest.webmanifest` 配合建置產生的兩種圖示，支援主畫面捷徑；不安裝離線快取。
- `HostedCalendarViews` 先顯示「活動月曆」，「拜拜日期」排第二；`HostedCalendarViews.test.tsx` 驗證預設檢視、鍵盤焦點順序和雙向切換。
- 日期聯動程式沿用行程 `date`／`endDate`，以 `from`／`to` 做包含首尾的重疊篩選，再套游標。月曆 `GET /api/hosted/agenda` 只回傳來源、識別碼、標題與日期；API 限六週及 500 筆，月曆查顯示月份、首頁查 30 天，超量會回 `413`。同樣驗證身分並禁止共用快取；寫入原紀錄後失效摘要，不產生月曆副本；保養欄位仍須 0005。
- 備忘表單在 320×568、390×844 和 568×320 檢查不橫向溢出。管理員編輯定期備忘，焦點應停在標題。**從欄位區實際捲到最下方**，確認「保養週期」可點、在固定的「儲存」上方，再取消並確認焦點回到觸發按鈕。捲動容器是 fieldset 外的 div；只測整頁寬度或直接聚焦下拉選單，會漏掉欄位被裁切的情形。實機鍵盤和日期選擇器仍要另驗。
- 在隔離站使用已核准帳號，以 320×568、390×844 的 CSS 視窗尺寸檢查主要頁面與選單，實際換月、搜尋並開啟表單；比較整頁捲動寬度與視窗內容寬度。Safari／Chrome 真機另外測斷點、觸控、地址列、鍵盤遮擋及回到上一頁。
- 行程表單回歸：把視窗切到 568×320，選「歷年行程 → 新增行程」。表單外框須留在視窗內，表單應可獨立上下捲到取消與儲存。空表單按「儲存」只顯示必填錯誤，不新增資料；再按「取消」應可關閉。舊版外框約 `-97` 到 `417` px，不可捲；修正版約 `16` 到 `304` px，可捲。修正在 `features/itineraries/ItineraryDialog`，未改共用 shadcn/ui 元件、API 或角色。

### 雲端建置與驗收

- **首次建立、帳號、費用、備份與隔離還原：** 用 [Cloudflare 隔離站手冊](cloudflare-staging.md)。正式與隔離環境不共用 D1 或 Access audience；目前不接 R2／Images，也不需要為本專案開通。
- **既有站的更新與 Worker 回退：** 用 [CI/CD 照做手冊](ci-cd.md)。帳號新增不用重新部署，也不授予 Cloudflare 後台權限。若發現 GitHub 授權失效，照 CI/CD 的登入排查，不跳過發布閘門。
- **改功能時的驗收：** 檢查匿名、未白名單、管理員、唯讀、撤權、同時編輯、重新整理私人頁和 API 404；再跑跨年農曆、閏月、深淺色、手機表單。線上驗收只用核准的隔離資源；不要拿正式家族資料重現問題或復原覆蓋原庫。
- **資料可攜與回復：** PostgreSQL SQL 和 MongoDB 匯出不能直接當 D1 遷移。搬移前做唯讀、加密備份，逐項核對筆數、日期、農曆、角色和外部照片權限。照片檔不在 D1 SQL；以供應者的獨立備份及權限清單管理。切換後只留一個正式寫入來源；回退先停寫並保留新站變更供對帳。不複製登入密碼或 Access 工作階段。

[Cloudflare 官方 React／Vite](https://developers.cloudflare.com/workers/framework-guides/web-apps/react/) · [Workers Access 設定](https://developers.cloudflare.com/workers/configuration/cloudflare-access/) · [Wrangler 設定](https://developers.cloudflare.com/workers/wrangler/configuration/)

## 保留的回退版本：Next.js／Supabase

既有私人入口網包含家人登入、農曆拜拜規則、活動月曆、成員、行程搜尋與私人照片。回退只需原有 Next.js 應用程式及 Supabase。更早的執行程式已移出工作分支，可由 Git 提交 `5e15500` 取回；這不影響既有部署或資料。在隔離雲端驗收、資料核對及還原演練前不可切換正式站。

私人家用可先用 Vercel Hobby 搭配 Supabase Free，不需買網域。Supabase Free 含 500 MB 資料庫與 1 GB 檔案空間，低活動約一週可能暫停。照片、流量與備份仍需管理，免費層不是可用性保證。[Vercel 方案](https://vercel.com/docs/plans) · [Supabase 費率](https://supabase.com/pricing)

### 啟動隔離預覽

1. 建立獨立的 Supabase 測試專案，只使用虛構資料。在確認專案 ID 後，使用 Supabase CLI 連到該測試專案，先執行 `supabase db push --dry-run --remote` 核對遷移，再執行 `supabase db push --remote`。目前由 `202611110001_portal_foundation.sql` 至 `202611120003_calendar_events.sql` 共四個遷移。不要混用手動 SQL 及 CLI 重複套用同一批遷移。照片政策需要 Supabase Storage 提供 `storage.allow_any_operation`。
2. 關閉公開註冊，透過 Supabase Dashboard 的 Authentication 建立兩個測試帳號，確認信箱狀態。用各自的 Auth UUID 在 SQL Editor 授權（下例 UUID 必須換成該專案的測試帳號 UUID）：

```sql
insert into public.portal_access (user_id, role) values
  ('<測試管理員 UUID>', 'Admin'),
  ('<測試家人 UUID>', 'User');
```

3. 本機將 `frontend/.env.example` 複製為 `frontend/.env.local`，填入下列變數後執行 `pnpm dev`。Vercel 預覽用獨立專案，Root Directory 設為 `frontend`，使用固定 HTTPS 網址作為 `PORTAL_ORIGIN`（不加結尾斜線，不使用每次部署都不同的網址）。Supabase 只用 Publishable key，不用 service-role 或 secret key。

```dotenv
PORTAL_ORIGIN=http://localhost:3000
SUPABASE_URL=https://YOUR-TEST-PROJECT.supabase.co
SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_ME
PORTAL_PHOTO_UPLOAD_KEY=<同一測試專案的 64 位十六進位隨機值>
```

4. 用密碼管理工具或 `openssl rand -hex 32` 為每個環境產生獨立的上傳密鑰。把同一值存為伺服器環境變數和隔離資料庫的 `portal_private.storage_upload_key` 單筆資料；不要加 `NEXT_PUBLIC_` 前綴，也不要寫入 Git、聊天、共用手冊或日誌。下列 SQL 的參數須由管理者透過私密的資料庫操作注入，不要在共用編輯器儲存含真實值的查詢：

```sql
insert into portal_private.storage_upload_key (singleton, secret)
values (true, decode('<私密上傳密鑰>', 'hex'))
on conflict (singleton) do update set secret = excluded.secret;
```

5. 以管理員建立及編輯拜拜規則、月曆活動、成員與行程，切換 2026／2036，查詢行程，為每種可掛照片的紀錄上傳並讀取測試圖片。檢查假圖片、超過 2 MiB、重複槽位、帶照片刪除紀錄都被拒絕。一般家人只能讀，不能產生 Storage 簽名網址；未登入或撤權後立即不能取得圖片。跨站寫入應回 403。HTTPS Cookie 應有 HttpOnly、Secure、SameSite=Strict，私人 API 應有 `Cache-Control: private, no-store`。

登入與資料使用同源 `/api/hosted`；API 和 RLS 各自檢查角色。照片走私人桶，伺服器驗證實際格式、縮圖成 WebP 並去除 EXIF 後，才發出限帳號、檔名與期限的上傳憑證。Storage 不與應用資料共用交易；若並行刪除造成殘留物件，普通家人仍讀不到，應在測試專案驗證補償與管理員清理流程。不得用 SQL 刪除 Storage 物件。公開展示版不包含私人 API；私人 API 預設啟用，環境設定缺少時回傳 503，不會回退到舊站。[Storage 權限](https://supabase.com/docs/guides/storage/security/access-control)

在 `frontend` 依 [CI/CD 照做手冊](ci-cd.md)跑同一套鎖檔稽核、測試、Lint、Next.js、CSP 和 Pages 檢查。RLS 測試使用嵌入式 PostgreSQL；登入和照片測試用真實 SDK 搭配模擬服務。這些測試不能取代託管 Auth 與 Storage 的驗收。

### 搬遷、備份與回復

先用[離線搬遷與還原手冊](../superpowers/notes/2026-11-12-legacy-converter.md)轉換假資料，核對成員、行程、月曆、關聯及筆數。工具不搬登入密碼或舊照片；照片與原始檔需另作核對。切換前備份現有 MongoDB、舊照片、Supabase SQL 資料及 Storage 圖片本體，分開加密備份並演練還原。資料庫備份不含 Storage 檔案。[Supabase 備份說明](https://supabase.com/docs/guides/platform/backups)

正式上線前保留原站與備份；若新站失敗，回到原站並保存新站變更以供對帳。不要讓兩站同時接受正式寫入。正式資料不進預覽環境。

## Next.js 回退環境檢查

- 測試與正式使用不同的 Supabase、Vercel 專案及密鑰。正式 URL 使用固定 HTTPS 網址，家人只需入口網帳號；不要給家人雲端管理團隊權限。
- 雲端管理帳號開雙重驗證。入口網目前沒有內建雙重驗證和自助重設密碼；先由管理員核對身分、協助恢復存取。若日後新增自助重設，必須驗證完整流程並設定專用 SMTP；Supabase 預設寄信只允許團隊成員。[寄信說明](https://supabase.com/docs/guides/auth/auth-smtp)
- 切換前須在隔離環境驗證管理員、家人及撤權的存取，並從獨立備份實際還原資料和圖片。每週及重大更新前重做加密備份；正式資料不可用作測試素材。

## 程式結構與測試

| 要改什麼 | 從這裡進入 |
| --- | --- |
| Cloudflare 路由、SPA 組裝與靜態產物 | `frontend/spa`、`frontend/vite.spa.config.ts`、`frontend/wrangler.jsonc`；遠端務必另用被忽略的隔離設定。 |
| 介面、表單、快取與請求 | `frontend/src/components/features` 和 `frontend/src/hooks`；兩個 React 入口共用，不在元件直接 fetch。 |
| 日期規則及輸入契約 | `frontend/src/lib/hosted`；民用日期用台北時區規則，避免用瀏覽器時區解讀日期字串。 |
| Cloudflare 身分、HTTP、D1 | `frontend/edge/access.ts`、`router.ts`、`http.ts`；`records.ts`、`household.ts`、`agenda.ts` 各處理不同資料職責，變更結構才新增 `frontend/edge/migrations`。 |
| Next.js 回退、PostgreSQL 與照片契約 | `frontend/src/app`、`frontend/src/lib/hosted`、`supabase/migrations`；私人照片合約上限見程式，不與 Cloudflare KV 共用儲存或授權。 |
| 回歸測試與發布檢查 | `frontend/edge/tests`、各功能的 `__tests__`、`.github/workflows`；命令與 CI 規則以 [CI/CD 手冊](ci-cd.md)為準，歷史 .NET 測試不屬現行門檻。 |
