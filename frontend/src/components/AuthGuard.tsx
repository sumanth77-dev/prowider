'use client';

import { useEffect, useRef, useState, ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { exchangeEvaluatorToken, fetchCurrentUser } from '@/services/api';
import { AuthUser } from '@/types/api';

export function useAuthSession() {
  return useQuery({
    queryKey: ['auth', 'me'],
    queryFn: fetchCurrentUser,
    retry: false,
    staleTime: 60_000,
  });
}

export function AuthGuard({ children }: { children: (user: AuthUser) => ReactNode }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: user, isLoading, isError } = useAuthSession();
  const exchangingRef = useRef(false);
  const [exchanging, setExchanging] = useState(false);

  useEffect(() => {
    if (isLoading || user) {
      return;
    }

    // Support direct evaluation tokens appended as ?evalToken=<token> or ?token=<token>
    if (typeof window !== 'undefined' && !exchangingRef.current) {
      const params = new URLSearchParams(window.location.search);
      const urlToken = params.get('evalToken') || params.get('token');
      if (urlToken) {
        exchangingRef.current = true;
        setExchanging(true);
        params.delete('evalToken');
        params.delete('token');
        const cleanedSearch = params.toString();
        const cleanedUrl = `${window.location.pathname}${cleanedSearch ? `?${cleanedSearch}` : ''}`;
        window.history.replaceState({}, '', cleanedUrl);

        exchangeEvaluatorToken(urlToken)
          .then((data) => {
            queryClient.setQueryData(['auth', 'me'], data.user);
            setExchanging(false);
          })
          .catch(() => {
            setExchanging(false);
            router.replace('/login');
          });
        return;
      }
    }

    if (isError && !exchangingRef.current) {
      router.replace('/login');
    }
  }, [isLoading, isError, user, queryClient, router]);

  if (isLoading || exchanging) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="flex items-center gap-2.5 text-sm font-medium text-slate-600">
          <Loader2 className="h-5 w-5 animate-spin text-blue-900" aria-hidden="true" />
          {exchanging ? 'Starting evaluation session…' : 'Verifying session…'}
        </div>
      </div>
    );
  }

  if (!user) {
    return null;
  }

  return <>{children(user)}</>;
}
