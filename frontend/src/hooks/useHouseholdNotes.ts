'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import api from '@/lib/api'
import {
  householdDatesHeader, householdLimit, householdMaintenanceHeader, householdNote,
  type HouseholdInput, type HouseholdNote,
} from '@/lib/hosted/household-contract'
import { agendaKey } from '@/lib/hosted/agenda-contract'
import { versionHeaders } from '@/lib/recordVersion'
import { useAuthStore } from '@/stores/authStore'
import type { ApiResponse } from '@/types/api'

type NoteVersion = Pick<HouseholdNote, 'id' | 'version'>
interface SaveNote { input: HouseholdInput; target?: NoteVersion }
const url = '/api/hosted/household'
const noteList = z.array(householdNote).max(householdLimit)
const saved = z.object({ success: z.literal(true), data: householdNote })
const deleted = z.object({ success: z.literal(true), data: z.literal(true) })
const capabilities = { [householdDatesHeader]: '1', [householdMaintenanceHeader]: '1' }

function maintenanceVersion(version: number) {
  return { headers: { ...capabilities, ...versionHeaders(version)?.headers } }
}

export function useHouseholdNotes() {
  const userId = useAuthStore((state) => state.user?.id)
  const queryKey = ['hosted-household', userId] as const
  const client = useQueryClient()
  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey }),
    client.invalidateQueries({ queryKey: agendaKey }),
  ])

  const notes = useQuery({
    queryKey, enabled: Boolean(userId), staleTime: 0,
    queryFn: async ({ signal }) => {
      const { data, headers } = await api.get<ApiResponse<unknown>>(url, { signal, headers: capabilities })
      const supportsDates = headers[householdDatesHeader] === '1'
      return {
        items: noteList.parse(data.data), supportsDates,
        supportsMaintenance: supportsDates && headers[householdMaintenanceHeader] === '1',
      }
    },
  })
  const save = useMutation({
    mutationFn: async ({ target, input }: SaveNote) => {
      if (!notes.data?.supportsDates && (input.completedOn !== undefined || input.dueOn !== undefined)) {
        throw new Error('目前無法儲存備忘日期')
      }
      if (!notes.data?.supportsMaintenance && input.repeatMonths !== undefined) throw new Error('目前無法儲存週期')
      const result = target
        ? await api.put<ApiResponse<unknown>>(`${url}/${target.id}`, input, versionHeaders(target.version))
        : await api.post<ApiResponse<unknown>>(url, input)
      return saved.parse(result.data).data.id
    }, onSuccess: refresh,
  })
  const complete = useMutation({
    mutationFn: async ({ id, version, completedOn }: NoteVersion & { completedOn: string }) => {
      if (!notes.data?.supportsMaintenance) throw new Error('目前無法登記完成')
      const result = await api.post(`${url}/${id}`, { action: 'complete', completedOn }, maintenanceVersion(version))
      saved.parse(result.data)
    }, onSuccess: refresh,
  })
  const remove = useMutation({
    mutationFn: async ({ id, version }: NoteVersion) => {
      const result = await api.delete(`${url}/${id}`, notes.data?.supportsMaintenance ? maintenanceVersion(version) : versionHeaders(version))
      deleted.parse(result.data)
    },
    onSuccess: refresh,
  })
  return { notes, save, remove, complete }
}
