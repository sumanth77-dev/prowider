'use client';

import { use } from 'react';
import { EvaluatorBootstrap } from '@/components/EvaluatorBootstrap';

export default function EvaluateTokenPathPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);
  return <EvaluatorBootstrap token={token} />;
}
