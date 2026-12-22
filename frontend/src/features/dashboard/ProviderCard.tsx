'use client';

import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Inbox,
  AlertCircle,
} from 'lucide-react';
import { fetchProviderLeads } from '@/services/api';
import { ProviderOverview } from '@/types/api';
import { StatusBadge } from '@/components/StatusBadge';
import { formatDateTime, formatShortDate } from '@/lib/utils';

interface ProviderCardProps {
  provider: ProviderOverview;
  customerSearch: string;
  serviceFilter: string;
  defaultExpanded?: boolean;
}

export function ProviderCard({
  provider,
  customerSearch,
  serviceFilter,
  defaultExpanded = true,
}: ProviderCardProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [page, setPage] = useState(1);
  const limit = 5;

  // Reset to page 1 when filters change
  useEffect(() => {
    setPage(1);
  }, [customerSearch, serviceFilter]);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['provider-leads', provider.id, page, limit, customerSearch, serviceFilter],
    queryFn: ({ signal }) =>
      fetchProviderLeads(
        provider.id,
        {
          page,
          limit,
          search: customerSearch,
          serviceId: serviceFilter,
        },
        signal
      ),
    enabled: expanded,
    refetchInterval: 4000,
    refetchIntervalInBackground: false,
  });

  const quotaTone =
    provider.remainingQuota === 0
      ? 'bg-red-600'
      : provider.remainingQuota <= 3
        ? 'bg-amber-500'
        : 'bg-teal-600';

  const subscriptionTone =
    provider.subscriptionStatus === 'ACTIVE'
      ? 'green'
      : provider.subscriptionStatus === 'PENDING_PAYMENT'
        ? 'amber'
        : 'red';

  return (
    <section
      aria-label={`${provider.name} details and received leads`}
      className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden"
    >
      <div className="p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-semibold text-slate-900">{provider.name}</h3>
              <StatusBadge label={provider.code} tone="blue" />
              <StatusBadge
                label={provider.isActive ? 'Active' : 'Inactive'}
                tone={provider.isActive ? 'green' : 'red'}
              />
              <StatusBadge
                label={`Sub: ${provider.subscriptionStatus.replace('_', ' ')}`}
                tone={subscriptionTone}
              />
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
              <span className="font-medium text-slate-700">Services:</span>
              {provider.offeredServices.map((s) => (
                <span
                  key={s.id}
                  className="rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-700"
                >
                  {s.name}
                </span>
              ))}
              <span className="mx-1 hidden sm:inline text-slate-300">|</span>
              <span className="text-slate-500">
                Cycle: {formatShortDate(provider.currentSubscriptionPeriod.start)} &ndash;{' '}
                {formatShortDate(provider.currentSubscriptionPeriod.end)}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            className="inline-flex items-center self-start gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-800"
          >
            {expanded ? (
              <>
                Hide Leads <ChevronUp className="h-4 w-4" aria-hidden="true" />
              </>
            ) : (
              <>
                Show Leads <ChevronDown className="h-4 w-4" aria-hidden="true" />
              </>
            )}
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg bg-slate-50 px-3 py-2 border border-slate-100">
            <div className="text-xs text-slate-500">Monthly Quota</div>
            <div className="text-base font-semibold text-slate-900">
              {provider.monthlyQuotaLimit}
            </div>
          </div>
          <div className="rounded-lg bg-slate-50 px-3 py-2 border border-slate-100">
            <div className="text-xs text-slate-500">Remaining Quota</div>
            <div
              className={`text-base font-semibold ${
                provider.remainingQuota === 0
                  ? 'text-red-700'
                  : provider.remainingQuota <= 3
                    ? 'text-amber-700'
                    : 'text-teal-800'
              }`}
            >
              {provider.remainingQuota}
            </div>
          </div>
          <div className="rounded-lg bg-slate-50 px-3 py-2 border border-slate-100">
            <div className="text-xs text-slate-500">Current Period Leads</div>
            <div className="text-base font-semibold text-slate-900">
              {provider.currentPeriodLeads}
            </div>
          </div>
          <div className="rounded-lg bg-slate-50 px-3 py-2 border border-slate-100">
            <div className="text-xs text-slate-500">Total Leads Received</div>
            <div className="text-base font-semibold text-blue-900">
              {provider.totalLeadsReceived}
            </div>
          </div>
        </div>

        <div className="mt-4">
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="font-medium text-slate-600">Quota Utilization</span>
            <span className="font-semibold text-slate-800">
              {provider.usedQuota} / {provider.monthlyQuotaLimit} (
              {provider.quotaUtilizationPercent}%)
            </span>
          </div>
          <div
            className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200"
            role="progressbar"
            aria-valuenow={provider.quotaUtilizationPercent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`${provider.name} quota utilization`}
          >
            <div
              className={`h-full rounded-full transition-all duration-300 ${quotaTone}`}
              style={{ width: `${provider.quotaUtilizationPercent}%` }}
            />
          </div>
        </div>
      </div>

      {expanded && (
        <div className="border-t border-slate-200 bg-slate-50/50">
          {isLoading ? (
            <div className="p-5 space-y-2.5">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-10 w-full animate-pulse rounded-lg bg-slate-200" />
              ))}
            </div>
          ) : isError ? (
            <div className="flex items-center gap-2 p-5 text-sm text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>
                {error instanceof Error ? error.message : 'Failed to load provider leads'}
              </span>
            </div>
          ) : !data || data.items.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-8 px-4 text-center text-slate-500">
              <Inbox className="h-6 w-6 text-slate-400 mb-2" aria-hidden="true" />
              <p className="text-sm font-medium text-slate-600">
                No matching leads received yet
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                {customerSearch || serviceFilter
                  ? 'Try clearing your search or service filter.'
                  : 'New assigned leads will appear automatically.'}
              </p>
            </div>
          ) : (
            <>
              {/* Desktop table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                  <thead className="bg-slate-100/80 text-xs font-semibold uppercase tracking-wide text-slate-600">
                    <tr>
                      <th className="px-5 py-3">Customer</th>
                      <th className="px-4 py-3">Mobile</th>
                      <th className="px-4 py-3">City</th>
                      <th className="px-4 py-3">Service</th>
                      <th className="px-4 py-3">Requirement</th>
                      <th className="px-4 py-3">Date Received</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {data.items.map((lead) => (
                      <tr key={lead.assignmentId} className="hover:bg-slate-50">
                        <td className="px-5 py-3">
                          <div className="font-medium text-slate-900">
                            {lead.customerName}
                          </div>
                          <div className="text-xs font-mono text-slate-500">
                            {lead.referenceId}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-700 whitespace-nowrap">
                          {lead.mobileNumber}
                        </td>
                        <td className="px-4 py-3 text-slate-700 whitespace-nowrap">
                          {lead.city}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="flex flex-col items-start gap-1">
                            <StatusBadge label={lead.serviceName} tone="teal" />
                            <span className="text-[11px] text-slate-500">
                              {lead.assignmentType === 'MANDATORY'
                                ? 'Mandatory'
                                : 'Round Robin'}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-slate-600 max-w-xs truncate">
                          <span title={lead.description}>{lead.description}</span>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                          {formatDateTime(lead.assignedAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile stacked lead cards */}
              <div className="md:hidden divide-y divide-slate-200 bg-white">
                {data.items.map((lead) => (
                  <div key={lead.assignmentId} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-medium text-slate-900 text-sm">
                          {lead.customerName}
                        </div>
                        <div className="font-mono text-xs text-slate-500">
                          {lead.mobileNumber} &middot; {lead.city}
                        </div>
                      </div>
                      <StatusBadge label={lead.serviceName} tone="teal" />
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {lead.description}
                    </p>
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span className="font-mono">{lead.referenceId}</span>
                      <span>{formatDateTime(lead.assignedAt)}</span>
                    </div>
                  </div>
                ))}
              </div>

              {data.pagination.totalPages > 1 && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3 text-xs text-slate-600">
                  <span>
                    Page <strong>{data.pagination.page}</strong> of{' '}
                    <strong>{data.pagination.totalPages}</strong> ({data.pagination.total}{' '}
                    leads)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      Prev
                    </button>
                    <button
                      type="button"
                      disabled={page >= data.pagination.totalPages}
                      onClick={() =>
                        setPage((p) => Math.min(data.pagination.totalPages, p + 1))
                      }
                      className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                    >
                      Next
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
