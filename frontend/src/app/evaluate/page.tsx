import { Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import { EvaluateQueryClient } from './EvaluateQueryClient';

export default function EvaluatePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-slate-50">
          <Loader2 className="h-6 w-6 animate-spin text-blue-900" aria-hidden="true" />
        </div>
      }
    >
      <EvaluateQueryClient />
    </Suspense>
  );
}
