import Link from 'next/link';
import {
  ArrowRight,
  CheckCircle2,
  Database,
  Lock,
  RefreshCw,
  Send,
  LayoutDashboard,
  FlaskConical,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';

export default function HomePage() {
  return (
    <AppShell>
      <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
        <div className="max-w-3xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-teal-200 bg-teal-50 px-3 py-1 text-xs font-medium text-teal-800">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            Transactional MongoDB Lead Routing Engine
          </div>
          <h1 className="mt-5 text-3xl font-bold tracking-tight text-slate-900 sm:text-5xl">
            Reliable lead generation and automatic distribution
          </h1>
          <p className="mt-4 text-base text-slate-600 sm:text-lg leading-relaxed">
            Prowider captures customer service enquiries, prevents duplicate submissions,
            and atomically routes every qualified lead to three distinct service providers
            using persistent Round Robin allocation and quota protection.
          </p>
          <div className="mt-8 flex flex-col sm:flex-row gap-3">
            <Link
              href="/request-service"
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-900 px-5 py-3 text-sm font-medium text-white shadow-sm hover:bg-blue-800 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-800 focus-visible:ring-offset-2"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              Request a Service
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              href="/dashboard"
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-800"
            >
              <LayoutDashboard className="h-4 w-4 text-blue-900" aria-hidden="true" />
              Provider Dashboard
            </Link>
            <Link
              href="/test-tools"
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-800"
            >
              <FlaskConical className="h-4 w-4 text-teal-700" aria-hidden="true" />
              Evaluator Test Tools
            </Link>
          </div>
        </div>

        <div className="mt-14 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50 text-blue-900">
              <Database className="h-5 w-5" aria-hidden="true" />
            </span>
            <h2 className="mt-4 text-base font-semibold text-slate-900">
              ACID Allocation Guarantees
            </h2>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              Multi-document MongoDB transactions enforce atomic quota decrements, unique
              assignments, and conflict-safe cursor updates with zero partial allocations.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-50 text-teal-800">
              <RefreshCw className="h-5 w-5" aria-hidden="true" />
            </span>
            <h2 className="mt-4 text-base font-semibold text-slate-900">
              Persistent Round Robin Fairness
            </h2>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              Separate service cursors stored in MongoDB ensure balanced distribution across
              optional provider pools even across restarts and concurrent bursts.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs sm:col-span-2 lg:col-span-1">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-100 text-slate-800">
              <Lock className="h-5 w-5" aria-hidden="true" />
            </span>
            <h2 className="mt-4 text-base font-semibold text-slate-900">
              Hardened Webhooks &amp; Outbox
            </h2>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              HMAC-SHA256 raw-body signature verification, timestamp replay checks, payment
              idempotency, and durable notification retries with exponential backoff.
            </p>
          </div>
        </div>

        <div className="mt-10 rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
            Service Routing Matrix
          </h2>
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <div className="text-sm font-semibold text-blue-900">Service 1</div>
              <p className="mt-1 text-sm text-slate-600">
                Mandatory: <strong className="text-slate-900">Provider 1</strong>
              </p>
              <p className="text-sm text-slate-600">
                Rotation (pick 2): P2, P3, P4
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <div className="text-sm font-semibold text-blue-900">Service 2</div>
              <p className="mt-1 text-sm text-slate-600">
                Mandatory: <strong className="text-slate-900">Provider 5</strong>
              </p>
              <p className="text-sm text-slate-600">
                Rotation (pick 2): P6, P7, P8
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <div className="text-sm font-semibold text-blue-900">Service 3</div>
              <p className="mt-1 text-sm text-slate-600">
                Mandatory: <strong className="text-slate-900">Providers 1 &amp; 4</strong>
              </p>
              <p className="text-sm text-slate-600">
                Rotation (pick 1): P2, P3, P5, P6, P7, P8
              </p>
            </div>
          </div>
        </div>
      </section>
    </AppShell>
  );
}
