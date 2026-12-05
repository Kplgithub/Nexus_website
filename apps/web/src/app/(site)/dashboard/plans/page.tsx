'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect } from 'react';
import {
  SEARCH_RANKS,
  type MyAutopay,
  type MyPlanOffer,
  type MySubscription,
  type Payment,
  type Plan,
  type PlanUsage,
} from '@nexus/shared';
import { useApi } from '@/components/admin/useApi';
import { SectionTitle, useDashboardData } from '@/components/dashboard/DashboardShell';
import {
  AutopayBox,
  AutoRenewNote,
  canAutoRenew,
  MembershipHeader,
  offerFor,
  offerSpan,
  PayMessage,
  PlanValidity,
  rupees,
  SavePill,
  useCheckout,
} from '@/components/dashboard/membership';

type Res = {
  plans: Plan[];
  subscription: MySubscription;
  autopay: MyAutopay;
  /** First-month offer this user can still take. */
  offer: MyPlanOffer;
  payments: Payment[];
  usage: PlanUsage;
  featureAddons: { days: number; price: number; label: string }[];
  onlineEnabled: boolean;
};

const period = (days: number) =>
  days === 30
    ? 'month'
    : days === 365 || days === 366
      ? 'year'
      : days % 30 === 0
        ? `${days / 30} months`
        : `${days} days`;

function Tick({ on = true }: { on?: boolean }) {
  return (
    <span
      aria-hidden
      className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-xs font-bold ${on ? 'bg-success-50 text-success' : 'bg-surface text-ink-muted'}`}
    >
      {on ? '✓' : '–'}
    </span>
  );
}

function Feature({ on = true, children }: { on?: boolean; children: React.ReactNode }) {
  return (
    <li className={`flex items-start gap-2.5 ${on ? '' : 'text-ink-muted'}`}>
      <Tick on={on} />
      <span>{children}</span>
    </li>
  );
}

function UsageBar({
  label,
  used,
  limit,
  note,
}: {
  label: string;
  used: number;
  limit: number | null;
  note?: React.ReactNode;
}) {
  const full = limit !== null && used >= limit;
  const pct = limit === null ? 100 : limit === 0 ? 0 : Math.min(100, (used / limit) * 100);
  return (
    <div className="rounded-2xl border border-line bg-white p-4">
      <p className="text-sm font-semibold text-ink-muted">{label}</p>
      <p className="mt-1">
        <b className="text-2xl">{used}</b>{' '}
        <span className="text-sm text-ink-muted">
          {limit === null ? 'no limit' : `of ${limit}`}
        </span>
      </p>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface">
        <i
          className={`block h-full rounded-full ${full ? 'bg-accent' : 'bg-brand'}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      {note && <p className="mt-2 text-sm">{note}</p>}
    </div>
  );
}

