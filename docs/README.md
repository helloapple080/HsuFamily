---
title: 許氏入口網文件中心
aliases: [HsuFamily 文件中心, 許氏入口網知識庫]
tags: [HsuFamily, documentation, Obsidian]
---

# 許氏入口網文件中心

- **第一次使用？** [家人手機圖解](guides/user.md) 從收驗證碼開始，示範找水塔、查拜拜、換濾芯、傳照片及設定提醒。
- **負責管帳號？** [家族管理者手冊](guides/owner.md) 說明加人、停權、查費用、留副本和排除故障。
- **維護程式或交給 AI？** 先看[專案現況](project-status.md)及[開發者手冊](guides/developer.md)。歷史紀錄不能代替現行手冊。

## 資訊去哪裡找

| 想找什麼 | 唯一主要來源 |
| --- | --- |
| 現在線上是什麼版本？哪些功能還沒上線？ | [專案現況與交接](project-status.md) |
| 如何記錄同行家人、定期保養、分享照片或加入日曆？ | [家人手冊](guides/user.md) |
| 要開通哪種角色、確認費用、匯出資料或換人維護？ | [管理者手冊](guides/owner.md) |
| 怎麼在本機跑？AI 接手、專案設定與還原、程式及資料邊界在哪？ | [開發者手冊](guides/developer.md) |
| 怎麼建立私人站、管理帳號、備份或還原資料庫？ | [Cloudflare 隔離站手冊](guides/cloudflare-staging.md) |
| 怎麼修 GitHub 登入、查 CI、發布和回退 Worker？ | [CI/CD 照做手冊](guides/ci-cd.md) |
| 套件稽核查到什麼、修了哪些工具、還有哪些限制？ | [套件與 CI 供應鏈安全](guides/dependency-security.md) |
| 為什麼從 .NET／MongoDB 走到 Cloudflare？當時有哪些取捨與風險？ | [專案沿革與決策](project-history.md) |

## 接手與更新規則

1. **先定位環境。** 開始前看 `git status --short --branch`，保留他人未提交變更。需要判斷線上狀態時，用 CI 綁定的 Git SHA、Cloudflare 部署 ID 或實際執行證據；缺證據就標成未驗證。
2. **只改主文件。** 操作步驟留在各手冊；功能上線狀態、待辦、驗收證據只更新「專案現況」；設計理由與歷史事件留在「專案沿革」或連結到原始規格。新決策註明日期、狀態與依據，不把討論中的方向寫成承諾。
3. **HTML 和 Obsidian 是副本。** Markdown 是原稿，HTML 依 [CI/CD 手冊](guides/ci-cd.md)重新產生，不手改。同步 Obsidian 時先比對，保留使用者自己的筆記，不做刪除式同步；同步後按相對路徑比對內容。Obsidian 沒有程式碼與部署設定，開發請回 Git 工作區。
4. **文件也是公開邊界。** Git、CI 日誌、簡報和同步清單都不放家人信箱、驗證碼、真實紀錄、備份內容或憑證。沒有驗證的歷史不能補造。

## 歷史資料索引（不是現行部署指令）

- 主管簡報：[管理摘要](01-管理摘要.md) · [Open Design 規格](presentation/OPEN-DESIGN.md) · [可編輯 PowerPoint](presentation/HsuFamily-Enterprise-Readiness.pptx)。
- 原版 .NET 稽核：[架構全覽](02-系統與架構全覽.md) · [風險修復台帳](03-安全風險與修復台帳.md) · [舊版部署手冊](04-部署與維運手冊.md) · [成熟度與路線圖](05-企業級成熟度與後續路線圖.md)。
- 原始需求與工具證據：[對話需求驗收](06-對話需求驗收與Skills紀錄.md) · [Skills 自檢](07-Skills全面自檢報告.md)；後續設計與執行計畫見 [專案沿革](project-history.md) 的各階段連結。
