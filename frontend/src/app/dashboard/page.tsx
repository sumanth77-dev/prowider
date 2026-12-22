'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertCircle,
  BellOff,
  CheckCircle2,
  Clock,
  RefreshCw,
  Search,
  Users,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { AuthGuard } from '@/components/AuthGuard';
import { StatusBadge } from '@/components/StatusBadge';
import { ProviderCard } from '@/features/dashboard/ProviderCard';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import {
  fetchDashboardSummary,
  fetchFailedNotifications,
  fetchPendingLeads,
  fetchProviders,
  fetchServices,
  retryNotification,
  retryPendingLead,
} from '@/services/api';
import { AuthUser } from '@/types/api';
import { formatDateTime, formatPendingReason } from '@/lib/utils';

function DashboardContent({ user }: { user: AuthUser }) {
  const queryClient = useQueryClient();
  const [providerSearch, setProviderSearch] = useState('');
  const [customerSearch, setCustomerSearch] = useState('');
  const [serviceFilter, setServiceFilter] = useState('');
  const [actionMessage, setActionMessage] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);

  const debouncedProviderSearch = useDebouncedValue(providerSearch, 300);
  const debouncedCustomerSearch = useDebouncedValue(customerSearch, 300);

  const { data: services } = useQuery({
    queryKey: ['services'],
    queryFn: fetchServices,
    staleTime: 5 * 60_000,
  });

  const summaryQuery = useQuery({
    queryKey: ['dashboard', 'summary'],
    queryFn: ({ signal }) => fetchDashboardSummary(signal),
    refetchInterval: 4000,
    refetchIntervalInBackground: false,
  });

  const providersQuery = useQuery({
    queryKey: ['dashboard', 'providers', debouncedProviderSearch, serviceFilter],
    queryFn: ({ signal }) =>
      fetchProviders(
        {
          search: debouncedProviderSearch,
          serviceId: serviceFilter,
        },
        signal
      ),
    refetchInterval: 4000,
    refetchIntervalInBackground: false,
  });

  const pendingQuery = useQuery({
    queryKey: ['dashboard', 'pending-leads'],
    queryFn: ({ signal }) => fetchPendingLeads({ page: 1, limit: 10 }, signal),
    refetchInterval: 4000,
    refetchIntervalInBackground: false,
  });

  const failedNotifQuery = useQuery({
    queryKey: ['dashboard', 'failed-notifications'],
    queryFn: ({ signal }) => fetchFailedNotifications({ page: 1, limit: 10 }, signal),
    refetchInterval: 5000,
    refetchIntervalInBackground: false,
  });

  const retryLeadMutation = useMutation({
    mutationFn: retryPendingLead,
    onSuccess: (res) => {
      setActionMessage({ tone: 'success', text: res.message });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['provider-leads'] });
    },
    onError: (err) => {
      setActionMessage({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Failed to retry lead allocation',
      });
    },
  });

  const retryNotificationMutation = useMutation({
    mutationFn: (id: string) => retryNotification(id, true),
    onSuccess: (res) => {
      setActionMessage({ tone: 'success', text: res.message });
      queryClient.invalidateQueries({ queryKey: ['dashboard', 'failed-notifications'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard', 'summary'] });
    },
    onError: (err) => {
      setActionMessage({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Failed to retry notification',
      });
    },
  });

  const summary = summaryQuery.data;

  return (
    <AppShell user={user}>
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Provider Dashboard
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Live overview of all providers, quotas, Round Robin rotation, and assigned
              leads. Auto-refreshes every 4 seconds while active.
            </p>
          </div>
          <div className="inline-flex items-center gap-2 self-start rounded-full border border-teal-200 bg-teal-50 px-3 py-1 text-xs font-medium text-teal-800">
            <span className="h-2 w-2 rounded-full bg-teal-600 animate-pulse" />
            Live Sync Active
          </div>
        </div>

        {actionMessage && (
          <div
            role="status"
            className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${
              actionMessage.tone === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-red-200 bg-red-50 text-red-900'
            }`}
          >
            <span>{actionMessage.text}</span>
            <button
              type="button"
              onClick={() => setActionMessage(null)}
              className="text-xs font-semibold underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* KPI summary cards */}
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              Total Enquiries
              <Activity className="h-4 w-4 text-blue-800" aria-hidden="true" />
            </div>
            <div className="mt-2 text-2xl font-bold text-slate-900">
              {summaryQuery.isLoading ? '—' : summary?.totalEnquiries ?? 0}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              Allocated Leads
              <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            </div>
            <div className="mt-2 text-2xl font-bold text-emerald-700">
              {summaryQuery.isLoading ? '—' : summary?.totalAllocated ?? 0}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              Pending Leads
              <Clock className="h-4 w-4 text-amber-600" aria-hidden="true" />
            </div>
            <div className="mt-2 text-2xl font-bold text-amber-700">
              {summaryQuery.isLoading ? '—' : summary?.totalPending ?? 0}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              Active Providers
              <Users className="h-4 w-4 text-teal-700" aria-hidden="true" />
            </div>
            <div className="mt-2 text-2xl font-bold text-slate-900">
              {summaryQuery.isLoading ? '—' : summary?.activeProviders ?? 0}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs col-span-2 lg:col-span-1">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              Failed Notifications
              <BellOff className="h-4 w-4 text-red-600" aria-hidden="true" />
            </div>
            <div className="mt-2 text-2xl font-bold text-red-700">
              {summaryQuery.isLoading ? '—' : summary?.failedNotifications ?? 0}
            </div>
          </div>
        </div>

        {/* Persisted Round Robin State */}
        {summary?.rotationStates && summary.rotationStates.length > 0 && (
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-3">
              Persisted Round Robin Rotation Cursors (MongoDB)
            </h2>
            <div className="grid gap-3 sm:grid-cols-3">
              {summary.rotationStates.map((st) => (
                <div
                  key={st.serviceId}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="text-sm font-semibold text-slate-900">
                      {st.serviceName}
                    </div>
                    <div className="text-xs text-slate-500">
                      Last:{' '}
                      {st.lastAssignedProviderCodes.length > 0
                        ? st.lastAssignedProviderCodes.join(', ')
                        : 'None yet'}
                    </div>
                  </div>
                  <StatusBadge label={`Cursor: ${st.rotationCursor}`} tone="blue" />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Filters */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs grid gap-3 sm:grid-cols-3">
          <div>
            <label
              htmlFor="providerSearch"
              className="block text-xs font-medium text-slate-600 mb-1"
            >
              Search Providers
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="providerSearch"
                type="text"
                value={providerSearch}
                onChange={(e) => setProviderSearch(e.target.value)}
                placeholder="e.g. Provider 1 or P3"
                className="block w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-800/20"
              />
            </div>
          </div>
          <div>
            <label
              htmlFor="customerSearch"
              className="block text-xs font-medium text-slate-600 mb-1"
            >
              Search Customer Leads
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="customerSearch"
                type="text"
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
                placeholder="Name, mobile, city, ref ID…"
                className="block w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-800/20"
              />
            </div>
          </div>
          <div>
            <label
              htmlFor="serviceFilter"
              className="block text-xs font-medium text-slate-600 mb-1"
            >
              Filter by Service
            </label>
            <select
              id="serviceFilter"
              value={serviceFilter}
              onChange={(e) => setServiceFilter(e.target.value)}
              className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-800/20"
            >
              <option value="">All Services</option>
              {services?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Pending Lead Allocations */}
        {pendingQuery.data && pendingQuery.data.items.length > 0 && (
          <section className="rounded-xl border border-amber-200 bg-amber-50/50 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-amber-950 flex items-center gap-2">
                <Clock className="h-4 w-4 text-amber-700" aria-hidden="true" />
                Pending Lead Allocations ({pendingQuery.data.pagination.total})
              </h2>
            </div>
            <div className="space-y-2">
              {pendingQuery.data.items.map((lead) => (
                <div
                  key={lead.id}
                  className="flex flex-col gap-2 rounded-lg border border-amber-200 bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-slate-900 text-sm">
                        {lead.customerName}
                      </span>
                      <span className="font-mono text-xs text-slate-500">
                        {lead.referenceId}
                      </span>
                      <StatusBadge label={lead.serviceName} tone="blue" />
                      <StatusBadge
                        label={formatPendingReason(lead.pendingReason)}
                        tone="amber"
                      />
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {lead.mobileNumber} &middot; {lead.city} &middot;{' '}
                      {formatDateTime(lead.createdAt)}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={retryLeadMutation.isPending}
                    onClick={() => retryLeadMutation.mutate(lead.id)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-700 disabled:opacity-60 self-start sm:self-center"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    Retry Allocation
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Failed Notifications Recovery */}
        {failedNotifQuery.data && failedNotifQuery.data.items.length > 0 && (
          <section className="rounded-xl border border-red-200 bg-red-50/40 p-5 space-y-3">
            <h2 className="text-base font-semibold text-red-950 flex items-center gap-2">
              <BellOff className="h-4 w-4 text-red-700" aria-hidden="true" />
              Failed Outbox Notifications ({failedNotifQuery.data.pagination.total})
            </h2>
            <div className="space-y-2">
              {failedNotifQuery.data.items.map((notif) => (
                <div
                  key={notif.id}
                  className="flex flex-col gap-2 rounded-lg border border-red-200 bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-sm text-slate-900">
                        {notif.providerName}
                      </span>
                      <span className="font-mono text-xs text-slate-500">
                        {notif.leadReferenceId}
                      </span>
                      <StatusBadge
                        label={`Attempts: ${notif.attemptCount}/${notif.maxAttempts}`}
                        tone="red"
                      />
                    </div>
                    <p className="mt-1 text-xs text-red-700">
                      {notif.lastError || 'Delivery failed'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={retryNotificationMutation.isPending}
                    onClick={() => retryNotificationMutation.mutate(notif.id)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-red-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-800 disabled:opacity-60 self-start sm:self-center"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    Retry Delivery
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Providers List */}
        {providersQuery.isLoading ? (
          <div className="space-y-4">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-52 animate-pulse rounded-xl border border-slate-200 bg-white"
              />
            ))}
          </div>
        ) : providersQuery.isError ? (
          <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <span>
              {providersQuery.error instanceof Error
                ? providersQuery.error.message
                : 'Failed to load providers.'}
            </span>
          </div>
        ) : !providersQuery.data || providersQuery.data.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
            No providers match the current search or service filter.
          </div>
        ) : (
          <div className="space-y-5">
            {providersQuery.data.map((provider, idx) => (
              <ProviderCard
                key={provider.id}
                provider={provider}
                customerSearch={debouncedCustomerSearch}
                serviceFilter={serviceFilter}
                defaultExpanded={idx < 2}
              />
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}

export default function DashboardPage() {
  return (
    <AuthGuard>{(user) => <DashboardContent user={user} />}</AuthGuard>
  );
}
