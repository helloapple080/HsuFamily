'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useMembers } from '@/hooks/useMembers'
import type { ParticipantSnapshot } from '@/types/event'

interface ParticipantPickerProps {
  original: ParticipantSnapshot[]
  selected: ParticipantSnapshot[]
  onChange: (people: ParticipantSnapshot[]) => void
}

export function ParticipantPicker({ original, selected, onChange }: ParticipantPickerProps) {
  const { data: members = [], isPending, isError, refetch } = useMembers()
  const [filter, setFilter] = useState('')
  const active = new Map(members.filter((member) => member.isActive).map((member) => [member.id, member]))
  const originalIds = new Set(original.map(({ memberId }) => memberId))
  const selectedIds = new Set(selected.map(({ memberId }) => memberId))
  // 舊紀錄保留參加當時的名字；改名、隱藏或移除成員都不能覆寫舊名單。
  const choices = [
    ...original,
    ...Array.from(active.values()).filter(({ id }) => !originalIds.has(id)).map(({ id, name }) => ({ memberId: id, name })),
  ]
  const keyword = filter.trim().toLowerCase()
  const visible = choices.filter(({ memberId, name }) => {
    const member = active.get(memberId)
    return !keyword || [name, member?.name, member?.title].some((text) => text?.toLowerCase().includes(keyword))
  })
  const full = selected.length >= 100

  return <fieldset className="min-w-0 space-y-2">
    <legend className="text-sm font-medium">同行家人（選填）</legend>
    <p className="text-xs text-muted-foreground" role="status">
      {selected.length ? `已選 ${selected.length} 人。 ` : ''}{full ? '最多 100 人，請取消勾選後再加入。' : '儲存當時的姓名，之後改名或隱藏不會更動舊行程。'}
    </p>
    {isPending ? <p role="status">正在載入成員…</p> : isError ? (
      <p role="alert">無法載入成員，原有名單會保留。<Button type="button" variant="outline" className="h-11" onClick={() => void refetch()}>重試</Button></p>
    ) : choices.length === 0 ? (
      <p className="text-sm text-muted-foreground">目前沒有可選的成員，可先到家庭成員頁新增。</p>
    ) : <>
      {(choices.length > 8 || filter) && <Input type="search" aria-label="篩選同行家人" placeholder="輸入姓名或稱謂"
        className="h-11 glass-input" autoComplete="off" value={filter} onChange={(event) => setFilter(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.preventDefault()
        }} />}
      {visible.length === 0 && <p role="status">找不到符合的家人。</p>}
      <div className="grid max-h-52 grid-cols-1 gap-1.5 overflow-y-auto p-1 sm:grid-cols-2">
        {visible.map((person) => {
          const { memberId, name } = person
          const member = active.get(memberId)
          const checked = selectedIds.has(memberId)
          const hint = member ? (member.name === name ? member.title : `現名：${member.name}`) : '舊紀錄'
          return <label key={memberId} className="flex min-h-11 min-w-0 cursor-pointer items-center gap-2 rounded-lg border px-2 py-1 has-checked:border-primary has-checked:bg-secondary has-disabled:opacity-60">
            <input type="checkbox" checked={checked} className="size-5 shrink-0 accent-primary" disabled={full && !checked}
              onChange={(event) => onChange(event.target.checked
                ? [...selected, person]
                : selected.filter((entry) => entry.memberId !== memberId))} />
            <span className="wrap-anywhere">{name} <span className="text-xs text-muted-foreground">{hint}</span></span>
          </label>
        })}
      </div>
    </>}
  </fieldset>
}
