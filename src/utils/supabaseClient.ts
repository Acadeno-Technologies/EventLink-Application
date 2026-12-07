import { Course, Event, LeadStatus, Registration, SpinCampaignConfig, SpinDiscountOption, SpinResult } from '../types';

const API_BASE = import.meta.env.VITE_API_URL || '';

export const DEFAULT_ORG_ID = 'f56b03a9-9097-4638-8c4a-6f68227b2789';
export const DEFAULT_USER_ID = 'd79ebd86-73b7-4f55-9108-cdda19919cf0';
export const SUPABASE_PROJECT_REF = 'ep-spring-mouse-biv6fnnb';
export const NEON_LABEL = 'Neon Postgres';

async function apiRequest<T>(path: string, options?: RequestInit): Promise<{ data: T | null; error: Error | null }> {
  try {
    const response = await fetch(`${API_BASE}${path}`, {
      headers: {
        'Content-Type': 'application/json',
        ...(options?.headers || {}),
      },
      ...options,
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err: any = new Error(payload.message || payload.error || `Neon API ${response.status}`);
      err.code = payload.error || response.status;
      err.existingRegistration = payload.existingRegistration;
      return { data: null, error: err };
    }

    return { data: payload as T, error: null };
  } catch (err: any) {
    return {
      data: null,
      error: new Error(err?.message || 'Cannot reach Neon API. Start it with npm run dev (API on port 3001).'),
    };
  }
}

if (import.meta.env.DEV) {
  apiRequest<{ ok: boolean; database?: string }>('/api/health').then(({ data, error }) => {
    if (error || !data?.ok) {
      console.warn('[Neon] API health check failed:', error?.message || data);
    } else {
      console.log('[Neon] Connected — events will be stored in Neon Postgres.');
    }
  });
}

export function generateUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function isValidUUID(str: string | undefined | null): boolean {
  if (!str) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);
}

export function ensureValidUUID(id: string | undefined | null, fallbackSeed?: string): string {
  if (id && isValidUUID(id)) return id;
  if (id) {
    let hash = 0;
    const str = id + (fallbackSeed || '');
    for (let i = 0; i < str.length; i++) {
      hash = ((hash << 5) - hash) + str.charCodeAt(i);
      hash |= 0;
    }
    const hex = Math.abs(hash).toString(16).padStart(8, '0');
    return `${hex.slice(0, 8)}-4000-8000-0000-${hex.padEnd(12, '0').slice(0, 12)}`;
  }
  return generateUUID();
}

export async function fetchRemoteEvents(): Promise<{ data: Event[] | null; error: any }> {
  return apiRequest<Event[]>('/api/events');
}

export async function fetchRemoteEventBySlug(slug: string): Promise<{ data: Event | null; error: any }> {
  return apiRequest<Event>(`/api/events/by-slug/${encodeURIComponent(slug)}`);
}

export async function syncEventToCloud(event: Event): Promise<{ data: Event | null; error: any }> {
  return apiRequest<Event>('/api/events', {
    method: 'PUT',
    body: JSON.stringify(event),
  });
}

export async function fetchRemoteRegistrations(): Promise<{ data: Registration[] | null; error: any }> {
  return apiRequest<Registration[]>('/api/registrations');
}

export async function fetchRemoteRegistrationByCode(code: string): Promise<{ data: Registration | null; error: any }> {
  return apiRequest<Registration>(`/api/registrations/by-code/${encodeURIComponent(code)}`);
}

export async function syncRegistrationToCloud(
  reg: Registration,
  fallbackEvent?: Event
): Promise<{ data: Registration | null; error: any }> {
  return apiRequest<Registration>('/api/registrations', {
    method: 'PUT',
    body: JSON.stringify({ ...reg, event: fallbackEvent }),
  });
}

export async function deleteEventFromCloud(eventId: string): Promise<{ success: boolean; error: any }> {
  const result = await apiRequest<{ success: boolean }>(`/api/events/${eventId}`, { method: 'DELETE' });
  return { success: !result.error, error: result.error };
}

export async function deleteRegistrationFromCloud(regId: string): Promise<{ success: boolean; error: any }> {
  const result = await apiRequest<{ success: boolean }>(`/api/registrations/${regId}`, { method: 'DELETE' });
  return { success: !result.error, error: result.error };
}

export async function fetchRemoteUsers(): Promise<{ data: any[] | null; error: any }> {
  return apiRequest<any[]>('/api/users');
}

export async function syncUserToCloud(user: any): Promise<{ data: any | null; error: any }> {
  return apiRequest<any>('/api/users', {
    method: 'PUT',
    body: JSON.stringify(user),
  });
}

export async function deleteUserFromCloud(userId: string): Promise<{ success: boolean; error: any }> {
  const result = await apiRequest<{ success: boolean }>(`/api/users/${userId}`, { method: 'DELETE' });
  return { success: !result.error, error: result.error };
}

