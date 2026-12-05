'use client';

import { useState } from 'react';
import { PageTitle, Skeleton, SuperOnly, useAdmin } from '@/components/admin/AdminShell';
import { errMsg, useApi } from '@/components/admin/useApi';
import { apiFetch } from '@/lib/client-api';

type ErrorItem = {
  _id: string;
  source: 'request' | 'rejection' | 'exception' | 'job';
  status: number;
  message: string;
  stack?: string;
  method?: string;
  path?: string;
  userId?: string;
  ip?: string;
  count: number;
  firstSeen: string;
  lastSeen: string;
  resolved: boolean;
};

const SOURCES = [
  ['', 'All types'],
  ['request', 'Page / API request'],
  ['job', 'Background job'],
  ['rejection', 'Unhandled rejection'],
  ['exception', 'Crash'],
] as const;

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  });

function Inner() {
  const { toast } = useAdmin();
  const [view, setView] = useState<'false' | 'true' | ''>('false');
  const [source, setSource] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const q = new URLSearchParams({
    page: String(page),
    ...(view && { resolved: view }),
    ...(source && { source }),
    ...(search && { search }),
  });
  const { data, meta, loading, error, reload } = useApi<{ items: ErrorItem[]; open: number }>(
    `/admin/errors?${q}`,
  );

  async function act(fn: () => Promise<unknown>, msg: string) {
    try {
      await fn();
      toast(msg);
      reload();
    } catch (err) {
      toast(errMsg(err), 'error');
    }
  }

  return (
    <>
      <PageTitle
        title="Server errors"
        sub={`Every server error is saved here for 90 days. ${data ? `${data.open} open.` : ''}`}
      />
      <div className="card mb-4 grid gap-3 p-3 sm:grid-cols-4 sm:p-4">
        <div>
          <label htmlFor="er-view" className="field-label">
            Status
          </label>
          <select
            id="er-view"
            className="field"
            value={view}
            onChange={(e) => (setView(e.target.value as typeof view), setPage(1))}
          >
            <option value="false">Open</option>
            <option value="true">Resolved</option>
            <option value="">All</option>
          </select>
        </div>
        <div>
          <label htmlFor="er-src" className="field-label">
            Type
          </label>
          <select
            id="er-src"
            className="field"
            value={source}
            onChange={(e) => (setSource(e.target.value), setPage(1))}
          >
            {SOURCES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="er-q" className="field-label">
            Search message or route
          </label>
          <input
            id="er-q"
            className="field"
            value={search}
            onChange={(e) => (setSearch(e.target.value), setPage(1))}
          />
        </div>
      </div>

      {error && (
        <p role="alert" className="rounded-lg bg-danger-50 p-3 text-danger">
          {error}
        </p>
      )}
      {loading && !data && <Skeleton className="h-72 w-full" />}
      {data?.items.length === 0 && (
        <p className="card p-8 text-center text-ink-muted">No errors for this filter. 🎉</p>
      )}

      <div className="space-y-3">
        {data?.items.map((e) => (
          <article key={e._id} className="card p-3 sm:p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-bold">{e.message}</p>
                <p className="mt-1 text-xs text-ink-muted">
                  {e.method && e.path ? `${e.method} ${e.path} · ` : ''}
                  {e.source} · {e.count}× · last {when(e.lastSeen)}
                  {e.count > 1 ? ` · first ${when(e.firstSeen)}` : ''}
                  {e.ip ? ` · IP ${e.ip}` : ''}
                  {e.userId ? ` · user ${e.userId}` : ''}
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => setOpenId(openId === e._id ? null : e._id)}
                >
                  {openId === e._id ? 'Hide' : 'Details'}
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() =>
                    act(
                      () =>
                        apiFetch(`/admin/errors/${e._id}`, {
                          method: 'PATCH',
                          body: { resolved: !e.resolved },
                        }),
                      e.resolved ? 'Reopened' : 'Marked resolved',
                    )
                  }
                >
                  {e.resolved ? 'Reopen' : 'Resolve'}
                </button>
              </div>
            </div>
            {openId === e._id && (
              <pre className="mt-3 max-h-80 overflow-auto rounded-lg bg-surface p-3 text-[11px] leading-relaxed">
                {e.stack || 'No stack saved.'}
              </pre>
            )}
          </article>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm">
        <button
          type="button"
          className="btn btn-outline btn-sm"
          onClick={() =>
            act(() => apiFetch('/admin/errors', { method: 'DELETE' }), 'Resolved errors cleared')
          }
        >
          Clear all resolved
        </button>
        {meta && meta.totalPages > 1 && (
          <div className="flex items-center gap-2">
            <span className="text-ink-muted">
              Page {meta.page} of {meta.totalPages}
            </span>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              Newer
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={page >= meta.totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              Older
            </button>
          </div>
        )}
      </div>
    </>
  );
}

export default function ErrorsPage() {
  return (
    <SuperOnly>
      <Inner />
    </SuperOnly>
  );
}
