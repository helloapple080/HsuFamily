# 許氏入口網：從建立到交接

[文件中心](README.md) · [專案現況](project-status.md) · [瀏覽器版](project-history.html)

這是可追溯的專案時間線，不是逐字聊天備份，也不是新的部署指令。時間以台北日期與 Git 記錄為準；「設計／實作／發布」分開記。查最新功能或驗收請回「專案現況」。

## 建置與交付時間線

| 階段 | 問題與成果 | 可回查依據 |
| --- | --- | --- |
| 2026-07-23：原版建立 | 以 ASP.NET Core／.NET、MongoDB 與 Next.js 做家族入口。早期要求先修 Critical／High，再處理其餘風險和使用流程。 | 初始 `2bd3114`；[原版架構](02-系統與架構全覽.md)、[風險修復台帳](03-安全風險與修復台帳.md)。 |
| 2026-07-24～25：加固與治理 | 分離後端職責、修正驗證和部署安全，加入可執行測試、CI／供應鏈閘門、開發及主管文件。 | [完整修復設計](superpowers/specs/2026-07-24-hsufamily-comprehensive-remediation-design.md)、[需求與 Skills 紀錄](06-對話需求驗收與Skills紀錄.md)、[PR #1](https://github.com/helloapple080/HsuFamily/pull/1)。 |
| 2026-07-25：公開展示 | GitHub Pages 提供可分享的唯讀展示，以合成資料隔離家族資料。沒有用它部署後端或登入。 | `bbe6168`、[展示設計](superpowers/specs/2026-07-25-github-pages-demo-design.md)、[展示計畫](superpowers/plans/2026-07-25-github-pages-demo.md)。 |
| 2026-07-25～29：跨年農曆、主題與照片 | 加入深淺色切換、農曆重複規則與舊架構的受控照片管線；Google Drive 供應商曾在舊版實作。這不是現行 Cloudflare 的照片上傳方案。 | `07f0d57`、`42276db`、`9d2ca95`；[照片、農曆與主題設計](superpowers/specs/2026-07-25-family-media-lunar-theme-design.md)。 |
| 2026-11-11～12：簡化自架 | 曾準備 Cloudflare Tunnel；因不優先用家用主機，轉做 Next.js／Supabase 的隔離預覽與多項私人功能。舊執行程式退出工作分支，保留離線轉換與回退。 | `2ebe59f`、`95f3055`、`5e15500`、`93d2016`；[Supabase 設計](superpowers/specs/2026-11-11-supabase-portal-design.md)、[MongoDB 離線工具](superpowers/notes/2026-11-12-legacy-converter.md)。 |
| 2026-11-16～18：轉向私人 Cloudflare | 以 React＋Vite 維持現有 React 功能，Access 把關，Worker 綁定 D1；公開展示與私人站分流。新增可照做的 CI/CD，修正響應式、主題樣式及資料更新衝突。 | `a2c2761`、`fc6d46d`、`a8c6fe5`；[Cloudflare 設計](superpowers/specs/2026-11-16-cloudflare-portal-design.md)、[隔離站實作紀錄](guides/cloudflare-staging.md)。 |
| 2026-11-19：家用備忘與手機 | 補上設備與店務紀錄、上次處理／到期欄，優先改善手機導覽與表單。加法遷移前後有備份還原演練。 | `100bf80`、`e09ccab`；[家用備忘設計](superpowers/specs/2026-11-18-household-notes-design.md)、[手機流程設計](superpowers/specs/2026-11-19-mobile-family-workflows-design.md)。 |
| 2026-11-27：活動優先、家人登入 | 進站預設活動月曆，拜拜日期為第二頁籤。家人登入採精確信箱與一次性驗證碼，不加入 Cloudflare 後台。角色操作與日期改動是兩件事。 | `88fdefa`；[CI/CD 發布紀錄](guides/ci-cd.md)、[登入實作與還原流程](guides/cloudflare-staging.md)。 |
| 2026-11-28～29：日期聯動 | 歷年行程支援區間；月曆查詢原行程與到期家務，不重複儲存。新增月範圍限制，沒有資料庫遷移。 | `1ba7648`、`b438689`；[日期聯動設計](superpowers/specs/2026-11-28-calendar-family-records-design.md)、[執行計畫](superpowers/plans/2026-11-28-calendar-family-records.md)。是否發布以 [專案現況](project-status.md) 為準。 |
| 2026-12-07：供應鏈稽核 | 修補本機建置及測試相依；CI 把開發相依納入稽核，固定 Actions 提交。未發布。 | [套件稽核、修復與驗證](guides/dependency-security.md)。 |
| 2026-12-18：AI 開發指引校正 | 依現行程式修正四項專案技能、啟動及審查流程；分開私人站、回退版與展示版。個人設定只作用於本機工作樹，未部署。 | [開發者手冊](guides/developer.md)的「AI 接手與工作樹設定」與[本機驗證](project-status.md)。 |
| 2026-12-19：家庭首頁與行動操作 | 跨區搜尋、五區導覽、月曆整合、同行者、保養歷史、Drive 受限連結、日曆檔、管理員匯出。用既有資源、加私人站設定檢查，未新增付費服務或部署。 | [家人流程](guides/user.md)、[0005 及備份還原](guides/cloudflare-staging.md)、[本機驗證與發布關卡](project-status.md)。 |
| 2026-12-21：同站更新 | 依同版 CI 完成加密備份、試還原、D1 0005 及私人站更新。未切換正式資料來源、未開付費服務。 | [發布紀錄](guides/ci-cd.md)及[驗收範圍](project-status.md)。 |
| 2026-12-24～25：儲存方案 | 私人站改版後確認沒有 R2 綁定或需搬移的舊照片，取消 R2 續約。 | [停止訂閱與後續](guides/cloudflare-staging.md)。 |
| 2026-12-31：站內照片與個人提醒 | 沿用同站，升級 D1 0006，接入私人 KV。完成每日摘要程式，寄信授權及啟用另驗。 | [發布與備份](guides/ci-cd.md)、[現況與待驗](project-status.md)。 |

## 保留的決策與原因

| 決策 | 採用／不採用的原因 |
| --- | --- |
| 現有 React＋Vite，維持職責分離 | 需求重安全、穩定、便捷與輕量，不重框架。共用 React 功能，沒有為換框架而改用 Vue，也不為家庭流量保留額外 .NET 主機。 |
| 一個私人網址；展示版分開 | 家人只要一個可記錄的入口，不買網域或主機；公開展示只用虛構資料。隔離驗收後可規劃沿用原網址，不因「正式」標籤再買一站。 |
| 站內縮圖與受限相簿分工 | 原採 Drive 連結以避開 R2 計費。2026-12-31 改用 Workers Free 專用 KV 存壓縮副本，D1 控制可見性和容量；原圖與限定少數人的相簿仍由家人管理。額度用盡就停，不開通付費儲存。 |
| 備忘、歷年行程、月曆各管一件事 | 備忘回答「在哪、怎麼做」，行程回答「哪幾天做什麼」，月曆聚合「今天有什麼」。做摘要而不是複製一筆資料，修改後就不需兩處對帳。 |
| 提醒由本人選擇 | 先提供手機日曆檔，再加私人 Apps Script 選配。每天重新計算訂閱項目，只寄分類件數，避免在信箱保留家務或行程內容。不把 Access 驗證碼當作寄信服務，不公開接收任意收件人的轉寄端點。 |

## 歷史成果的適用範圍

原版 `57d1110` 的 [CI](https://github.com/helloapple080/HsuFamily/actions/runs/30112837936) 與 [CodeQL](https://github.com/helloapple080/HsuFamily/actions/runs/30112838098) 是當時 .NET／Next.js 風險修復證據，不是現行 Cloudflare 版的安全認證。歷史 [主管簡報](presentation/HsuFamily-Enterprise-Readiness.pptx)依該基準製作，適合解釋原版過程；主管要看今天的部署、風險與下一步，讀[專案現況](project-status.md)。未能由 Git、文件或部署證據回查的聊天細節，不補寫成事實。
