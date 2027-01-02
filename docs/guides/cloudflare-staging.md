# 許氏入口網 Cloudflare 測試站：操作紀錄與零扣款檢查

測試站初版 `a2c2761` · [專案現況](../project-status.md) · [開發者手冊](developer.md) · [家人手冊](user.md) · [CI/CD 照做手冊](ci-cd.md)

## 先選要做的事

此頁負責建站、管理 Access 帳號、費用、D1 備份／還原、私人照片和 Email 排程。「實際做了什麼」是按時間保留的操作日誌，不要照日期重跑。家人登入去[家人手冊](user.md)，單純更新網站去 [CI/CD 手冊](ci-cd.md)；核對今天的帳號驗收或生效版本去[專案現況](../project-status.md)。

## 實際做了什麼

1. **準備程式。** 沿用 React 介面，改由 Vite 建置；Worker 分開管登入、權限與資料。保留 Next.js／Supabase 回退和 GitHub Pages 假資料展示。程式在 `codex/cloudflare-react`；[GitHub CI](https://github.com/helloapple080/HsuFamily/actions/runs/43775310531) 已通過。
2. **授權 CLI。** 我啟動 Wrangler，你在 Cloudflare 瀏覽器按允許。第一次交換憑證逾時；查到 IPv6 不通，IPv4 能連線，改用 IPv4 優先後重新授權成功。`wrangler whoami` 已確認登入；文件不公開信箱、權杖、帳戶編號或資料庫 UUID。
3. **檢查費用。** 核對 Workers Free，及網站未綁定 R2、Images。本次沒有升級或購買網域。
4. **驗證本機建置。** 用 `pnpm check:cloudflare` 做 Vite 建置和部署乾跑，再執行 `pnpm test`。148 項通過，含權限、農曆、照片驗證和競爭寫入。本機照片測試不等於雲端照片驗收。
5. **建立隔離資料庫。** 確認雲端沒有同名 D1 後建立 `hsu-family-staging`（亞太區）；兩個遷移 `0001_portal.sql`、`0002_photos.sql` 均成功。雖已有照片資料表，但沒有 R2 綁定或照片。
6. **上傳 Worker。** 用 Git 忽略的 `wrangler.staging.local.jsonc` 乾跑，確認只連測試 D1，再用相同設定部署。不開 `workers.dev`、預覽網址、網域或排程。Cloudflare 回報 `No targets deployed`：程式已上傳，沒有對外網址。
7. **假資料與還原。** 匯入假規則和停用帳號；補齊樣本標題、閏月規則和備註後重跑同一筆。匯出三張應用表，在空白的本機 SQLite 還原。完整性檢查為 `ok`、無外鍵錯誤，帳號／規則／照片筆數為 `1 / 1 / 0`，日期為農曆八月十五。這次沒有雲端照片可用來驗收圖片備份。
8. **查下一步、不提交結帳。** Zero Trust 後台仍顯示「Welcome」和「Get started」，尚未建立組織。本次只查看，沒有開通方案或放行網址。
9. **查 US$0 是否能止扣。** Cloudflare 的「Spending limit」可停止 Workers 或 Durable Objects 的部分作業，必須填大於 US$0，且不涵蓋 R2；「Budget alert」只寄通知，不停止用量。不設定無法達成目的的警報，也不升級方案。重新乾跑測試站，確認只有測試 D1 綁定，沒有 R2、Images、公開路由或排程。
10. **準備免費登入、停在最後一頁。** 在 Zero Trust 按「Get started」，選擇 Free，進到「Activate Zero Trust Free」。畫面顯示應付 US$0／月，但另列有超出免費額度可向卡片扣款的授權。我沒有勾選同意，也沒有按啟用。測試站仍未開放網址。
11. **核對帳戶實際設定。** 到 Billing → Spend limits，頁面只列 Workers 與 Durable Objects，兩者目前都是 Free tier；沒有 R2、Zero Trust 或帳戶總額的止扣設定。Billable usage 當期顯示 US$0.00，已有一個 US$10 的 Budget alert。這是既有通知門檻，不是扣款上限；未更動警報、付款授權或方案。
12. **確認帳戶持有人啟用免費登入服務。** Zero Trust 後台顯示 `Zero Trust Free`。持有人指定先只用自己的 Cloudflare 登入信箱。用 `Allow → Include → Emails` 建立 `hsu-family-staging-owner` 政策，只放一個精確比對的信箱，不使用網域、`Everyone` 或 `Bypass`。
13. **先加鎖，再開測試網址。** 在測試 Worker 的 Access 頁把上述政策套用到 `All traffic`，再啟用其固定 `workers.dev` 網址，預覽網址仍關閉。未登入的首頁與 API 都回 `302` 並導向 Access。確認保護生效後，才在測試 D1 新增一位管理員，填入測試專屬的簽發者、應用 AUD 及來源網址，再部署一次。部署清單只有 D1 和三個驗證設定，沒有 R2 或 Images 綁定。
14. **在雲端實測兩條登入路徑。** 無登入首頁、身分 API、拜拜 API、偽造 Access 標頭與未登入的跨站 POST 都被 Access 擋下，回 `302`，沒有傳回資料。原本已登入的 Cloudflare 帳號點「Cloudflare」後可進站；畫面顯示「管理員」，D1 確認只有一位啟用且已綁定身分的管理員，另一個示例帳號仍停用。相同假規則「農曆八月十五」在 2026 顯示 `2026-09-25`，2036 顯示 `2036-10-04`；資料庫仍有一筆假規則、零張照片。
15. **模擬手機驗收並修正矮螢幕。** 用 Chrome 的 390×844、320×568 直式視窗檢查選單、拜拜日期、活動月曆換月、成員及行程。月曆只有格子內左右捲；整頁不會橫向捲。568×320 橫式發現新增行程表單超出畫面，修正為表單內可上下捲。Lint、型別、148 項測試和打包通過；只部署到隔離 Worker，重跑原尺寸並確認空白儲存會提示必填、取消可按，沒有新增資料。這是瀏覽器尺寸模擬，不等於 iPhone 或 Android 實機驗收。
16. **分開記錄檢查、發布與回復。** `516fb08` 的工作分支 CI 通過；公開展示和 CodeQL 是 `main` 的另一版本。重查匿名首頁及 API 都導向 Access，公開展示首頁可用且沒有私人 API，測試 D1 沒有待套遷移。整理成 [CI/CD 照做手冊](ci-cd.md)，本次只更新文件，不部署 Worker、不合併 `main`。
17. **實測兩頁同時編輯會不會互蓋（2026-11-17）。** 同一管理員在兩個頁籤編輯「假資料：還原演練」。A 先儲存，B 用舊版本送出時看到衝突提示且保留草稿；重新整理只顯示 A。D1 查核版本由 `1` 增至 `2`，B 沒有覆寫。用表單還原空白備註後，版本正常增至 `3`；原本的農曆八月十五、一般月份規則仍在，依然只有一筆假規則、零張照片、一位啟用管理員，示例家人仍停用。沒有新增白名單、調整費用設定或變更正式站。重做步驟見 [CI/CD 照做手冊](ci-cd.md)第 4 節。
18. **把未完成的權限情境先做成本機自動驗收。** 用合成權杖和不留存資料的本機 D1，確認唯讀家人可讀不能新增、修改、刪除，未核准帳號不可讀，停用後相同的未過期權杖不可讀，以及管理員跨站寫入被拒。這些測試自動納入 CI，重做步驟見 [CI/CD 照做手冊](ci-cd.md)第 2 節；沒有新增 Access 白名單或寫入雲端資料。真人帳號與手機仍是另外的驗收關卡。
19. **修正行事曆版面與深淺色（2026-11-18）。** 補回按鈕、邊框與焦點的主題色，讓頁籤清楚標出目前檢視；拜拜日期區有閱讀寬度上限，側欄的三個主題選項等寬。用假資料在 Chrome 檢查桌面 1226×698、直式 390×844／320×568 和橫式 568×320；可切換主題、開關表單，窄螢幕只讓活動月曆格子左右捲。CI 加入編譯後的 CSS 檢查，部署按 [CI/CD 照做手冊](ci-cd.md)第 4 節，僅限隔離站。
20. **發布並重驗隔離站（2026-11-18）。** `a8c6fe5` 的 [CI](https://github.com/helloapple080/HsuFamily/actions/runs/44338929496) 通過後，確認沒有待套遷移，只發布隔離 Worker。舊版 `e862d426…` → 新版 `fb8f7f0f…`，新版承接 100% 流量。部署後匿名首頁、身分與拜拜 API 仍回 `302`；管理員重開後可看到假拜拜日期、桌面頁籤底色與手機選單。沒變更 D1、Access 白名單、正式站或費用方案；這仍是瀏覽器尺寸驗收。
21. **部署家用備忘（2026-11-19）。** `100bf80` 的 [CI](https://github.com/helloapple080/HsuFamily/actions/runs/44343814555) 通過；先匯出隔離 D1 並在新 SQLite 成功還原、核對完整性和外鍵，再只套用 `0003_household_notes.sql`。遷移後再次匯出並還原；停用帳號／拜拜規則／照片／備忘筆數為 `1 / 1 / 0 / 0`。隔離 Worker `fb8f7f0f…` → `db82dcf4…`，新版承接 100% 流量。匿名首頁、備忘頁與 API 各回 `302`；核准管理員能讀既有拜拜規則，並可開啟、取消手機尺寸下的備忘表單。備忘沒有寫入範例；正式資料、Access 白名單與費用方案不變。唯讀家人和寫入衝突已在本機跑過，尚未用另一個真實帳號驗收。
22. **部署手機導覽、下一次拜拜與備忘日期（2026-11-19）。** `e09ccab` 的 [CI](https://github.com/helloapple080/HsuFamily/actions/runs/44351620775) 通過，本機 163 項測試。隔離 D1 匯出後在本機還原成功；在還原副本加入一筆版本 4 的測試備忘後試套 `0004`，原文字和版本不變，兩個日期預設為空。遠端只套 `0004_household_dates.sql`，套用前後帳號／紀錄／照片／備忘總筆數同為 `2 / 0 / 0 / 0`，只有原先一位啟用管理員。隔離 Worker `db82dcf4…` → `c156f8c6…`，承接 100% 流量。匿名首頁、備忘頁和備忘 API 都回 `302`；管理員以 390×844 開啟備忘、確認兩個日期欄並取消，沒有寫入。沒有改 Access、R2、Images、費用方案、`main` 或正式站。iPhone、Android 實機及第二位核准家人尚未驗收。
23. **新增入口網管理員（2026-11-27）。** 核對 Access 精確信箱，再查 D1 角色、啟用與身分綁定。兩者都要符合，不需要 Cloudflare 後台權限。
24. **排查無法登入（2026-11-27，唯讀）。** 若 Cloudflare 登入方式限制為帳戶成員，名單有放行也不表示家人可登入。檢查登入提供者與應用政策是否相符，不應為登入家族網站授予後台權限。

25. **啟用電郵驗證碼（2026-11-27）。** 保留原登入方式，另設精確信箱與 One-time PIN 政策，只套用在這個入口網。若政策頁看不到新增的登入方式，先重新載入再確認。

### 電郵驗證碼登入：現行設定

- [Cloudflare 電郵一次性驗證碼](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/)讓指定信箱自行收碼，沿用同一站點及 D1 角色。信箱須能收信，建議啟用多因素驗證。
- 維護時確認應用只選擇指定的登入提供者，並用未登入瀏覽器確認 **Cloudflare** 與 **Email / Send login code** 入口。身分及真人權限驗收範圍見[專案現況](../project-status.md)。
- 若需回復，先把入口網可用提供者改回僅 Cloudflare，從應用移除專用驗證碼政策，再用未登入瀏覽器確認驗證碼欄位消失。若要立即撤銷特定帳號的進站資格，先在 D1 停用該帳號，以阻擋仍持有有效登入工作階段的 API 請求。保留原管理員及 D1 歷史紀錄。

### 新增唯讀家人或管理員

先看[家族管理者手冊](owner.md)選角色，確認免費席次。以下共用登入流程，**一般家人停在 User**。只有另經核准的家族管理員才升為 Admin。請逐段執行，不能把整頁貼進資料庫。

1. **確認對象和環境。** 取得對方實際用來登入的完整信箱（照其正式拼寫，寫入 D1 時用小寫），使用 One-time PIN 時對方須能收信。只操作 `hsu-family-staging` 測試站與同名 D1。入口網 `Admin` 可修改家族紀錄，不等於 Cloudflare 後台管理員；不用共用帳號、密碼或驗證碼。
2. **放行指定信箱。** 到 Cloudflare 後台 → Zero Trust → Access controls → Applications。保留原管理員的 Cloudflare 專用政策；另建 `Allow → Include → Emails` 精確比對要收碼的信箱，並加 `Require → Login Methods → One-time PIN`，只綁到測試站。儲存後重開應用核對。不要用整個信箱網域、`Everyone` 或 `Bypass`。
3. **設定入口網角色。** 到同名 D1 → Console，先執行下方 SELECT。查無紀錄才用 INSERT，先在本機用 `uuidgen` 產生 UUID 並轉成小寫。已存在的帳號不重建；停用或角色與預期不符時先核對原因。不要手填或清除 `access_subject`。
4. **分開驗證設定和登入。** 重查只有一列、角色符合核准內容且 `active = 1`。請本人按[家人手冊](user.md)登入，再核對 `linked = 1`。唯讀應能查月曆但不能編輯或匯出；管理員應能看到「匯出家庭資料」。不必寫入測試資料。畫面檢查不能取代隔離環境的 API 拒寫測試。
5. **需要回復時。** 只撤銷管理員權限：保留允許登入的資格，把角色改回 `User`。要完全撤銷進站資格：先把目標帳號 `active` 設成 `0`，再移除該信箱的 Access 放行規則；保留帳號及歷史紀錄，不影響原管理員。重查設定，在隔離站用該帳號驗證無法讀寫；若只降權，則驗證仍可讀、不可寫。

下列 SQL 為範例。每次只貼需要的那一段，將 `second-admin@example.com` 換成經核准的信箱；不要執行整段。

```sql
-- 變更前後都查；只回傳角色、啟用和綁定狀態，不顯示身分值。
SELECT role, active, access_subject IS NOT NULL AS linked
FROM portal_access
WHERE email = 'second-admin@example.com';

```

查無紀錄才新增。唯讀家人執行下段後，回到第 4 步驗證，不做升權。

```sql
INSERT INTO portal_access (id, email, role, active)
VALUES ('<新的小寫 UUID>', 'second-admin@example.com', 'User', 1)
ON CONFLICT(email) DO NOTHING;
```

僅限已核准升為管理員的啟用帳號。執行後重查並由本人重新登入：

```sql
UPDATE portal_access SET role = 'Admin'
WHERE email = 'second-admin@example.com' AND role = 'User' AND active = 1;
```

這次 D1 操作用的不是網頁 Console，而是在 `frontend` 用已安裝的 Wrangler。`pnpm exec` 卡在非互動式套件檢查，改用既有執行檔完成，無須重裝相依套件。若遇到同樣狀況，可用下列唯讀指令驗證；`--remote` 會查雲端，務必核對指定的設定檔確實指向測試站。

```sh
NODE_OPTIONS=--dns-result-order=ipv4first ./node_modules/.bin/wrangler \
  d1 execute DB --remote --config wrangler.staging.local.jsonc --json \
  --command "SELECT role, active, access_subject IS NOT NULL AS linked FROM portal_access WHERE email = 'second-admin@example.com';"
```

這是帳號設定，不用重跑 CI、資料庫遷移或部署。記錄日期、環境、角色前後差異、查核結果與待辦即可，不記真實信箱、Access 身分值或憑證。

## 日常發布與零額外費用

已建好的私人站直接走 [CI/CD 第 4 節](ci-cd.md)，不要重做建站。先核對 Workers Free、Teams Free、帳單及可用額度；可能收費、需要升級或不確定都停下。在 `frontend` 執行 `pnpm check:free` 檢查本機私人設定：指定站名、登入來源、停用預覽、靜態檔、單一 D1，可選一個 `FAMILY_MEDIA` KV、原圖公鑰 `ARCHIVE_RECIPIENT` 和一個 `REMINDER_CLIENT_ID`。拒絕其他服務、路由、Worker 排程及環境覆寫。通過不代表雲端帳戶、Access、額度或綁定 ID 已核對。

`pnpm check:cloudflare` 只模擬 D1 與 KV。共用 `wrangler.jsonc` 的全零 ID 不能部署，私人檔 `wrangler.staging.local.jsonc` 不進 Git。現有 Drive 受限連結與裝置端日曆檔可繼續使用。

## 怎麼重做（維運者）

以下在專案的 `frontend` 資料夾操作；`--remote` 會讀或改雲端，不能用正式站做演練。換電腦時重建本機設定即可；**不要**重建已存在的資料庫、重套既有遷移或重灌範例。

```sh
# 若登入逾時，僅在此終端優先使用已驗證可連線的 IPv4。
export NODE_OPTIONS=--dns-result-order=ipv4first
pnpm exec wrangler whoami
# 若尚未登入，才執行 pnpm exec wrangler login 並手動授權。
pnpm check:cloudflare
pnpm test
pnpm exec wrangler d1 list --json
# 只有結果沒有 hsu-family-staging 才建立：
pnpm exec wrangler d1 create hsu-family-staging --location apac
```

從 `wrangler.jsonc` 複製為 `wrangler.staging.local.jsonc`，把 Worker 與 D1 名稱都換成 `hsu-family-staging`、D1 ID 換成剛核對的測試 UUID。保留 `workers_dev: false`、`preview_urls: false`；先移除本機的 `kv_namespaces`，也不加入 `vars`、公開路由或排程。先確認設定檔被 Git 忽略、乾跑只列出 `DB`，才做後續。

```sh
git check-ignore wrangler.staging.local.jsonc
pnpm exec wrangler deploy --dry-run --config wrangler.staging.local.jsonc
pnpm exec wrangler d1 migrations list DB --remote --config wrangler.staging.local.jsonc
```

無既有資料的全新隔離 D1，且檔案、綁定與名稱核對正確時，才以同一設定檔執行 `pnpm exec wrangler d1 migrations apply DB --remote --config wrangler.staging.local.jsonc`。已有資料的環境要先走下方備份還原；日常發布照 [CI/CD 手冊](ci-cd.md)。新站在正式開網址前先發布 `workers_dev: false` 版本，接著依「重做登入與固定網址」保護 Access，再開站。範例 SQL 是[歷史演練素材](examples/cloudflare-staging-seed.sql)，一般建站、提供網址或日常部署都不執行。

### 完整備份與驗證

先通知暫停編輯，核對資料庫身分及當前遷移清單。保留 [D1 還原點](https://developers.cloudflare.com/d1/reference/time-travel/) 與加密 SQL。備份不進 Git 或 Obsidian，不輸出短期下載連結到日誌。先在隔離副本驗證，不對線上庫試還原。D1 不含 KV 圖檔、相片原檔、Access 政策或 Google 排程。可靠還原須另外保留這些資料和對應版本。

**2026-12-21 實測：** 指定四張表的匯出可還原資料，卻少了全部 9 個自訂索引。改成整庫匯出，才還原出 9 個。使用只限本人存取的本機目錄，透過具名管線直接交由 age 加密；SQL 解密至記憶體內 SQLite。核對完整性、外鍵、索引、各表筆數及 0005 試套前後所有原欄位，全部一致。請用完整版本，勿以四表副本取代。金鑰與密文分目錄保管，兩者仍在同一裝置，後續需另作安全的離機保管。

以下純文字示範僅限無個資的隔離資料及已加密的本機暫存區；有家庭資料時請採前述串流加密流程。未建立備忘表的早期版本，核對時移除尚不存在的表。

```sh
umask 077
audit_dir=$(mktemp -d)
pnpm exec wrangler d1 export DB --remote --config wrangler.staging.local.jsonc \
  --output "$audit_dir/backup.sql"
sqlite3 -bail "$audit_dir/restore.sqlite" < "$audit_dir/backup.sql"
sqlite3 -bail "$audit_dir/restore.sqlite" "PRAGMA integrity_check; PRAGMA foreign_key_check;"
sqlite3 -bail "$audit_dir/restore.sqlite" "SELECT count(*) FROM sqlite_schema WHERE type='index' AND tbl_name LIKE 'portal_%' AND sql IS NOT NULL;"
sqlite3 -bail "$audit_dir/restore.sqlite" "SELECT (SELECT count(*) FROM portal_access), (SELECT count(*) FROM portal_records), (SELECT count(*) FROM portal_photos), (SELECT count(*) FROM portal_household_notes);"
shasum -a 256 "$audit_dir/backup.sql"
```

預期第一條檢查印出 `ok`，外鍵無錯誤。記下實際自訂索引數與各表筆數；0006 起另核對 `portal_gallery`、`portal_reminders` 和 `portal_cancel_reminders` 觸發器，和遷移後比較；不是固定的樣本數。備份本身不進 Git 或 Obsidian。只套 `0003` 時，新備忘表為 0 筆；只套 `0004_household_dates.sql` 時，先在本機還原副本執行該 SQL，確認原紀錄和版本不變，兩個新欄位預設為空。確認遠端待套檔名正確後再執行 `migrations apply`，核對沒有待套遷移、既有表筆數不變，再部署 Worker。不必重跑舊的拜拜資料匯入。參考 [Cloudflare D1 匯入與匯出說明](https://developers.cloudflare.com/d1/best-practices/import-export-data/)。

### 保養版 0005：已有 0004 的升級與核對

1. 先停寫。整庫匯出須含表及索引，不涵蓋 Access 政策、物件或雲端設定，需另存設定與遷移清單。保留 SQL 原檔和校驗碼，在獨立本機副本試套。以下只操作本機且僅適用於尚未有 0005 欄位的副本：

```sh
sqlite3 -bail "$audit_dir/restore.sqlite" ".backup '$audit_dir/trial.sqlite'"
sqlite3 -bail "$audit_dir/trial.sqlite" < edge/migrations/0005_household_maintenance.sql
sqlite3 -bail "$audit_dir/trial.sqlite" "PRAGMA integrity_check; PRAGMA foreign_key_check; SELECT count(*) FROM portal_household_notes WHERE repeat_months IS NOT NULL OR completion_history <> '[]';"
sqlite3 -bail "$audit_dir/trial.sqlite" "ATTACH '$audit_dir/restore.sqlite' AS old; SELECT count(*) FROM old.portal_household_notes a LEFT JOIN main.portal_household_notes b ON b.id=a.id WHERE b.id IS NULL OR a.version<>b.version OR a.completed_on IS NOT b.completed_on OR a.due_on IS NOT b.due_on;"
```

2. 預期 `ok`、無外鍵錯誤、兩個異常數都為 0。比對四表筆數，確認備份可讀、待套清單只有 `0005_household_maintenance.sql`，並通過同版 CI、零費用與目標確認後，才執行上面的遠端 `migrations apply`。重新列清單應為空，核對筆數、舊日期與新欄位預設值後回到 CI/CD 第 4 節。任一異常停止發布、保持停寫，不對原庫匯入舊 SQL。
3. 每次改版前另外備份，記錄日期、結構版本、核對結果與責任人。0007 的本機排程見下節。首頁 JSON／CSV 只是可攜副本，不含身分資料及原始照片。

### 照片及訂閱 0006：從已有 0005 的站升級

這是一次性升級。已有 0006 的原站不要重跑或重建 KV。所有遠端步驟均以 [CI/CD 第 4 節](ci-cd.md)同版綠燈、免費方案及目標確定為前提。

1. 先停寫，按「完整備份與驗證」保留還原點與加密整庫備份。在**另一份本機還原副本**執行 `edge/migrations/0006_family_services.sql`，驗 `PRAGMA integrity_check;` 為 `ok`、`PRAGMA foreign_key_check;` 無輸出，原表所有欄位不變。不要對遠端 D1 執行本機專用 PRAGMA。
2. 核對專用 KV：`pnpm exec wrangler kv namespace list --config wrangler.staging.local.jsonc`。僅首次啟用且確認不存在時，執行 `pnpm exec wrangler kv namespace create hsu-family-staging-gallery --no-update-config --config wrangler.staging.local.jsonc`。在私人設定根層加 `"kv_namespaces": [{ "binding": "FAMILY_MEDIA", "id": "<該命名空間的 32 位十六進位 ID>" }]`。別共用其他應用的儲存空間。重跑免費檢查與指定設定乾跑，逐一比對 ID。
3. 確認遠端唯一待套為 `0006_family_services.sql` 才執行 `pnpm exec wrangler d1 migrations apply DB --remote --config wrangler.staging.local.jsonc`。重列待套清單應為空；原表筆數不變，新增兩個空表、兩個索引及一個撤銷訂閱觸發器。再備份、還原比對，異常立即停寫。完成後回到 CI/CD 第 4 節發布。
4. 登入後在已儲存紀錄展開「照片」或「頭像」。用隔離資料驗證管理員能上傳、家人能看不能改、撤權後不能讀、舊版號不能刪新圖。不要在線上新增驗收樣本。若看不到按鈕，先重新登入再核對生效版本的綁定。

**同步、備份與停用：** D1 `portal_gallery` 決定哪些圖可讀，KV 鍵為 `gallery/<revision>`。跨地點[同步可能超過 60 秒](https://developers.cloudflare.com/kv/concepts/how-kv-works/)，先稍後重試。若中斷，管理員可移除未完成項目；`pending` 須等滿 5 分鐘再試。不要直接清表或刪 KV 鍵。備份時先停寫，核對待處理項目，依 `ready` 索引將對應的 JPEG、鍵及校驗碼另存加密副本，核對筆數和大小；整庫 SQL 或首頁匯出都不能還原圖檔。移機在隔離環境配對相同索引、版本鍵及圖檔驗讀。暫停照片可備份後移除私人設定的 KV 綁定再發布，保留命名空間和索引；停用期間不可直接刪除附圖紀錄。重新綁定務必用原 ID。

### 0007：加密備份、原圖及還原

**先看目前狀態。** 以[專案現況](../project-status.md)及站內管理員的「最近排程」為準。網站不需 Mac 開機；備份需要這台 Mac 的登入工作階段、網路、Wrangler 授權與足夠磁碟。沒有自動升級、公開相簿、寄信或刪除歷史備份。本機和雲端都要定期看容量。

**原機第一次接通 Drive**

1. Finder 按 Command＋Shift＋G，前往 `~/Library/Application Support/HsuFamily-Archive`。雙擊「啟用 Google Drive 備份.command」。確認說明後輸入 `GO`。只在 Google 畫面選要保管全家備份的私人帳號及授權，別將驗證碼貼進聊天。若要求整顆硬碟存取、付費或帳號不符，取消。
2. 工具會在本機顯示帳號。確定正確才輸入 `YES`。它先做完整備份，確認剩餘容量，使用私人 `HsuFamily-Archive-v1` 資料夾。只傳加密檔，清單最後寫入。首次必須從雲端重新下載到獨立目錄、解密驗證成功，才會開啟日後同步。
3. 重新展開照片區，應見「雲端已驗證」。仍是「僅本機備份」、失敗或超過 48 小時就不要丟掉原圖。原圖選項會被鎖住，預覽仍可使用。備份資料夾不可開共用。登入網站、Codex 連接的雲端硬碟、相簿連結與 Email 寄信授權均不能替代這次同意。

**重建環境或改版（原機已設定就不要重做）**

1. 取與站台同一已通過 CI 的乾淨版本；在 `frontend` 依鎖檔安裝，備妥 Node 22、age／age-keygen、OpenSSL、rclone。複製已核准的私人 Wrangler 設定到 Git 忽略位置。核對帳戶、D1、KV、登入來源。依[CI/CD](ci-cd.md)跑檢查。不要把排程指向臨時目錄或可隨時變動的開發分支。
2. 本機設定 `HSU_ARCHIVE_KEYS` 指向專案外、本人所有且權限 700 的目錄；內含 `recovery.agekey`（age）和 `original.pem`（RSA 3072），均 600。**原站一定沿用原鑰**，另留離線密封副本。只有首建時才用 `age-keygen -o` 和 `openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -out` 產生至對應新檔。只把下列輸出的公開部分放到私人設定的 `vars.ARCHIVE_RECIPIENT`；私鑰不進網站、Git、雲端備份或日誌。

```sh
openssl pkey -in "$HSU_ARCHIVE_KEYS/original.pem" -pubout -outform DER | openssl base64 -A
pnpm check:free
pnpm test:archive
pnpm archive local
```

3. 從 0006 升級：確認已備份並依前節在隔離還原副本試套 `edge/migrations/0007_originals.sql`。確認六張應用表相同、外鍵與完整性正常，唯一新增兩張空表為 `portal_originals` 和 `portal_archive_status`。只有待套清單正好是 0007，才按 0006 節同一條 migrations apply 命令執行。重跑本機備份、比對和待套檢查，再發布。回退 Worker 時保留表及暫存，先停用上傳並確認待處理索引，不要以舊版直接移除附圖。
4. 僅在新機並由備份擁有者操作：以下用獨立設定檔與 [Google drive.file](https://developers.google.com/workspace/drive/api/guides/api-specific-auth) 範圍，不使用其他 remote。若已有設定不要重建。更換 OAuth 應用可能看不到舊檔，見 [rclone Drive](https://rclone.org/drive/#drive-file)。核對登入帳號後才執行最後一行。

```sh
family_backup="$HOME/Library/Application Support/HsuFamily-Archive"
rclone config create hsufamily-drive drive scope drive.file --config "$family_backup/drive.conf" --no-output
chmod 600 "$family_backup/drive.conf"
rclone mkdir hsufamily-drive:HsuFamily-Archive-v1 --config "$family_backup/drive.conf" --drive-scope drive.file
rclone lsjson hsufamily-drive: --config "$family_backup/drive.conf" --drive-scope drive.file --drive-skip-shortcuts --drive-auth-owner-only --metadata --drive-metadata-permissions read --include '/HsuFamily-Archive-v1' --include '/HsuFamily-Archive-v1/'
# 只在唯一目標是資料夾、owner 為指定帳號、permissions 只有該擁有者時才執行：
pnpm archive activate
```

實測此版 rclone 的 Google Drive 後端不支援 `config userinfo`，請以上述資料夾中繼資料核對，不要分享含個資的原始輸出。原機工具已改用相同檢查。Google 登入頁的權限是「透過此應用程式使用的特定檔案」，不是只限該路徑；備份程式才負責限定資料夾。rclone 的共用 OAuth 用戶端已公告退場，這次成功不代表未來不會中斷。若失效，先保住本機備份，依 [rclone 說明](https://rclone.org/drive/#making-your-own-client-id)評估專用用戶端，使用相同最小權限，核對舊檔可見性並試還原後再切換。不要為了找回舊檔開放整顆硬碟。

### 排程、失敗與取回

- 本機 LaunchAgent：`~/Library/LaunchAgents/local.hsufamily.archive.plist`。登入載入及 Mac 當地時間每天 09:15 執行 `node scripts/archive/cli.mjs daily`。固定 Node 與工作目錄，環境帶上述金鑰目錄及工具搜尋路徑。換機或更新時先停排程，核對乾淨版本、工具、私鑰與路徑，再用 `plutil -lint` 驗證 plist。執行下面對應的**單行**，不要連續照抄全部。

```sh
# 檢查 runs、last exit code（0 表示成功），再看備份主目錄 daily.log、daily-errors.log 及 latest.json
launchctl print "gui/$(id -u)/local.hsufamily.archive"
# 已載入時手動補跑
launchctl kickstart "gui/$(id -u)/local.hsufamily.archive"
# 暫停前確認未在執行
launchctl bootout "gui/$(id -u)" "$HOME/Library/LaunchAgents/local.hsufamily.archive.plist"
# 恢復時才執行，載入即跑一次
launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/local.hsufamily.archive.plist"
```

- 每次整庫備份、只重抓新照片；首次、台北星期日或距完整成功已滿七天則完整重讀可用 KV。每次本機還原，啟用 Drive 後每次核對密文；完整備份或有待處理原圖時另做雲端還原。驗證成功只清掉已確認歸檔的原圖暫存，不清除預覽。每次啟用只上傳當次快照所需的檔案，不補傳既往歷史清單。
- 授權到期、容量未知或不足、摘要不符、照片未完、同名衝突時停止；站內可能顯示舊時間。先查 `pnpm exec wrangler whoami`、登入狀態、網路、Drive 空間和檔案權限；不要購買空間。若偵測 `running` 殘留，先確認無備份程序才移走空鎖目錄。完好的 pending 原圖可在下次排程校驗後恢復；缺檔或損毀要核對原檔，不直接清除。首次啟用失敗需重新跑 activate。舊版不輪替；新版預設只預覽。
- `pnpm archive verify <清單檔名>` 驗本機；`pnpm archive restore <清單檔名>` 從 Drive 隔離下載演練後移除演練副本，兩者均不覆蓋正式 D1。清單為 `snapshots` 下的 `manifest-….age`，不是完整路徑。災難復原時先保留整份可信的密文至新機 snapshots，不要只取清單。以 age 解開清單得資料庫檔、照片鍵與檔名映射，在隔離環境還原 SQL 與相同 KV 版本鍵，核對筆數、登入、角色、圖片、外鍵後另行決定切換。
- `pnpm archive extract <清單檔名> <照片版本 UUID>` 由已驗證本機快照另存原始位元組至主目錄的 `recovered-版本.bin`，不覆寫同名檔。版本由隔離還原後的照片索引查詢。這是明文，可能含位置，確認類型後再改副檔名，交給授權人並妥善保管。

### 0008：不靠 Mac 的排程（未啟用前以[現況](../project-status.md)為準）

**先辨識兩個保險箱。** 舊版在家中電腦做整庫 SQL＋age、照片增量、另存 Drive。新版另加 Cloudflare 排程：每日一份七張業務表快照＋媒體，另想防帳戶遺失才加專用 Drive。兩者格式、資料夾、授權不同，不互相接管。不論何者，網站設定、Access 政策、部署程式、外部相簿、私鑰均不在資料備份內。保留程式版本、私人設定及兩把私鑰的離線加密副本，先證明另一台機器能讀。

1. **費用與切換門檻。** 先照 [CI/CD](ci-cd.md) 核對同版 CI、帳單、Workers Free、D1 個數與用量、Cron 名額、KV、原站和復原點。任何不確定先停。只用既有免費帳戶，不買方案、網域或附加服務。新庫仍屬同一帳戶，共用免費讀寫與 CPU 預算。[D1 限制](https://developers.cloudflare.com/d1/platform/limits/) · [Workers 限制](https://developers.cloudflare.com/workers/platform/limits/)。
2. **試還原。** 通知暫停編輯，確認沒有正在執行的排程，先執行 `pnpm archive local`。用輸出的清單執行 `pnpm archive verify 清單檔名`。隔離重建舊庫，試套 0008；檢查完整性、外鍵、既有八表逐筆相同。確認線上只待 0008 才執行 `pnpm exec wrangler d1 migrations apply DB --remote --config wrangler.staging.local.jsonc`。再做一次獨立加密還原與比對。失敗停在原版本，不刪庫。
3. **建立專用庫。** 確認帳戶尚無同名資源、額度足夠，才首次執行 `pnpm exec wrangler d1 create hsu-family-vault --no-update-config --config wrangler.staging.local.jsonc`。若已有庫，先確認歸屬和內容，不重建。把範本 `wrangler.vault.jsonc` 複製為受忽略、權限 600 的 `wrangler.vault.local.jsonc`。name 改為 `hsu-family-vault`，DB 物件和 kv_namespaces 完整取自私人站；VAULT 的 database_name 改為新庫名稱、database_id 填新 ID。新增 vars，只含私人站相同的 ARCHIVE_RECIPIENT 公鑰。兩個庫 ID 不可相同，兩個 migrations_dir 不可互換。不要加入路由、HTTP 入口、明文 OAuth 或私鑰。
4. **分開驗收。** 在乾淨的 frontend 逐行執行下列指令。若不是全新專庫、待套不是單一 0001、乾跑含額外服務、原站資料比對不一致或任何命令失敗，停止。確認排程是唯一執行入口後，再更新主網站。

```sh
git check-ignore wrangler.vault.local.jsonc
pnpm vault check
pnpm exec wrangler deploy --dry-run --config wrangler.vault.local.jsonc
pnpm exec wrangler d1 migrations list VAULT --remote --config wrangler.vault.local.jsonc
pnpm exec wrangler d1 migrations apply VAULT --remote --config wrangler.vault.local.jsonc
pnpm exec wrangler deploy --config wrangler.vault.local.jsonc
pnpm exec wrangler deployments status --config wrangler.vault.local.jsonc
```

5. **核對真實排程。** [Cron](https://developers.cloudflare.com/workers/configuration/cron-triggers/) 每 5 分鐘嘗試一次（一天 288 次），不是每次都備份全庫。等設定傳播及媒體排空，查 `portal_storage_health` 的 vault 時間、結果、容量；用下節 verify 驗證台北當天的快照。以另一台電腦演練成功，再決定是否退役舊排程。雲端只核對密文，永遠不要把金鑰交給排程。

**限制與故障。** 每張表最多 2,500 筆、快照未加密前最多 1,000,000 bytes、單件密文最多 6 MiB、備援庫密文合計上限 360 MB（不含資料庫結構）。每輪最多新增一個媒體，全部就緒才提交當日第一份快照。快照之後的修改等下一份；有積壓時可能超過一天。空間不足、照片狀態未完成、舊原圖只在舊 Drive 而 KV 無檔、運算超時均可能阻擋新快照。查最近成功時間，不要只看排程有觸發。先隔離取回缺件、排除未完成狀態或另存備份；不清空、不升級。VAULT 不自動刪歷史。若要停用，先在控制台停用該 Worker 的排程，保留兩個庫和舊排程。

### 選配：無 Mac 時也送到 Drive

需要另外同意 Google 專用授權。舊 rclone 登入不會自動延伸給雲端。若無法核對擁有者、免費用量或授權範圍，就保留原設定。不要把任何授權碼、token 或用戶端機密貼到聊天、命令列參數或 Git。

1. 由指定帳戶在 Google Cloud 建立專用 OAuth 用戶端，僅使用 [Drive API](https://developers.google.com/workspace/drive/api/guides/limits)，不開通計費與付費層級。透過可信任的 [OAuth 離線同意流程](https://developers.google.com/identity/protocols/oauth2/web-server) 只授予 [drive.file](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)。測試狀態授權可能很快到期，需另驗更新。不要共用 Mac 的 drive.conf 或改授整顆硬碟。
2. 用同一 OAuth 應用在「我的雲端硬碟」根目錄建立全新私人資料夾，僅自己有權限，與舊備份分開，勿用共用雲端硬碟。只在 **hsu-family-vault** 的 Settings → Variables and Secrets 以 Secret 設 `DRIVE_CLIENT_ID`、`DRIVE_CLIENT_SECRET`、`DRIVE_REFRESH_TOKEN`、`DRIVE_FOLDER_ID`，一次套用四項。全部缺少就不外傳，部分缺少會報錯。
3. 先在隔離環境測試授權。正式排程每輪最多傳一件，先媒體後快照，重新下載比對；開始上傳前需能多留 100 MB。限制為只建立新檔，重名不一致、多人共用或剩餘未知即停止。核對專用資料夾日期、管理頁「雲端密文核對」、跨日授權及以下離線還原。若重建資料夾，已標為上傳的檔案不會自動重送，需先核對全部舊副本。停用時移除四個 Secrets、撤銷這個專用 OAuth，保留既有檔案。

### 換機演練：只讀核對或隔離匯出

在可信電腦取得相同提交的完整 frontend，依鎖檔安裝並使用 Node 22.24。從離線副本找回 `original.pem`，所在私人目錄以 `HSU_ARCHIVE_KEYS` 指定，檔案只准本人讀寫。日期選有成功快照的台北日期。以下兩條路擇一：

- **從 VAULT：** 還原兩份私人設定，確認 `HSU_VAULT_DOWNLOAD` 未設定，登入 Wrangler，執行 `pnpm vault check`。只讀專庫，不讀網站的即時表。
- **完全離線：** 用 Drive 擁有者帳戶下載專用資料夾，解壓確保 `day-日期.jwe` 與所需 `gallery-版本.jwe`、`original-版本.jwe` 位於同一層。把 `HSU_VAULT_DOWNLOAD` 設為該目錄的絕對路徑，不需 Cloudflare 登入、Mac 或 rclone。舊版 .age 請依上方舊版還原流程，不能混用。

```sh
pnpm vault verify YYYY-MM-DD
pnpm vault export YYYY-MM-DD /私人加密磁碟/全新空路徑
```

第一行只在記憶體驗證七表、外鍵、資料完整性、預覽解碼、原圖解密；第二行是選用，會建立**尚不存在**的目錄。僅成功結束才採用：包含敏感明文 portal.sqlite、snapshot.json、JPEG 和仍加密的原圖 JWE。中斷的目錄也需保護。還原不寫線上；隔離環境另核對筆數、版本、原圖、登入、撤權與排程，再決定是否切換。沒有私鑰無法復原。

### 保留規則、清理與 Mac 瘦身

- `pnpm archive preview` 只盤點舊版本機與 rclone 專用 Drive。兩邊均須有同一份未滿 24 小時的最新成功備份。每組取回驗證，會耗下載時間和暫存空間。台北每日最後一份，週一換週；本機取最近 7 日、4 週，Drive 取 14 日、8 週、12 月、5 年，聯集去重，缺日不補造。保留遷移前後、仍受引用的照片、最後引用未滿 90 天的快照。重要升級前後把清單檔名加入主目錄 `pins.json`（權限 600，JSON 字串陣列）。未知孤檔不清理。
- `expired` 是候選組數，`bytes` 是候選檔案總量，不是已釋放空間。預設不動檔。**另行確認清單後**才可手動執行 `pnpm archive rotate 預覽的64位核准碼`。它會重查兩邊並比對核准碼，本機同層隔離至 quarantine-核准碼，Drive 只移到垃圾桶。不排程執行、不清空垃圾桶。若中斷，先核對兩邊；還原時先放回資料檔與仍共用的照片，再放清單並執行 verify，不覆寫同名檔。這套輪替不處理 VAULT 或新 Drive。
- **縮小排程環境。** 在相同平台乾淨 frontend 依鎖檔安裝，執行 `node scripts/archive/runtime.mjs /專案外/新版本路徑`。只含排程程式與依賴；Node、age、rclone、私人設定、金鑰和備份不在裡面。將正確的 wrangler.staging.local.jsonc 放到新版本的 frontend，權限 600。先在該目錄用固定 Node 執行 `scripts/archive/cli.mjs verify 最新清單檔名`。備援收據須待 0008 和新排程運作；未驗收勿換。切換時停舊排程，更新 plist 的 WorkingDirectory 和啟用工具路徑，檢查後重載，觀察執行碼、當天等候原圖和隔天回讀。失敗改回原路徑。瘦身不清除舊環境或快照。

### 重做登入與固定網址

1. 在 Zero Trust → Access controls → Policies 新增可重用政策。動作 `Allow`，條件 `Include → Emails`，只加入核准的測試信箱；在測試 Worker → Access 選 `All traffic`，套用該政策。
2. 在測試設定啟用 `workers_dev: true`，保留 `preview_urls: false`，先不放 `vars`。部署後，用無登入瀏覽器或 `curl -I` 確認首頁與 `/api/hosted/auth/me` 導向正確的 Access 登入頁。如果沒有被擋，立刻關回 `workers_dev`，修好再繼續。
3. 維運者只在測試 D1 新增核准信箱的 `Admin`，不用猜測或預填 Access subject。從測試 Worker → Access 取得應用 AUD 與 JWKS；JWKS URL 的來源是簽發者。在 Git 忽略的設定檔加入下方三項，以實際測試環境替換，再部署、重做匿名檢查。第一次成功登入後查 `portal_access` 的角色、啟用及身分綁定；不要把信箱或設定值放進 Git。
4. **要關閉測試站：** 先把 `workers_dev` 關回 `false`，維持 `preview_urls: false`，重新部署，再確認固定網址不可用。若只撤銷某個帳號，先把測試 D1 的該帳號 `active` 設為 `0`，再從 Access 政策移除其信箱；還有有效的 Access 工作階段時，D1 的停用仍會拒絕 API。不要刪除正式服務或原始資料。

```json
{
  "vars": {
    "PORTAL_ORIGIN": "https://example.workers.dev",
    "ACCESS_ISSUER": "https://example-team.cloudflareaccess.com",
    "ACCESS_AUDIENCE": "<測試應用的 AUD>"
  }
}
```

## 選配：開啟或暫停每日 Email

登入驗證碼與每日提醒是兩件事。以下須由可信任的寄件帳號持有人授權；未完成時不宣稱會自動寄信。全程不買網域、寄信方案或付費排程。若先前已完成，先核對現況，不要建立第二套。

1. **準備寄件人。** 由本人用同意寄信的帳號開 [Apps Script](https://script.google.com/)，新增不共用的獨立專案，將 `frontend/scripts/family-mail.gs` 完整貼到程式碼編輯器並儲存，時區選 `Asia/Taipei`。不部署成網頁，不加共用編輯者。收件人會看見寄件信箱，寄件帳號可接觸收件信箱與分類件數。
2. **限定排程身分。** 在 Zero Trust → Access 建立一個專用 [Service Token](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/)，設到期日並私下記錄換發時間。在**原站同一個 Access 應用**另加 `Service Auth` 政策，Include 只選 `Service Token` 的這一枚，保留家人原有 Allow 政策。不可選 Any Service Token、Everyone 或 Bypass。不要給排程 D1 帳號、管理員或部署權限。
3. **保存設定。** 在 Apps Script「專案設定 → 指令碼屬性」填三項：`PORTAL_ORIGIN` 是私人設定中完整的 HTTPS 來源，不加結尾斜線；`CLIENT_ID`、`CLIENT_SECRET` 分別是剛才的 Client ID 與密鑰。密鑰只放指令碼屬性，不放原始碼、Worker、Git、對話或截圖。只將同一個 Client ID 填到私人設定的 `vars.REMINDER_CLIENT_ID`，保留既有變數，按 CI/CD 第 4 節重新發布。
4. **先不寄信。** 本人手動執行 `checkFamilyDigest`，核對並授權網路請求與寄信，在「執行項目」確認成功。預檢成功不代表已寄出；遇登入重導或失敗，查來源、Access 政策、權杖期限和兩邊 ID，不放寬權限。Worker 驗簽後只讓指定排程讀 `GET /api/hosted/digest`；一般登入者不能取名單，排程不能讀家族紀錄。不得把回應或權杖寫進日誌。
5. **設定每日觸發器。** 在「觸發條件」新增唯一一個 `sendFamilyDigest` → 時間驅動 → 每日 → 台灣上午 8 至 9 點。[實際執行時間不是整點保證](https://developers.google.com/apps-script/guides/triggers/installable)。本人在首頁「我的 Email 提醒」選類別並儲存，等有真實符合項目的那天核對執行結果與信件。不要用手動正式寄送來測試：它會寄給當日所有符合條件且已訂閱的家人。
6. **故障與停用。** 沒有符合項目就不寄。已開始寄送便先記錄台北日期 `ATTEMPTED_DAY`，中斷也不自動重送，勿手動清除。只停一位請本人退訂；撤權須同時停用 D1 資格。整體暫停先停用或移除觸發器，撤下專用 Service Auth 政策並撤銷權杖，再移除指令碼連線屬性及 `vars.REMINDER_CLIENT_ID`，依同一流程發布並驗證原登入照常。既有偏好仍保留，重啟前核對訂閱與寄件人。

## 費用與超量處理

**允許功能暫停，不允許付費續用。** 入口網依 Workers Free 及 Zero Trust 免費方案設計，不連接 R2／Images。超出每日請求或讀寫額度就等下次重置（每天台灣時間上午 8 點，UTC 00:00）；儲存容量不會每日重置，滿了先停寫、備份與核對，不能自動清資料。Cloudflare 的 Billing → Billable usage 只反映已統計期間，另查 Subscriptions、Spend limits 和各產品用量。實查日期與範圍見[專案現況](../project-status.md)。

| 項目 | 免費限制、超量時怎麼辦 |
| --- | --- |
| [Workers Free](https://developers.cloudflare.com/workers/platform/limits/) | 每日 10 萬請求，每次 CPU 10 毫秒。日請求額度用完，超量請求會受限；維持 Free，不為超量自動升級。 |
| [D1 Free 用量](https://developers.cloudflare.com/d1/platform/pricing/) · [容量](https://developers.cloudflare.com/d1/platform/limits/) | 每日讀 500 萬列、寫 10 萬列；帳戶總 5 GB，單庫 500 MB。列數不是請求數。用量到頂時相關查詢或寫入失敗；先看 D1 指標及查詢讀寫列數，不升級。 |
| [Access Free](https://www.cloudflare.com/plans/zero-trust-services/) · [席次管理](https://developers.cloudflare.com/cloudflare-one/team-and-resources/users/seat-management/) | 用量以 Zero Trust 方案和帳戶席次為準，不是以網站瀏覽次數計。新增家人前先確認可用席次；不足時不自動加購。 |
| [Workers KV Free](https://developers.cloudflare.com/kv/platform/pricing/) | 帳戶共享 1 GB；每天讀 10 萬次，寫入、刪除、列舉各 1,000 次。本站按索引位元組總量（含處理中）達 800 MB 提醒、達 900 MB 停止新增；會超過 900 MB 的單筆也拒絕。這不是帳戶硬上限，實際可用空間可能更少。 |
| [Google Apps Script 配額](https://developers.google.com/apps-script/guides/services/quotas) | 一般個人帳號每天 100 位收件人，依 Google 配額週期，不套用 Cloudflare 重置時間。本站最多 50 位有效已訂閱者；超過、資料超出安全上限或剩餘收件額度不足就暫停，不切付費管道。 |
| [R2](https://developers.cloudflare.com/r2/pricing/#free-tier)／[Images](https://developers.cloudflare.com/images/pricing/) | 不接。R2 帳戶用量超出免費額度可收費；不能以免費用量當成止扣。若帳戶為其他用途另有訂閱，不能把此專案不綁定解讀成整個帳戶不會扣款。 |

[Cloudflare 支出限制](https://developers.cloudflare.com/billing/manage/spend-management/)只適用支援的產品操作，不是整個帳戶的硬上限；[預算警報](https://developers.cloudflare.com/billing/manage/budget-alerts/)是通知。用 `workers.dev`，不買網域、主機、額外常駐站或寄信服務。正式使用門檻見[專案現況](../project-status.md)。

### 停用不需要的 R2 訂閱

先確認是入口網所屬帳戶。以下分開核對網站、整個帳戶與帳單；網站沒有綁定不能代替後兩項。

1. **網站。** 在 `frontend` 執行 `pnpm check:free`，再依 [CI/CD 第 4 節](ci-cd.md)查目前承接流量的版本。用 `pnpm exec wrangler versions view <版本識別碼> --config wrangler.staging.local.jsonc` 在本機看綁定，不能有 R2 或 Images。只查 D1 的 `SELECT COUNT(*) FROM portal_photos;`；有舊照片引用先釐清來源，不讀取或刪除檔案。
2. **帳戶。** 在 R2 → Overview 核對所有適用區域的儲存桶、物件、未完成上傳和近期用量；再核對其他 Workers、Pages、外部 S3 用戶端與備份排程。若用 Wrangler，`pnpm exec wrangler r2 bucket list` 只列預設區，其他區域依[官方區域說明](https://developers.cloudflare.com/r2/reference/data-location/)加 `--jurisdiction`。列桶也計入 A 類操作，勿輪詢。權限不足或區域查詢失敗不等於空白；確認該區不適用或補驗。仍有用途、資料或未解疑點就停，不清空儲存桶。
3. **只取消 R2。** 確定無需保留且已獲授權後，由具帳單權限者開[帳單頁](https://dash.cloudflare.com/?to=/:account/billing) → Subscriptions → R2 Paid → Cancel。核對產品、日期及影響；若要求刪除資料、變更其他服務或另行付費就停。不要取消 Workers、Zero Trust 或整個帳戶。
4. **驗收。** 重新開啟訂閱頁，確認是否顯示預定終止及日期。依[官方取消說明](https://developers.cloudflare.com/billing/manage/cancel-subscription/)，一般在本計費期末生效；到期後再查是否已終止、核對最終帳單及網站登入。取消不會沖銷既有費用。尚未送出、已排定、已生效要分開記在[專案現況](../project-status.md)，不可把當期零元寫成已取消。
