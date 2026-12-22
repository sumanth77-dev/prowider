import { apiFetch, setCsrfToken } from '@/lib/apiClient';
import {
  AuthUser,
  CreateLeadResponse,
  DashboardSummary,
  FailedNotificationItem,
  PaginatedResponse,
  PendingLeadItem,
  ProviderLeadItem,
  ProviderOverview,
  ServiceItem,
  TestGenerateLeadsResult,
} from '@/types/api';

export async function fetchServices(): Promise<ServiceItem[]> {
  const res = await apiFetch<ServiceItem[]>('/api/services');
  return res.data;
}

export async function submitLead(input: {
  customerName: string;
  mobileNumber: string;
  city: string;
  serviceId: string;
  description: string;
}) {
  return apiFetch<CreateLeadResponse>('/api/leads', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function loginRequest(email: string, password: string) {
  const res = await apiFetch<{ user: AuthUser; csrfToken: string }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  setCsrfToken(res.data.csrfToken);
  return res.data;
}

export async function exchangeEvaluatorToken(token: string) {
  const res = await apiFetch<{ user: AuthUser; csrfToken: string }>(
    '/api/auth/evaluator-session',
    {
      method: 'POST',
      body: JSON.stringify({ token }),
    }
  );
  setCsrfToken(res.data.csrfToken);
  return res.data;
}

export async function logoutRequest() {
  const res = await apiFetch<null>('/api/auth/logout', { method: 'POST' });
  setCsrfToken(null);
  return res;
}

export async function fetchCurrentUser() {
  const res = await apiFetch<{ user: AuthUser; csrfToken: string | null }>('/api/auth/me');
  if (res.data.csrfToken) {
    setCsrfToken(res.data.csrfToken);
  }
  return res.data.user;
}

export async function fetchDashboardSummary(signal?: AbortSignal): Promise<DashboardSummary> {
  const res = await apiFetch<DashboardSummary>('/api/dashboard/summary', { signal });
  return res.data;
}

export async function fetchProviders(
  params: { search?: string; serviceId?: string },
  signal?: AbortSignal
): Promise<ProviderOverview[]> {
  const qs = new URLSearchParams();
  if (params.search?.trim()) qs.set('search', params.search.trim());
  if (params.serviceId?.trim()) qs.set('serviceId', params.serviceId.trim());
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await apiFetch<ProviderOverview[]>(`/api/providers${suffix}`, { signal });
  return res.data;
}

export async function fetchProviderLeads(
  providerId: string,
  params: { page: number; limit: number; search?: string; serviceId?: string },
  signal?: AbortSignal
): Promise<PaginatedResponse<ProviderLeadItem>> {
  const qs = new URLSearchParams({
    page: String(params.page),
    limit: String(params.limit),
  });
  if (params.search?.trim()) qs.set('search', params.search.trim());
  if (params.serviceId?.trim()) qs.set('serviceId', params.serviceId.trim());
  const res = await apiFetch<PaginatedResponse<ProviderLeadItem>>(
    `/api/providers/${providerId}/leads?${qs.toString()}`,
    { signal }
  );
  return res.data;
}

export async function fetchPendingLeads(
  params: { page: number; limit: number },
  signal?: AbortSignal
): Promise<PaginatedResponse<PendingLeadItem>> {
  const qs = new URLSearchParams({
    page: String(params.page),
    limit: String(params.limit),
  });
  const res = await apiFetch<PaginatedResponse<PendingLeadItem>>(
    `/api/leads/pending?${qs.toString()}`,
    { signal }
  );
  return res.data;
}

export async function retryPendingLead(leadId: string) {
  return apiFetch<{
    leadId: string;
    referenceId: string;
    allocationStatus: string;
    pendingReason: string | null;
    assignedProviders: Array<{ code: string; name: string }>;
  }>(`/api/leads/${leadId}/retry`, { method: 'POST' });
}

export async function fetchFailedNotifications(
  params: { page: number; limit: number },
  signal?: AbortSignal
): Promise<PaginatedResponse<FailedNotificationItem>> {
  const qs = new URLSearchParams({
    page: String(params.page),
    limit: String(params.limit),
  });
  const res = await apiFetch<PaginatedResponse<FailedNotificationItem>>(
    `/api/notifications/failed?${qs.toString()}`,
    { signal }
  );
  return res.data;
}

export async function retryNotification(
  notificationId: string,
  clearFailureSimulation = true
) {
  return apiFetch<{
    id: string;
    status: string;
    attemptCount: number;
    lastError: string | null;
  }>(`/api/notifications/${notificationId}/retry`, {
    method: 'POST',
    body: JSON.stringify({ clearFailureSimulation }),
  });
}

// Testing Panel APIs
export async function testGenerateLeads(input: {
  count: number;
  serviceCode: 'SERVICE_1' | 'SERVICE_2' | 'SERVICE_3';
  mobileOverride?: string;
}) {
  return apiFetch<TestGenerateLeadsResult>('/api/test/generate-leads', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function testPaymentAction(
  endpoint: 'success' | 'failure' | 'duplicate' | 'invalid-signature',
  providerId: string
) {
  return apiFetch<Record<string, unknown>>(`/api/test/payment/${endpoint}`, {
    method: 'POST',
    body: JSON.stringify({ providerId }),
  });
}

export async function testSimulateNotificationFailure(
  serviceCode: 'SERVICE_1' | 'SERVICE_2' | 'SERVICE_3'
) {
  return apiFetch<Record<string, unknown>>('/api/test/notifications/failure', {
    method: 'POST',
    body: JSON.stringify({ serviceCode, processImmediately: true }),
  });
}
