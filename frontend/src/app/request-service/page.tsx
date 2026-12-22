'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  Send,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { StatusBadge } from '@/components/StatusBadge';
import { useAuthSession } from '@/components/AuthGuard';
import { fetchServices, submitLead } from '@/services/api';
import { ApiClientError } from '@/lib/apiClient';
import { CreateLeadResponse } from '@/types/api';
import { formatPendingReason } from '@/lib/utils';

const enquirySchema = z.object({
  customerName: z
    .string()
    .trim()
    .min(2, 'Please enter your full name (at least 2 characters)')
    .max(120, 'Name must be 120 characters or fewer'),
  mobileNumber: z
    .string()
    .trim()
    .min(10, 'Enter a valid 10-digit or international mobile number')
    .max(25, 'Mobile number is too long')
    .regex(/^[+\d\s().-]+$/, 'Mobile number contains invalid characters'),
  city: z
    .string()
    .trim()
    .min(2, 'Please enter your city')
    .max(100, 'City name is too long'),
  serviceId: z.string().min(1, 'Please select a service type'),
  description: z
    .string()
    .trim()
    .min(10, 'Please describe your requirement (at least 10 characters)')
    .max(2000, 'Description must be 2000 characters or fewer'),
});

type EnquiryFormValues = z.infer<typeof enquirySchema>;

