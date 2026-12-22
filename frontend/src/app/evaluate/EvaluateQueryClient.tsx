'use client';

import { useSearchParams } from 'next/navigation';
import { EvaluatorBootstrap } from '@/components/EvaluatorBootstrap';

export function EvaluateQueryClient() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token') || searchParams.get('evalToken');
  const nextPath = searchParams.get('next');
  return <EvaluatorBootstrap token={token} nextPath={nextPath} />;
}