function MyPlan() {
  const params = useSearchParams();
  const router = useRouter();
  const savedId = params.get('saved');
  const oldFeatureLink = params.get('feature');
  const { data, error, reload } = useApi<Res>('/me/plans');
  const dash = useDashboardData();
  const { buyPlan, busy, msg } = useCheckout(() => {
    reload();
    dash.reload();
  });

  // Old links (/dashboard/plans?feature=<id>) now open the Feature a listing page.
  useEffect(() => {
    if (oldFeatureLink) router.replace(`/dashboard/feature?listing=${oldFeatureLink}`);
  }, [oldFeatureLink, router]);

  const sub = data?.subscription;
  const usage = data?.usage;
  const plans = data?.plans ?? [];
  // Admin's "Most chosen" plan, else the first plan (admin order, then price).
  // The admin's free (₹0) plan is on by itself; only paid plans can be bought.
  const paidPlans = plans.filter((p) => p.price > 0);
  const hasFreePlan = plans.length > paidPlans.length;
  const recommendedId = plans.find((p) => p.recommended)?.id ?? paidPlans[0]?.id;
  const savedListing = savedId ? usage && usage.awaitingPlan > 0 : false;
  // Renew the plan they have (or last had), if it is still on sale; else the recommended one.
  const lastPlanId =
    sub?.plan.id ??
    data?.payments.find((p) => p.kind !== 'featured' && p.status === 'paid')?.plan.id;
  const renewPlan = paidPlans.find((p) => p.id === lastPlanId) ?? paidPlans[0];
  // Auto-renew already on (or waiting on the bank): new buys are one-time payments.
  const autopayOn = !!data?.autopay && data.autopay.status !== 'halted';
  const offerAutoRenew = !!data?.onlineEnabled && !autopayOn && paidPlans.some(canAutoRenew);
  // Every plan buy is auto-renew (no tick), unless auto-renew is already on.
  const auto = offerAutoRenew;
  const offer = offerAutoRenew ? (data?.offer ?? null) : null;
  const hasOffer = !!offer && paidPlans.some((p) => offerFor(offer, p, true));

  return (
    <div className="space-y-8">
      <MembershipHeader
        title={sub ? 'Your plan' : 'Choose your plan'}
        text={
          sub
            ? `${sub.plan.name} is active${autopayOn ? ' and renews by itself' : ''}.`
            : 'Start free. Go Premium when you need more.'
        }
      />
      {data && (
        <PlanValidity
          sub={sub ?? null}
          payments={data.payments}
          autoRenews={autopayOn}
          busy={!!renewPlan && busy === renewPlan.id}
          onRenew={
            renewPlan && data.onlineEnabled
              ? () =>
                  void buyPlan(renewPlan, auto, `Payment received. ${renewPlan.name} is renewed.`)
              : undefined
          }
        />
      )}
      {data?.autopay && <AutopayBox autopay={data.autopay} />}
      {savedListing && (
        <div className="flex items-center gap-4 rounded-2xl border border-success/30 bg-success-50 p-5">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-success text-lg font-bold text-white">
            ✓
          </span>
          <div>
            <h2 className="text-xl">Your listing is saved</h2>
            <p className="text-sm text-ink-soft">
              Take Premium to send it for review. It goes live after our team checks it.
            </p>
          </div>
        </div>
      )}

      <PayMessage msg={msg} />
      {error && <p className="rounded-lg bg-danger-50 p-3 text-danger">{error}</p>}

      <section>
        {!data && !error && <div className="skeleton h-96 rounded-2xl" />}

        {data && !data.onlineEnabled && (
          <p className="mb-5 max-w-3xl rounded-lg bg-warn-50 p-3 text-sm text-warn">
            Online payment is not open yet. Call or WhatsApp us to buy a plan and we will switch it
            on for you.
          </p>
        )}

        {offerAutoRenew && (
          <AutoRenewNote
            offer={hasOffer ? offer : null}
            planPrice={paidPlans.find((p) => offerFor(offer, p, true))?.price}
            className="mb-6"
          />
        )}

        {data && (
          <div className="-mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-3 pt-1 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 sm:pb-0 xl:grid-cols-3">
            {plans.map((p) => {
              const free = p.price === 0;
              const isActive = sub ? sub.plan.id === p.id : free;
              const highlight = isActive || (!sub && p.id === recommendedId);
              const deal = free ? null : offerFor(offer, p, auto);
              return (
                <article
                  key={p.id}
                  className={`relative flex w-[82%] shrink-0 snap-center flex-col rounded-3xl p-6 sm:w-auto ${deal ? 'overflow-hidden border-2 border-accent bg-gradient-to-b from-accent-50 to-white to-45% pt-12 shadow-[0_14px_34px_rgba(249,115,22,0.18)]' : highlight ? 'border-2 border-brand bg-gradient-to-b from-brand-50 to-white to-40%' : 'border border-line bg-white'}`}
                >
                  {deal && (
                    <span className="absolute inset-x-0 top-0 bg-gradient-to-r from-accent to-orange-400 py-1.5 text-center text-xs font-extrabold uppercase tracking-[0.12em] text-white">
                      Offer · {offerSpan(deal.months)} {rupees(deal.price)}
                    </span>
                  )}
                  {/* The offer strip takes the top; an offer card is never the active plan. */}
                  {highlight && !deal && (
                    <span className="absolute right-4 top-4 rounded-full bg-gradient-to-r from-accent to-orange-400 px-3 py-1 text-xs font-bold text-white">
                      ★ {isActive ? 'Active' : 'Recommended'}
                    </span>
                  )}
                  <p className="pr-28 text-xs font-bold tracking-[0.08em] text-brand">
                    {p.name.toUpperCase()}
                  </p>
                  {deal ? (
                    <>
                      <p className="mt-2 flex flex-wrap items-center gap-2">
                        <span className="text-2xl font-bold text-ink-muted line-through decoration-danger decoration-[2.5px]">
                          {rupees(p.price)}
                        </span>
                        <SavePill amount={p.price - deal.price} />
                      </p>
                      <p className="mt-1 flex flex-wrap items-end gap-x-1.5">
                        <span className="font-display text-6xl leading-none text-brand-900">
                          {rupees(deal.price)}
                        </span>
                        <span className="pb-1.5 font-semibold text-ink-muted">
                          for the {offerSpan(deal.months)}
                        </span>
                      </p>
                      <p className="mt-2 rounded-lg bg-white/80 px-3 py-1.5 text-sm font-semibold text-accent-700 ring-1 ring-accent/25">
                        Then {rupees(p.price)} / {period(p.durationDays)} · auto-renew, stop any
                        time
                      </p>
                    </>
                  ) : (
                    <p className="mt-2 flex flex-wrap items-end gap-x-1.5">
                      <span className="font-display text-5xl leading-none text-brand-900">
                        {rupees(p.price)}
                      </span>
                      {!free && (
                        <span className="pb-1 font-semibold text-ink-muted">
                          / {period(p.durationDays)}
                        </span>
                      )}
                    </p>
                  )}
                  <p className="mt-1 min-h-[2.5rem] text-sm text-ink-muted">
                    {p.description || 'Owners, agents and builders'}
                  </p>
                  <ul className="mb-6 mt-4 space-y-3 text-[0.95rem]">
                    <Feature>
                      <b>{p.listingLimit}</b> properties live at a time
                    </Feature>
                    <Feature>
                      <b>{p.leadLimit > 0 ? p.leadLimit : 'Unlimited'}</b> leads with number
                    </Feature>
                    {!free && p.featuredListings > 0 && (
                      <Feature>
                        <b>{p.featuredListings}</b> featured listings for {p.featuredDays} days
                      </Feature>
                    )}
                    <Feature>
                      <b>{free ? 'Normal' : (SEARCH_RANKS[p.searchRank] ?? 'Normal')}</b> position
                      on search
                    </Feature>
                    <Feature on={!free && p.partnerBadge}>Premium Partner badge</Feature>
                    <Feature on={!free && p.autoRefreshDays > 0}>
                      {!free && p.autoRefreshDays > 0
                        ? `Auto refresh every ${p.autoRefreshDays} days`
                        : 'Auto refresh'}
                    </Feature>
                    <Feature>Instant lead alert on email</Feature>
                    <Feature>Views and leads per listing</Feature>
                  </ul>
                  {free ? (
                    <span className="btn btn-outline mt-auto w-full cursor-default py-3.5">
                      {sub
                        ? 'On again when your paid plan ends'
                        : 'Your current plan · on by itself'}
                    </span>
                  ) : isActive ? (
                    // The plan they are on: no renew button while it runs; it renews by
                    // itself, and "Renew" shows once the plan has ended.
                    <span className="btn mt-auto w-full cursor-default gap-2 border border-success/30 bg-success-50 py-3.5 font-bold text-success">
                      <span aria-hidden>✓</span> Current plan
                    </span>
                  ) : (
                    <button
                      type="button"
                      className={`btn mt-auto w-full py-3.5 ${highlight || deal ? 'btn-accent' : 'btn-outline'}`}
                      disabled={!data.onlineEnabled || busy !== null}
                      onClick={() =>
                        void buyPlan(p, auto, `Payment received. ${p.name} is now active.`)
                      }
                    >
                      {busy === p.id
                        ? 'Opening…'
                        : deal
                          ? `Get offer · Start for ${rupees(deal.price)}`
                          : !sub && p.id === lastPlanId
                            ? `Renew for ${rupees(p.price)}`
                            : `${sub ? 'Switch' : 'Upgrade'} for ${rupees(p.price)}`}
                    </button>
                  )}
                </article>
              );
            })}

            {plans.length === 0 && (
              <p className="rounded-3xl border border-dashed border-line-strong p-6 text-sm text-ink-muted">
                Plans will show here soon.
              </p>
            )}
          </div>
        )}
        {data && plans.length > 1 && (
          <p className="mt-1 text-center text-xs text-ink-muted sm:hidden">
            Swipe to see all {plans.length} plans
          </p>
        )}
        <p className="mt-4 text-center text-sm text-ink-muted">
          Prices include GST. Secure payment by Razorpay.
        </p>
      </section>

      {usage && (
        <section>
          <SectionTitle title="What you have used" />
          <div className="grid gap-3 sm:grid-cols-3">
            <UsageBar
              label={sub || hasFreePlan ? 'Listings live now' : 'Free listings posted'}
              used={usage.listings.used}
              limit={usage.listings.limit}
              note={
                usage.awaitingPlan > 0 ? (
                  <span className="font-semibold text-warn">
                    {usage.awaitingPlan} waiting for a plan
                  </span>
                ) : (
                  <span className="text-ink-muted">
                    {sub || hasFreePlan
                      ? 'Unlist, sell or rent one to free a place'
                      : 'Deleting a listing does not free a slot'}
                  </span>
                )
              }
            />
            <UsageBar
              label={sub ? 'Leads in this plan' : 'Leads this month'}
              used={usage.leads.used}
              limit={usage.leads.limit}
              note={
                usage.leads.locked > 0 ? (
                  <Link href="/dashboard/leads" className="font-semibold text-accent-700">
                    {usage.leads.locked} leads hidden
                  </Link>
                ) : (
                  <span className="text-ink-muted">All your leads are visible</span>
                )
              }
            />
            <Link
              href="/dashboard/feature"
              className="rounded-2xl border border-accent/40 bg-gradient-to-br from-accent-50 to-white p-4 hover:border-accent"
            >
              <p className="text-sm font-semibold text-ink-muted">Feature a listing</p>
              <p className="mt-1 text-lg font-bold">Show at the top of search</p>
              <p className="mt-2 text-sm font-semibold text-accent-700">
                {data?.featureAddons.map((a) => `${rupees(a.price)} for ${a.label}`).join(' · ')} →
              </p>
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}

export default function PlanAndUsagePage() {
  return (
    <Suspense fallback={<div className="skeleton h-96 rounded-2xl" />}>
      <MyPlan />
    </Suspense>
  );
}
