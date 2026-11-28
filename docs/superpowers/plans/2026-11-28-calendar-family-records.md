# Calendar Family Records Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox syntax for tracking.

**Goal:** 歷年行程能新增和篩選區間，私人活動月曆能查看行程及到期備忘。

**Architecture:** 行程沿用原欄位與版本規則。日期重疊在服務端處理。Cloudflare 的摘要端點只回傳日曆需要的欄位，透過 React Query 與原紀錄的變動一起更新。

**Tech Stack:** React、TypeScript、Zod、React Query、Cloudflare Worker／D1、Vitest。

**Spec:** `docs/superpowers/specs/2026-11-28-calendar-family-records-design.md`

## Global Constraints

不改農曆、登入與角色，不加付費服務、照片儲存或依賴。日期以 `YYYY-MM-DD` 比對。舊紀錄無遷移。維持正式站、公開展示、既有本機改動。

## Review Focus

跨年且開始在查詢之前；無結束日的舊筆；反向及不合法日期；空備忘到期日；月曆來源錯誤不遮蔽既有活動；手機窄畫面仍可選日期。

### Task 1: 行程日期欄與篩選

- [ ] 在 `edge/tests/records.test.ts` 驗證重疊、關鍵字、分頁、邊界與無效區間。`FormsAccessibility.test.tsx` 驗證送出含正確結束日及錯誤提示。先重跑兩檔，須看到新增案例失敗。
- [ ] `family-records.ts` 的 `itineraryQuery` 接受 `from`、`to`；`records.ts` 以有界參數處理日期重疊。`ItineraryDialog.tsx` 新增選填結束日，`useItineraries.ts` 與頁面傳入並顯示區間。
- [ ] 重跑測試並驗證回退模式不會取得錯誤的未篩選結果。

### Task 2: 私人月曆摘要

- [ ] 在服務端測試先驗證 `/api/hosted/agenda` 會回傳區間相交行程和區間內的到期摘要，不含內文、不接受無效區間。UI 測試驗證只有實際日期顯示、現有活動仍可用。
- [ ] 新增服務端摘要與共享資料契約；前端從獨立查詢顯示「行程／家務」與點選日期後的明細，不複製資料。在原紀錄異動後失效摘要。
- [ ] 全套驗證，再同步 Markdown 與 HTML；隔離站只發布綠燈的提交。

### Task 3: 照片另行交付

- [ ] 依照片儲存成本限制另開設計及測試，不對雲端建立資源，不將不可上傳的介面視為完成。
