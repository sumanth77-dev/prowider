'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BellOff,
  CreditCard,
  FlaskConical,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Zap,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { AuthGuard } from '@/components/AuthGuard';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { StatusBadge } from '@/components/StatusBadge';
import {
  fetchFailedNotifications,
  fetchPendingLeads,
  fetchProviders,
  retryNotification,
  retryPendingLead,
  testGenerateLeads,
  testPaymentAction,
  testSimulateNotificationFailure,
} from '@/services/api';
import { AuthUser } from '@/types/api';
import { formatPendingReason } from '@/lib/utils';

type ServiceCode = 'SERVICE_1' | 'SERVICE_2' | 'SERVICE_3';

interface OperationMetrics {
  label: string;
  totalOperations: number;
  successful: number;
  pending: number;
  duplicates: number;
  failed: number;
  executionTimeMs: number;
  timestamp: string;
  summary: string;
  raw?: unknown;
}

function TestToolsContent({ user }: { user: AuthUser }) {
  const queryClient = useQueryClient();
  const [selectedService, setSelectedService] = useState<ServiceCode>('SERVICE_1');
  const [selectedProviderId, setSelectedProviderId] = useState<string>('');
  const [duplicateMobile, setDuplicateMobile] = useState<string>('9876543210');
  const [runningAction, setRunningAction] = useState<string | null>(null);
  const [history, setHistory] = useState<OperationMetrics[]>([]);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    action: () => Promise<void>;
  } | null>(null);

  const providersQuery = useQuery({
    queryKey: ['dashboard', 'providers', '', ''],
    queryFn: ({ signal }) => fetchProviders({}, signal),
    refetchInterval: 4000,
    refetchIntervalInBackground: false,
  });

  const pendingQuery = useQuery({
    queryKey: ['dashboard', 'pending-leads'],
    queryFn: ({ signal }) => fetchPendingLeads({ page: 1, limit: 15 }, signal),
    refetchInterval: 4000,
    refetchIntervalInBackground: false,
  });

  const failedNotifQuery = useQuery({
    queryKey: ['dashboard', 'failed-notifications'],
    queryFn: ({ signal }) => fetchFailedNotifications({ page: 1, limit: 15 }, signal),
    refetchInterval: 4000,
    refetchIntervalInBackground: false,
  });

  const providers = providersQuery.data ?? [];
  const activeProviderId = selectedProviderId || providers[0]?.id || '';

  function invalidateAll() {
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    queryClient.invalidateQueries({ queryKey: ['provider-leads'] });
  }

  function pushMetric(metric: OperationMetrics) {
    setHistory((prev) => [metric, ...prev].slice(0, 20));
  }

  async function runGenerateLeads(count: number, mobileOverride?: string) {
    const label = mobileOverride
      ? `Duplicate Enquiry Test (${selectedService})`
      : `Generate ${count} Concurrent Lead(s) — ${selectedService}`;
    setRunningAction(label);
    try {
      const res = await testGenerateLeads({
        count,
        serviceCode: selectedService,
        ...(mobileOverride ? { mobileOverride } : {}),
      });
      const d = res.data;
      pushMetric({
        label,
        totalOperations: d.totalOperations,
        successful: d.successful,
        pending: d.pending,
        duplicates: d.duplicates,
        failed: d.failed,
        executionTimeMs: d.executionTimeMs,
        timestamp: new Date().toLocaleTimeString(),
        summary: `Allocated: ${d.successful}, Pending: ${d.pending}, Duplicates rejected (409): ${d.duplicates}, Failed: ${d.failed}.`,
        raw: d.results,
      });
      invalidateAll();
    } catch (err) {
      pushMetric({
        label,
        totalOperations: count,
        successful: 0,
        pending: 0,
        duplicates: 0,
        failed: count,
        executionTimeMs: 0,
        timestamp: new Date().toLocaleTimeString(),
        summary: err instanceof Error ? err.message : 'Request failed',
      });
    } finally {
      setRunningAction(null);
    }
  }

  async function runPaymentTest(
    endpoint: 'success' | 'failure' | 'duplicate' | 'invalid-signature',
    label: string
  ) {
    if (!activeProviderId) return;
    setRunningAction(label);
    try {
      const res = await testPaymentAction(endpoint, activeProviderId);
      const data = res.data as Record<string, unknown>;
      const execMs = Number(data.executionTimeMs ?? 0);
      const rejected = Boolean(data.rejected);
      const idempotent = Boolean(data.idempotent);
      pushMetric({
        label,
        totalOperations: 1,
        successful: rejected || idempotent ? 0 : 1,
        pending: 0,
        duplicates: idempotent ? 1 : 0,
        failed: rejected ? 1 : 0,
        executionTimeMs: execMs,
        timestamp: new Date().toLocaleTimeString(),
        summary: res.message,
        raw: data,
      });
      invalidateAll();
    } catch (err) {
      pushMetric({
        label,
        totalOperations: 1,
        successful: 0,
        pending: 0,
        duplicates: 0,
        failed: 1,
        executionTimeMs: 0,
        timestamp: new Date().toLocaleTimeString(),
        summary: err instanceof Error ? err.message : 'Payment test failed',
      });
    } finally {
      setRunningAction(null);
    }
  }

  async function runNotificationFailure() {
    const label = `Simulate Notification Failure (${selectedService})`;
    setRunningAction(label);
    try {
      const res = await testSimulateNotificationFailure(selectedService);
      const data = res.data as Record<string, unknown>;
      pushMetric({
        label,
        totalOperations: 1,
        successful: 1,
        pending: 0,
        duplicates: 0,
        failed: 0,
        executionTimeMs: Number(data.executionTimeMs ?? 0),
        timestamp: new Date().toLocaleTimeString(),
        summary: `Lead ${String(data.leadReferenceId)} stayed ALLOCATED while notification delivery failed and queued for retry.`,
        raw: data,
      });
      invalidateAll();
    } catch (err) {
      pushMetric({
        label,
        totalOperations: 1,
        successful: 0,
        pending: 0,
        duplicates: 0,
        failed: 1,
        executionTimeMs: 0,
        timestamp: new Date().toLocaleTimeString(),
        summary: err instanceof Error ? err.message : 'Notification simulation failed',
      });
    } finally {
      setRunningAction(null);
    }
  }

  async function handleRetryPendingLead(leadId: string, refId: string) {
    const label = `Retry Pending Lead (${refId})`;
    setRunningAction(label);
    const start = Date.now();
    try {
      const res = await retryPendingLead(leadId);
      const allocated = res.data.allocationStatus === 'ALLOCATED';
      pushMetric({
        label,
        totalOperations: 1,
        successful: allocated ? 1 : 0,
        pending: allocated ? 0 : 1,
        duplicates: 0,
        failed: 0,
        executionTimeMs: Date.now() - start,
        timestamp: new Date().toLocaleTimeString(),
        summary: res.message,
        raw: res.data,
      });
      invalidateAll();
    } finally {
      setRunningAction(null);
    }
  }

  async function handleRetryNotification(notifId: string) {
    const label = 'Retry Failed Notification';
    setRunningAction(label);
    const start = Date.now();
    try {
      const res = await retryNotification(notifId, true);
      const sent = res.data.status === 'SENT';
      pushMetric({
        label,
        totalOperations: 1,
        successful: sent ? 1 : 0,
        pending: 0,
        duplicates: 0,
        failed: sent ? 0 : 1,
        executionTimeMs: Date.now() - start,
        timestamp: new Date().toLocaleTimeString(),
        summary: res.message,
        raw: res.data,
      });
      invalidateAll();
    } finally {
      setRunningAction(null);
    }
  }

  const latest = history[0];

  return (
    <AppShell user={user}>
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2.5">
              <FlaskConical className="h-6 w-6 text-teal-700" aria-hidden="true" />
              Evaluator Test Tools
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Every action calls real backend APIs and MongoDB transactions. Bulk tests
              execute concurrently via <code className="text-xs">Promise.allSettled</code>.
            </p>
          </div>
          {runningAction && (
            <div className="inline-flex items-center gap-2 rounded-full bg-blue-50 border border-blue-200 px-3 py-1 text-xs font-medium text-blue-900">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Running: {runningAction}
            </div>
          )}
        </div>

        {/* Execution Metrics Banner */}
        {latest && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h2 className="text-sm font-semibold text-slate-900">
                Latest Execution: {latest.label}
              </h2>
              <span className="text-xs text-slate-500">
                {latest.timestamp} &middot; {latest.executionTimeMs} ms
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
              <div className="rounded-lg bg-slate-50 p-2.5 border border-slate-100">
                <div className="text-[11px] text-slate-500">Total Ops</div>
                <div className="text-lg font-bold text-slate-900">
                  {latest.totalOperations}
                </div>
              </div>
              <div className="rounded-lg bg-emerald-50 p-2.5 border border-emerald-100">
                <div className="text-[11px] text-emerald-700">Successful</div>
                <div className="text-lg font-bold text-emerald-800">
                  {latest.successful}
                </div>
              </div>
              <div className="rounded-lg bg-amber-50 p-2.5 border border-amber-100">
                <div className="text-[11px] text-amber-700">Pending</div>
                <div className="text-lg font-bold text-amber-800">{latest.pending}</div>
              </div>
              <div className="rounded-lg bg-blue-50 p-2.5 border border-blue-100">
                <div className="text-[11px] text-blue-700">Duplicates</div>
                <div className="text-lg font-bold text-blue-800">{latest.duplicates}</div>
              </div>
              <div className="rounded-lg bg-red-50 p-2.5 border border-red-100">
                <div className="text-[11px] text-red-700">Failed / Rejected</div>
                <div className="text-lg font-bold text-red-800">{latest.failed}</div>
              </div>
              <div className="rounded-lg bg-slate-50 p-2.5 border border-slate-100">
                <div className="text-[11px] text-slate-500">Execution Time</div>
                <div className="text-lg font-bold text-slate-900">
                  {latest.executionTimeMs}ms
                </div>
              </div>
            </div>
            <p className="mt-3 text-sm text-slate-700">{latest.summary}</p>
          </div>
        )}

        {/* Controls Grid */}
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Lead Generation & Concurrency */}
          <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
            <div className="flex items-center gap-2.5">
              <Zap className="h-5 w-5 text-blue-900" aria-hidden="true" />
              <h2 className="text-base font-semibold text-slate-900">
                Lead Generation &amp; Concurrency
              </h2>
            </div>

            <div>
              <label
                htmlFor="testService"
                className="block text-xs font-medium text-slate-600 mb-1"
              >
                Target Service
              </label>
              <select
                id="testService"
                value={selectedService}
                onChange={(e) => setSelectedService(e.target.value as ServiceCode)}
                className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-800/20"
              >
                <option value="SERVICE_1">Service 1 (P1 mandatory + P2/P3/P4)</option>
                <option value="SERVICE_2">Service 2 (P5 mandatory + P6/P7/P8)</option>
                <option value="SERVICE_3">
                  Service 3 (P1 &amp; P4 mandatory + P2/P3/P5/P6/P7/P8)
                </option>
              </select>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <button
                type="button"
                disabled={Boolean(runningAction)}
                onClick={() => runGenerateLeads(1)}
                className="rounded-lg bg-blue-900 px-3 py-2.5 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-60"
              >
                Generate 1 Lead
              </button>
              <button
                type="button"
                disabled={Boolean(runningAction)}
                onClick={() => runGenerateLeads(10)}
                className="rounded-lg bg-teal-700 px-3 py-2.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
              >
                10 Simultaneous
              </button>
              <button
                type="button"
                disabled={Boolean(runningAction)}
                onClick={() =>
                  setConfirmState({
                    title: 'Run 20 Simultaneous Lead Enquiries?',
                    description: `This will fire 20 concurrent enquiries for ${selectedService} against the live database and may exhaust provider quotas.`,
                    confirmLabel: 'Run 20 Concurrent',
                    action: () => runGenerateLeads(20),
                  })
                }
                className="rounded-lg bg-slate-900 px-3 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
              >
                20 Simultaneous
              </button>
            </div>

            <div className="pt-3 border-t border-slate-100 space-y-2">
              <label
                htmlFor="dupMobile"
                className="block text-xs font-medium text-slate-600"
              >
                Duplicate Enquiry Test (fires 2 simultaneous requests with same mobile)
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="dupMobile"
                  type="text"
                  value={duplicateMobile}
                  onChange={(e) => setDuplicateMobile(e.target.value)}
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-800/20"
                />
                <button
                  type="button"
                  disabled={Boolean(runningAction)}
                  onClick={() => runGenerateLeads(2, duplicateMobile)}
                  className="rounded-lg border border-blue-800 bg-white px-4 py-2 text-sm font-medium text-blue-900 hover:bg-blue-50 disabled:opacity-60"
                >
                  Test Duplicate
                </button>
              </div>
            </div>
          </section>

          {/* Subscription & Webhook Security */}
          <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
            <div className="flex items-center gap-2.5">
              <CreditCard className="h-5 w-5 text-teal-700" aria-hidden="true" />
              <h2 className="text-base font-semibold text-slate-900">
                Payments &amp; Webhook Security
              </h2>
            </div>

            <div>
              <label
                htmlFor="testProvider"
                className="block text-xs font-medium text-slate-600 mb-1"
              >
                Target Provider
              </label>
              <select
                id="testProvider"
                value={activeProviderId}
                onChange={(e) => setSelectedProviderId(e.target.value)}
                className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-800/20"
              >
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.code}) &mdash; Quota: {p.remainingQuota}/{p.monthlyQuotaLimit}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                disabled={Boolean(runningAction) || !activeProviderId}
                onClick={() =>
                  setConfirmState({
                    title: 'Simulate Verified Payment Success?',
                    description:
                      'This creates a pending payment, signs a payment.succeeded webhook using HMAC-SHA256 on the backend, activates a new subscription cycle, and resets the provider quota to 10.',
                    confirmLabel: 'Simulate Payment Success',
                    action: () =>
                      runPaymentTest('success', 'Simulate Signed Payment Success'),
                  })
                }
                className="rounded-lg bg-emerald-700 px-3 py-2.5 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                Simulate Payment Success
              </button>
              <button
                type="button"
                disabled={Boolean(runningAction) || !activeProviderId}
                onClick={() =>
                  runPaymentTest('failure', 'Simulate Signed Payment Failure')
                }
                className="rounded-lg border border-red-300 bg-red-50 px-3 py-2.5 text-sm font-medium text-red-800 hover:bg-red-100 disabled:opacity-60"
              >
                Simulate Payment Failure
              </button>
              <button
                type="button"
                disabled={Boolean(runningAction) || !activeProviderId}
                onClick={() =>
                  runPaymentTest('duplicate', 'Trigger Duplicate Webhook Event')
                }
                className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60"
              >
                Duplicate Webhook Event
              </button>
              <button
                type="button"
                disabled={Boolean(runningAction) || !activeProviderId}
                onClick={() =>
                  runPaymentTest('invalid-signature', 'Test Invalid Webhook Signature')
                }
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-sm font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-60"
              >
                <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                Invalid Signature Test
              </button>
            </div>

            <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div className="text-xs text-slate-600">
                Create an allocated lead with simulated email delivery failure:
              </div>
              <button
                type="button"
                disabled={Boolean(runningAction)}
                onClick={runNotificationFailure}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-red-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-red-800 disabled:opacity-60"
              >
                <BellOff className="h-3.5 w-3.5" aria-hidden="true" />
                Simulate Notification Failure
              </button>
            </div>
          </section>
        </div>

        {/* Live Provider Quotas */}
        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <h2 className="text-base font-semibold text-slate-900 mb-4">
            Live Provider Quotas
          </h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {providers.map((p) => (
              <div
                key={p.id}
                className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-900">{p.name}</span>
                  <StatusBadge
                    label={`${p.remainingQuota}/${p.monthlyQuotaLimit}`}
                    tone={
                      p.remainingQuota === 0
                        ? 'red'
                        : p.remainingQuota <= 3
                          ? 'amber'
                          : 'green'
                    }
                  />
                </div>
                <div className="text-xs text-slate-500">
                  {p.offeredServices.map((s) => s.name).join(', ')}
                </div>
                <div className="text-[11px] text-slate-500">
                  Lifetime leads: {p.totalLeadsReceived}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Pending Leads & Failed Notifications */}
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-3">
            <h2 className="text-base font-semibold text-slate-900">
              Pending Allocations ({pendingQuery.data?.pagination.total ?? 0})
            </h2>
            {!pendingQuery.data || pendingQuery.data.items.length === 0 ? (
              <p className="text-sm text-slate-500">No pending lead allocations.</p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {pendingQuery.data.items.map((lead) => (
                  <div
                    key={lead.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/50 p-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 truncate">
                        {lead.referenceId} &middot; {lead.serviceName}
                      </div>
                      <div className="text-xs text-amber-800">
                        {formatPendingReason(lead.pendingReason)}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(runningAction)}
                      onClick={() => handleRetryPendingLead(lead.id, lead.referenceId)}
                      className="inline-flex items-center gap-1 rounded bg-amber-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-amber-700 disabled:opacity-60"
                    >
                      <RefreshCw className="h-3 w-3" /> Retry
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-3">
            <h2 className="text-base font-semibold text-slate-900">
              Failed Notifications ({failedNotifQuery.data?.pagination.total ?? 0})
            </h2>
            {!failedNotifQuery.data || failedNotifQuery.data.items.length === 0 ? (
              <p className="text-sm text-slate-500">No failed notifications.</p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {failedNotifQuery.data.items.map((n) => (
                  <div
                    key={n.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50/40 p-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 truncate">
                        {n.providerName} &middot; {n.leadReferenceId}
                      </div>
                      <div className="text-xs text-red-700 truncate">
                        Attempts {n.attemptCount}/{n.maxAttempts}: {n.lastError}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(runningAction)}
                      onClick={() => handleRetryNotification(n.id)}
                      className="inline-flex items-center gap-1 rounded bg-red-700 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-red-800 disabled:opacity-60"
                    >
                      <RefreshCw className="h-3 w-3" /> Retry
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Operation History */}
        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <h2 className="text-base font-semibold text-slate-900 mb-3">
            Operation History
          </h2>
          {history.length === 0 ? (
            <p className="text-sm text-slate-500">
              Run any test action above to inspect detailed execution metrics here.
            </p>
          ) : (
            <div className="space-y-2.5">
              {history.map((item, idx) => (
                <details
                  key={`${item.timestamp}-${idx}`}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-3"
                >
                  <summary className="cursor-pointer flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="font-medium text-slate-900">{item.label}</span>
                    <span className="text-xs text-slate-500">
                      {item.timestamp} &middot; {item.executionTimeMs}ms &middot; OK:{' '}
                      {item.successful} / Pending: {item.pending} / Dup: {item.duplicates}{' '}
                      / Fail: {item.failed}
                    </span>
                  </summary>
                  <p className="mt-2 text-xs text-slate-700">{item.summary}</p>
                  {item.raw !== undefined && (
                    <pre className="mt-2 max-h-48 overflow-auto rounded bg-slate-900 p-3 text-[11px] text-slate-100">
                      {JSON.stringify(item.raw, null, 2)}
                    </pre>
                  )}
                </details>
              ))}
            </div>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        confirmLabel={confirmState?.confirmLabel}
        onCancel={() => setConfirmState(null)}
        onConfirm={() => {
          const action = confirmState?.action;
          setConfirmState(null);
          if (action) void action();
        }}
      />
    </AppShell>
  );
}

export default function TestToolsPage() {
  return <AuthGuard>{(user) => <TestToolsContent user={user} />}</AuthGuard>;
}
