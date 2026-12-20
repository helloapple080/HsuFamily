-- 不更動既有日期和版本。首次確認完成時再保留原有的上次處理日。
ALTER TABLE portal_household_notes ADD COLUMN repeat_months INTEGER
  CHECK (repeat_months IS NULL OR repeat_months IN (1, 3, 6, 12));

-- 同筆備忘的週期、日期與歷史一次更新。上限與 householdHistoryLimit 一致，不覆蓋舊紀錄。
ALTER TABLE portal_household_notes ADD COLUMN completion_history TEXT NOT NULL DEFAULT '[]'
  CHECK (json_valid(completion_history) AND json_type(completion_history) = 'array'
    AND json_array_length(completion_history) <= 240);
