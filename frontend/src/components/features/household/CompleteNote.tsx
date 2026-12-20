import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { planCompletion, type HouseholdNote } from '@/lib/hosted/household-contract'
import { isVersionConflict, versionConflictMessage } from '@/lib/recordVersion'

interface CompleteNoteProps {
  note: HouseholdNote
  today: string
  pending: boolean
  onCancel: () => void
  onConfirm: () => Promise<void>
}

export function CompleteNote({ note, today, pending, onCancel, onConfirm }: CompleteNoteProps) {
  const cancel = useRef<HTMLButtonElement>(null)
  const [error, setError] = useState('')
  const plan = planCompletion(note, today)

  async function confirm() {
    try {
      await onConfirm()
    } catch (problem) {
      setError(isVersionConflict(problem) ? versionConflictMessage : '未能確認結果。請重新載入並核對今天的處理紀錄，再決定是否重試。')
    }
  }

  return <Dialog open onOpenChange={(open) => { if (!open && !pending) onCancel() }}>
    <DialogContent initialFocus={cancel} showCloseButton={false} className="max-h-[90dvh] overflow-y-auto">
      <DialogTitle>今天已完成？</DialogTitle>
      <DialogDescription className="wrap-anywhere leading-relaxed">
        {plan.ok ? `「${note.title}」將記為 ${today}（台北）完成。${plan.dueOn ? `下次到期日：${plan.dueOn}。` : '這是單次事項，將清除到期日。'}` : plan.message}
      </DialogDescription>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <DialogFooter>
        <Button ref={cancel} variant="outline" className="min-h-11" disabled={pending} onClick={onCancel}>取消</Button>
        <Button className="min-h-11" disabled={pending || !plan.ok || Boolean(error)} onClick={confirm}>{pending ? '登記中…' : '確認完成'}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}