export default function RequestServicePage() {
  const [submittedResult, setSubmittedResult] = useState<CreateLeadResponse | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const { data: sessionUser } = useAuthSession();

  const {
    data: services,
    isLoading: servicesLoading,
    isError: servicesError,
  } = useQuery({
    queryKey: ['services'],
    queryFn: fetchServices,
    staleTime: 5 * 60_000,
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<EnquiryFormValues>({
    resolver: zodResolver(enquirySchema),
    defaultValues: {
      customerName: '',
      mobileNumber: '',
      city: '',
      serviceId: '',
      description: '',
    },
  });

  const mutation = useMutation({
    mutationFn: submitLead,
    onSuccess: (response) => {
      setServerError(null);
      setSubmittedResult(response.data);
      reset();
    },
    onError: (error) => {
      if (error instanceof ApiClientError) {
        setServerError(error.message);
      } else {
        setServerError('Unable to submit your enquiry right now. Please try again.');
      }
    },
  });

  function onSubmit(values: EnquiryFormValues) {
    setServerError(null);
    setSubmittedResult(null);
    mutation.mutate(values);
  }

  return (
    <AppShell user={sessionUser ?? null} minimal={!sessionUser}>
      <div className="mx-auto max-w-2xl px-4 py-10 sm:px-6 lg:py-14">
        <div className="mb-8">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Request a Service
          </h1>
          <p className="mt-2 text-sm text-slate-600 sm:text-base">
            Submit your requirement and Prowider will automatically connect you with up to
            three verified service providers.
          </p>
        </div>

        {submittedResult && (
          <div
            role="status"
            className={`mb-6 rounded-xl border p-5 ${
              submittedResult.allocationStatus === 'ALLOCATED'
                ? 'border-emerald-200 bg-emerald-50'
                : 'border-amber-200 bg-amber-50'
            }`}
          >
            <div className="flex items-start gap-3">
              {submittedResult.allocationStatus === 'ALLOCATED' ? (
                <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700 mt-0.5" />
              ) : (
                <Clock className="h-5 w-5 shrink-0 text-amber-700 mt-0.5" />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-semibold text-slate-900">
                    {submittedResult.allocationStatus === 'ALLOCATED'
                      ? 'Enquiry Submitted & Assigned'
                      : 'Enquiry Saved — Allocation Pending'}
                  </h2>
                  <StatusBadge
                    label={
                      submittedResult.allocationStatus === 'ALLOCATED'
                        ? 'Allocated'
                        : 'Pending Allocation'
                    }
                    tone={
                      submittedResult.allocationStatus === 'ALLOCATED' ? 'green' : 'amber'
                    }
                  />
                </div>
                <p className="mt-1.5 text-sm text-slate-700">
                  Reference ID:{' '}
                  <span className="font-mono font-semibold text-slate-900">
                    {submittedResult.referenceId}
                  </span>
                </p>
                <p className="mt-1 text-sm text-slate-700">
                  Service: <strong>{submittedResult.serviceName}</strong>
                </p>
                {submittedResult.allocationStatus === 'ALLOCATED' ? (
                  <p className="mt-1 text-sm text-emerald-800">
                    Your enquiry has been routed to{' '}
                    <strong>{submittedResult.assignedProviderCount}</strong> service
                    providers who will reach out shortly.
                  </p>
                ) : (
                  <p className="mt-1 text-sm text-amber-900">
                    Your enquiry is safely recorded in our system and queued for automatic
                    assignment ({formatPendingReason(submittedResult.pendingReason)}).
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {serverError && (
          <div
            role="alert"
            className="mb-6 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
          >
            <AlertCircle className="h-5 w-5 shrink-0 mt-0.5 text-red-700" />
            <p>{serverError}</p>
          </div>
        )}

        <form
          onSubmit={handleSubmit(onSubmit)}
          noValidate
          className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8 space-y-5"
        >
          <div>
            <label
              htmlFor="customerName"
              className="block text-sm font-medium text-slate-800"
            >
              Customer Name <span className="text-red-600">*</span>
            </label>
            <input
              id="customerName"
              type="text"
              autoComplete="name"
              placeholder="e.g. Aarav Sharma"
              aria-invalid={Boolean(errors.customerName)}
              className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-800/20"
              {...register('customerName')}
            />
            {errors.customerName && (
              <p className="mt-1.5 text-xs text-red-700">{errors.customerName.message}</p>
            )}
          </div>

          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <label
                htmlFor="mobileNumber"
                className="block text-sm font-medium text-slate-800"
              >
                Mobile Number <span className="text-red-600">*</span>
              </label>
              <input
                id="mobileNumber"
                type="tel"
                autoComplete="tel"
                placeholder="e.g. 9876543210 or +91 9876543210"
                aria-invalid={Boolean(errors.mobileNumber)}
                className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-800/20"
                {...register('mobileNumber')}
              />
              {errors.mobileNumber ? (
                <p className="mt-1.5 text-xs text-red-700">{errors.mobileNumber.message}</p>
              ) : (
                <p className="mt-1 text-xs text-slate-500">
                  Normalized consistently to prevent duplicate enquiries per service.
                </p>
              )}
            </div>

            <div>
              <label htmlFor="city" className="block text-sm font-medium text-slate-800">
                City <span className="text-red-600">*</span>
              </label>
              <input
                id="city"
                type="text"
                autoComplete="address-level2"
                placeholder="e.g. Bengaluru"
                aria-invalid={Boolean(errors.city)}
                className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-800/20"
                {...register('city')}
              />
              {errors.city && (
                <p className="mt-1.5 text-xs text-red-700">{errors.city.message}</p>
              )}
            </div>
          </div>

          <div>
            <label htmlFor="serviceId" className="block text-sm font-medium text-slate-800">
              Service Type <span className="text-red-600">*</span>
            </label>
            <select
              id="serviceId"
              disabled={servicesLoading || servicesError}
              aria-invalid={Boolean(errors.serviceId)}
              className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-800/20 disabled:bg-slate-100"
              {...register('serviceId')}
            >
              <option value="">
                {servicesLoading
                  ? 'Loading services…'
                  : servicesError
                    ? 'Failed to load services'
                    : 'Select a service'}
              </option>
              {services?.map((service) => (
                <option key={service.id} value={service.id}>
                  {service.name}
                </option>
              ))}
            </select>
            {errors.serviceId && (
              <p className="mt-1.5 text-xs text-red-700">{errors.serviceId.message}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="description"
              className="block text-sm font-medium text-slate-800"
            >
              Requirement Description <span className="text-red-600">*</span>
            </label>
            <textarea
              id="description"
              rows={4}
              placeholder="Briefly describe your requirement, timeline, and any special instructions."
              aria-invalid={Boolean(errors.description)}
              className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-800/20 resize-y"
              {...register('description')}
            />
            {errors.description && (
              <p className="mt-1.5 text-xs text-red-700">{errors.description.message}</p>
            )}
          </div>

          <button
            type="submit"
            disabled={mutation.isPending || servicesLoading || servicesError}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-900 px-5 py-3 text-sm font-medium text-white shadow-sm hover:bg-blue-800 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-800 focus-visible:ring-offset-2 disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {mutation.isPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Submitting Enquiry…
              </>
            ) : (
              <>
                <Send className="h-4 w-4" aria-hidden="true" />
                Submit Enquiry
              </>
            )}
          </button>
        </form>
      </div>
    </AppShell>
  );
}