export async function loginRemote(email: string, password: string): Promise<{ data: { ok: boolean; user: any } | null; error: any }> {
  return apiRequest<{ ok: boolean; user: any }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

export async function retryEventSheetRemote(
  eventId: string
): Promise<{ data: { ok: boolean; error: string | null; event: Event; syncSummary?: any } | null; error: any }> {
  return apiRequest(`/api/events/${encodeURIComponent(eventId)}/retry-sheet`, {
    method: 'POST',
  });
}

export async function retryRegistrationSyncRemote(
  eventId?: string
): Promise<{ data: { ok: boolean; summary: any } | null; error: any }> {
  return apiRequest('/api/registrations/retry-sync', {
    method: 'POST',
    body: JSON.stringify(eventId ? { event_id: eventId } : {}),
  });
}

// Spin & Win, Course Catalog & Marketing Leads API Helpers
export async function fetchCoursesRemote(includeAll = false): Promise<{ data: Course[] | null; error: any }> {
  return apiRequest<Course[]>(`/api/courses${includeAll ? '?all=true' : ''}`);
}

export async function fetchPublicSpinConfigRemote(
  eventId?: string,
  courseId?: string
): Promise<{ data: { isEnabled: boolean; courses: Course[]; options: SpinDiscountOption[] } | null; error: any }> {
  const params = new URLSearchParams();
  if (eventId) params.set('event_id', eventId);
  if (courseId) params.set('course_id', courseId);
  const qs = params.toString();
  return apiRequest(`/api/spin/config/public${qs ? `?${qs}` : ''}`);
}

export async function fetchSpinSessionRemote(key: string): Promise<{
  data: {
    isEnabled: boolean;
    alreadySpun: boolean;
    registration: any;
    course: Course | null;
    courses: Course[];
    spinResult: SpinResult | null;
    wheelOptions: SpinDiscountOption[];
  } | null;
  error: any;
}> {
  return apiRequest(`/api/spin/session/${encodeURIComponent(key)}`);
}

export async function executeSpinRemote(payload: {
  registration_id?: string;
  registration_code?: string;
  course_id?: string;
}): Promise<{
  data: {
    ok: boolean;
    spinResult: SpinResult;
    wheelOptions: SpinDiscountOption[];
    selectedOptionIndex: number;
  } | null;
  error: any;
}> {
  return apiRequest('/api/spin/execute', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function selectSpinCourseRemote(payload: {
  registration_id?: string;
  registration_code?: string;
  course_id: string;
}): Promise<{ data: { ok: boolean; spinResult: SpinResult } | null; error: any }> {
  return apiRequest('/api/spin/course', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchSpinAdminOverviewRemote(): Promise<{
  data: {
    config: SpinCampaignConfig;
    courses: Course[];
    options: SpinDiscountOption[];
    results: SpinResult[];
    stats: {
      totalSpins: number;
      totalOriginalValue: number;
      totalDiscountGiven: number;
      totalFinalValue: number;
      syncedCount: number;
      pendingCount: number;
      failedCount: number;
      convertedCount: number;
    };
  } | null;
  error: any;
}> {
  return apiRequest('/api/spin/admin/overview');
}

export async function updateSpinGlobalConfigRemote(is_enabled: boolean): Promise<{ data: SpinCampaignConfig | null; error: any }> {
  return apiRequest('/api/spin/admin/config', {
    method: 'PUT',
    body: JSON.stringify({ is_enabled }),
  });
}

export async function createCourseRemote(payload: Partial<Course>): Promise<{ data: Course | null; error: any }> {
  return apiRequest('/api/spin/admin/courses', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateCourseRemote(id: string, payload: Partial<Course>): Promise<{ data: Course | null; error: any }> {
  return apiRequest(`/api/spin/admin/courses/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function deleteCourseRemote(id: string): Promise<{ data: { success: boolean } | null; error: any }> {
  return apiRequest(`/api/spin/admin/courses/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function createSpinOptionRemote(payload: Partial<SpinDiscountOption>): Promise<{ data: SpinDiscountOption | null; error: any }> {
  return apiRequest('/api/spin/admin/options', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateSpinOptionRemote(id: string, payload: Partial<SpinDiscountOption>): Promise<{ data: SpinDiscountOption | null; error: any }> {
  return apiRequest(`/api/spin/admin/options/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function deleteSpinOptionRemote(id: string): Promise<{ data: { success: boolean } | null; error: any }> {
  return apiRequest(`/api/spin/admin/options/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function retrySpinSheetSyncRemote(): Promise<{
  data: { ok: boolean; skipped?: boolean; reason?: string; error?: string; synced?: number; failed?: number; spreadsheetUrl?: string | null } | null;
  error: any;
}> {
  return apiRequest('/api/spin/retry-sync', { method: 'POST' });
}

export async function fetchMarketingLeadsRemote(filters?: {
  course_id?: string;
  discount?: string;
  lead_status?: string;
  from?: string;
  to?: string;
  q?: string;
}): Promise<{
  data: {
    leads: SpinResult[];
    courses: Course[];
    sheetUrl: string | null;
    leadStatuses: LeadStatus[];
  } | null;
  error: any;
}> {
  const params = new URLSearchParams();
  if (filters?.course_id) params.set('course_id', filters.course_id);
  if (filters?.discount) params.set('discount', filters.discount);
  if (filters?.lead_status) params.set('lead_status', filters.lead_status);
  if (filters?.from) params.set('from', filters.from);
  if (filters?.to) params.set('to', filters.to);
  if (filters?.q) params.set('q', filters.q);
  const qs = params.toString();
  return apiRequest(`/api/marketing/leads${qs ? `?${qs}` : ''}`);
}

export async function updateMarketingLeadRemote(
  id: string,
  payload: {
    lead_status?: LeadStatus;
    assigned_executive?: string;
    last_contacted_date?: string;
    next_followup_date?: string;
    marketing_remarks?: string;
    offer_status?: string;
  }
): Promise<{ data: SpinResult | null; error: any }> {
  return apiRequest(`/api/marketing/leads/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}
