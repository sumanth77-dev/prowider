'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import Link from 'next/link';
import { exchangeEvaluatorToken } from '@/services/api';
import { ApiClientError } from '@/lib/apiClient';

function sanitizeNextPath(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) {
    return '/dashboard';
  }
  return raw;
}

export function EvaluatorBootstrap({
  token,
  nextPath,
}: {
  token: string | null | undefined;
  nextPath?: string | null;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const startedRef = useRef(false);
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (startedRef.current) {
      return;
    }
    startedRef.current = true;

    const cleanToken = token?.trim();
    // Immediately strip the sensitive token from the browser address bar/history
    if (typeof window !== 'undefined' && window.location.href.includes('token') || (cleanToken && window.location.pathname.includes(cleanToken))) {
      window.history.replaceState({}, '', '/evaluate');
    }

    if (!cleanToken) {
      setStatus('error');
      setErrorMessage(
        'This evaluation link is missing an access token. Please use the full shareable URL provided for evaluation.'
      );
      return;
    }

    const destination = sanitizeNextPath(nextPath);

    exchangeEvaluatorToken(cleanToken)
      .then((data) => {
        queryClient.setQueryData(['auth', 'me'], data.user);
        setStatus('success');
        router.replace(destination);
      })
      .catch((err) => {
        setStatus('error');
        if (err instanceof ApiClientError) {
          setErrorMessage(err.message);
        } else {
          setErrorMessage(
            'Unable to verify your evaluation access link right now. Please try again.'
          );
        }
      });
  }, [token, nextPath, queryClient, router]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-8 text-center shadow-xs">
        {status === 'loading' && (
          <>
            <Loader2
              className="mx-auto h-8 w-8 animate-spin text-blue-900"
              aria-hidden="true"
            />
            <h1 className="mt-4 text-lg font-semibold text-slate-900">
              Starting Evaluation Demo…
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              Verifying your evaluation link and establishing a secure demo session. No
              login is required.
            </p>
          </>
        )}

        {status === 'success' && (
          <>
            <CheckCircle2
              className="mx-auto h-8 w-8 text-emerald-600"
              aria-hidden="true"
            />
            <h1 className="mt-4 text-lg font-semibold text-slate-900">
              Demo Session Ready
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              Opening the Provider Dashboard…
            </p>
          </>
        )}

        {status === 'error' && (
          <>
            <AlertCircle
              className="mx-auto h-8 w-8 text-red-600"
              aria-hidden="true"
            />
            <h1 className="mt-4 text-lg font-semibold text-slate-900">
              Evaluation Link Unavailable
            </h1>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">{errorMessage}</p>
            <div className="mt-6 flex flex-col sm:flex-row justify-center gap-2.5">
              <Link
                href="/request-service"
                className="rounded-lg bg-blue-900 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800"
              >
                Open Enquiry Form
              </Link>
              <Link
                href="/login"
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Admin Sign In
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
