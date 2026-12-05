import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import { api, type PatientQueryParams } from '../lib/api';
import type {
  AgentTaskCreatePayload,
  NoteCategory,
  NoteCreatePayload,
  PatientFormPayload,
} from '../types/patient';

export const queryKeys = {
  stats: ['patients', 'stats'] as const,
  list: (params: PatientQueryParams) => ['patients', 'list', params] as const,
  detail: (id: string) => ['patients', 'detail', id] as const,
  notes: (id: string) => ['patients', 'notes', id] as const,
  summary: (id: string, model?: string) => ['patients', 'summary', id, model ?? 'default'] as const,
  summaryAll: (id: string) => ['patients', 'summary', id] as const,
  agentTasks: (patientId?: string) => ['agents', 'tasks', patientId ?? 'all'] as const,
  telemetry: ['system', 'telemetry'] as const,
};

export function usePatientStats() {
  return useQuery({
    queryKey: queryKeys.stats,
    queryFn: () => api.getStats(),
    staleTime: 30_000,
  });
}

export function usePatientsList(params: PatientQueryParams, enabled = true) {
  return useQuery({
    queryKey: queryKeys.list(params),
    queryFn: () => api.listPatients(params),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
    enabled,
  });
}

/** Loads patients page by page for the virtualized list; call fetchNextPage near the end. */
export function usePatientsInfinite(params: Omit<PatientQueryParams, 'page'>, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: ['patients', 'infinite', params] as const,
    queryFn: ({ pageParam }) => api.listPatients({ ...params, page: pageParam }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.total_pages ? last.page + 1 : undefined),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
    enabled,
  });
}

export function usePatient(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.detail(id ?? ''),
    queryFn: () => api.getPatient(id!),
    enabled: Boolean(id),
  });
}

export function usePatientNotes(patientId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.notes(patientId ?? ''),
    queryFn: () => api.listNotes(patientId!),
    enabled: Boolean(patientId),
  });
}

export function usePatientSummary(patientId: string | undefined, model?: string) {
  return useQuery({
    queryKey: queryKeys.summary(patientId ?? '', model),
    queryFn: () => api.getSummary(patientId!, model),
    enabled: Boolean(patientId),
    staleTime: 60_000,
  });
}

/** Regenerates a summary on the server (bypassing its cache) and stores the result. */
export function useRegenerateSummary(patientId: string, model?: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.getSummary(patientId, model, true),
    onSuccess: (summary) => {
      qc.setQueryData(queryKeys.summary(patientId, model), summary);
    },
  });
}

export function useCreatePatient() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: PatientFormPayload) => api.createPatient(payload),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['patients'] });
    },
  });
}

export function useUpdatePatient(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: PatientFormPayload) => api.updatePatient(id, payload),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['patients'] });
    },
  });
}

export function useDeletePatient() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deletePatient(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['patients'] });
    },
  });
}

export function useAddNote(patientId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: NoteCreatePayload) => api.addNote(patientId, payload),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.notes(patientId) });
      // Prefix match: refresh the summary for every model, not just the default one.
      void qc.invalidateQueries({ queryKey: queryKeys.summaryAll(patientId) });
      void qc.invalidateQueries({ queryKey: queryKeys.detail(patientId) });
      void qc.invalidateQueries({ queryKey: queryKeys.stats });
      // The note can change this patient's last visit, which the roster shows and sorts by.
      void qc.invalidateQueries({ queryKey: ['patients', 'list'] });
    },
  });
}

export function useDeleteNote(patientId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (noteId: string) => api.deleteNote(patientId, noteId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.notes(patientId) });
      // Prefix match: refresh the summary for every model, not just the default one.
      void qc.invalidateQueries({ queryKey: queryKeys.summaryAll(patientId) });
      void qc.invalidateQueries({ queryKey: queryKeys.detail(patientId) });
      void qc.invalidateQueries({ queryKey: queryKeys.stats });
      // The note can change this patient's last visit, which the roster shows and sorts by.
      void qc.invalidateQueries({ queryKey: ['patients', 'list'] });
    },
  });
}

export function useAssistNote(patientId: string) {
  return useMutation({
    mutationFn: ({ rawNote, category }: { rawNote: string; category: NoteCategory }) =>
      api.assistNote(patientId, rawNote, category),
  });
}

export function useAgentTasks(patientId?: string) {
  return useQuery({
    queryKey: queryKeys.agentTasks(patientId),
    queryFn: () => api.listAgentTasks(patientId ? { patient_id: patientId } : undefined),
    refetchInterval: (query) => {
      const tasks = query.state.data;
      if (tasks?.some((t) => t.status === 'queued' || t.status === 'processing')) {
        return 1500;
      }
      return 10_000;
    },
  });
}

export function useEnqueueAgentTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: AgentTaskCreatePayload) => api.enqueueAgentTask(payload),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['agents'] });
      void qc.invalidateQueries({ queryKey: queryKeys.telemetry });
    },
  });
}

export function useApproveAgentTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      taskId,
      codes,
    }: {
      taskId: string;
      codes?: { icd10_codes?: string[]; cpt_codes?: string[] };
    }) => api.approveAgentTask(taskId, codes),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['agents'] });
      void qc.invalidateQueries({ queryKey: queryKeys.telemetry });
    },
  });
}

export function useSystemTelemetry() {
  return useQuery({
    queryKey: queryKeys.telemetry,
    queryFn: () => api.getSystemTelemetry(),
    refetchInterval: 5_000,
  });
}

export function useEvalScorecard() {
  return useQuery({
    queryKey: ['system', 'evals'] as const,
    queryFn: () => api.getEvalScorecard(),
    staleTime: 60_000,
  });
}

export function useLlmModels() {
  return useQuery({
    queryKey: ['llm', 'models'] as const,
    queryFn: () => api.listLlmModels(),
    staleTime: 60_000,
  });
}

export function useCompareModels() {
  return useMutation({
    mutationFn: (payload: Parameters<typeof api.compareLlmModels>[0]) =>
      api.compareLlmModels(payload),
  });
}
