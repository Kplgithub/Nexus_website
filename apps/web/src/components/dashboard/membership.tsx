'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  PLAN_OFFER_MAX_PLAN_DAYS,
  type AutopayCheckout,
  type CheckoutOrder,
  type MyAutopay,
  type MyPlanOffer,
  type MySubscription,
  type Payment,
  type Plan,
} from '@nexus/shared';
import { errMsg } from '@/components/admin/useApi';
import { apiFetch } from '@/lib/client-api';

type RazorpayResponse = {
  razorpay_order_id?: string;
  razorpay_subscription_id?: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
};
type RazorpayCtor = new (o: Record<string, unknown>) => {
  open: () => void;
  on: (e: string, cb: () => void) => void;
};

/** ₹599, or "Free" for a ₹0 plan. */
export const rupees = (n: number) => (n === 0 ? 'Free' : `₹${n.toLocaleString('en-IN')}`);
export const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

const CHECKOUT_JS = 'https://checkout.razorpay.com/v1/checkout.js';
let checkoutLoading: Promise<RazorpayCtor> | null = null;

/** Loads Razorpay's checkout script once; a failed load can be tried again. */
function loadCheckout(): Promise<RazorpayCtor> {
  const w = window as unknown as { Razorpay?: RazorpayCtor };
  if (w.Razorpay) return Promise.resolve(w.Razorpay);
  if (checkoutLoading) return checkoutLoading;
  checkoutLoading = new Promise<RazorpayCtor>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = CHECKOUT_JS;
    s.async = true;
    s.onload = () =>
      w.Razorpay ? resolve(w.Razorpay) : reject(new Error('Payment window did not load'));
    s.onerror = () => {
      s.remove();
      reject(new Error('Payment window did not load. Check your internet and try again.'));
    };
    document.body.appendChild(s);
  }).catch((err: unknown) => {
    checkoutLoading = null;
    throw err;
  });
  return checkoutLoading;
}

/**
 * Fetches the payment window ahead of the click (script + a warm connection to Razorpay),
 * so tapping a price opens it at once instead of downloading it first.
 */
function preloadCheckout() {
  for (const href of ['https://checkout.razorpay.com', 'https://api.razorpay.com']) {
    if (document.querySelector(`link[rel="preconnect"][href="${href}"]`)) continue;
    const l = document.createElement('link');
    l.rel = 'preconnect';
    l.href = href;
    l.crossOrigin = 'anonymous';
    document.head.appendChild(l);
  }
  loadCheckout().catch(() => {
    // Tried again on the click, which shows the error if it still fails.
  });
}

/** Plans shorter than a week cannot auto-renew (Razorpay needs 7 days or more). */
export const canAutoRenew = (p: Pick<Plan, 'price' | 'durationDays'>) =>
  p.price > 0 && p.durationDays >= 7;

/** "first month" or "first 3 months". */
export const offerSpan = (months: number) =>
  months > 1 ? `first ${months} months` : 'first month';

/**
 * The first-month offer for this plan, when the user can take it: monthly plans only,
 * with auto-renew, and only if it is cheaper than the plan. Same rule as the server.
 */
export function offerFor(
  offer: MyPlanOffer | undefined,
  plan: Pick<Plan, 'price' | 'durationDays'> & { offerOn?: boolean },
  autoRenew: boolean,
) {
  if (!offer || !autoRenew || !canAutoRenew(plan) || plan.offerOn === false) return null;
  if (plan.durationDays > PLAN_OFFER_MAX_PLAN_DAYS || offer.price >= plan.price) return null;
  return offer;
}

/**
 * Opens Razorpay for a plan or a featured listing and verifies the payment afterwards.
 * `buyPlan` with auto-renew opens it on a subscription: a card is saved as a mandate and
 * UPI becomes UPI Autopay. One-time payments offer to save the card for next time.
 * `preload` fetches the payment window as soon as the page (or popup) shows.
 */
export function useCheckout(onPaid: () => void, preload = false) {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (preload) preloadCheckout();
  }, [preload]);

  async function open(
    key: string,
    start: () => Promise<{ options: Record<string, unknown> }>,
    verify: (r: RazorpayResponse) => Promise<string | null>,
    done: string,
  ) {
    setBusy(key);
    setMsg(null);
    try {
      const [{ options }, Razorpay] = await Promise.all([start(), loadCheckout()]);
      const rzp = new Razorpay({
        ...options,
        name: 'NEXUS Estate',
        theme: { color: '#1E40AF' },
        modal: { ondismiss: () => setBusy(null) },
        handler: async (r: RazorpayResponse) => {
          try {
            const note = await verify(r);
            setMsg({ ok: true, text: note ?? done });
            onPaid();
          } catch (err) {
            setMsg({
              ok: false,
              text: `${errMsg(err)} If money was taken, it will be checked and switched on for you.`,
            });
          } finally {
            setBusy(null);
          }
        },
      });
      rzp.on('payment.failed', () => {
        setMsg({
          ok: false,
          text: 'Payment did not go through. No money was taken. Please try again.',
        });
        setBusy(null);
      });
      rzp.open();
    } catch (err) {
      setMsg({ ok: false, text: errMsg(err) });
      setBusy(null);
    }
  }

  /** One-time payment on a Razorpay order. */
  function pay(key: string, path: string, body: object | undefined, done: string) {
    return open(
      key,
      async () => {
        const { data: order } = await apiFetch<CheckoutOrder>(path, { method: 'POST', body });
        return {
          options: {
            key: order.keyId,
            order_id: order.orderId,
            amount: order.amount,
            currency: order.currency,
            description: order.planName,
            prefill: order.prefill,
            // Shows the user's saved cards and offers to save a new one.
            ...(order.customerId ? { customer_id: order.customerId, save: 1 } : {}),
          },
        };
      },
      async (r) => {
        await apiFetch('/me/payments/verify', {
          method: 'POST',
          body: {
            orderId: r.razorpay_order_id,
            paymentId: r.razorpay_payment_id,
            signature: r.razorpay_signature,
          },
        });
        return null;
      },
      done,
    );
  }

  /** Buys a plan: with auto-renew (card mandate / UPI Autopay) or as a one-time payment. */
  function buyPlan(
    plan: Pick<Plan, 'id' | 'name' | 'price' | 'durationDays'>,
    autoRenew: boolean,
    done: string,
  ) {
    if (!autoRenew || !canAutoRenew(plan))
      return pay(plan.id, `/me/plans/${plan.id}/checkout`, undefined, done);
    let offer: AutopayCheckout['offer'] = null;
    return open(
      plan.id,
      async () => {
        const { data: sub } = await apiFetch<AutopayCheckout>(`/me/plans/${plan.id}/autopay`, {
          method: 'POST',
        });
        offer = sub.offer ?? null;
        return {
          options: {
            key: sub.keyId,
            subscription_id: sub.subscriptionId,
            description: offer
              ? `${sub.planName} · ${rupees(offer.price)} for ${offer.days} days, then ${rupees(offer.planPrice)} auto-renew`
              : `${sub.planName} · auto-renew`,
            prefill: sub.prefill,
          },
        };
      },
      async (r) => {
        const { data } = await apiFetch<{ autopay: MyAutopay; pending: boolean }>(
          '/me/autopay/verify',
          {
            method: 'POST',
            body: {
              subscriptionId: r.razorpay_subscription_id,
              paymentId: r.razorpay_payment_id,
              signature: r.razorpay_signature,
            },
          },
        );
        const o = offer as AutopayCheckout['offer'];
        if (o)
          return data.pending
            ? `${rupees(o.price)} received. Your plan switches on in a minute or two.`
            : `${rupees(o.price)} received. ${plan.name} is on for ${o.days} days. After that ${rupees(o.planPrice)} is taken by auto-renew; turn it off any time.`;
        return data.pending
          ? 'Payment received. Your plan switches on in a minute or two.'
          : `${done} Auto-renew is on.`;
      },
      done,
    );
  }

  return { pay, buyPlan, busy, msg };
}

/**
 * Plans are always bought with auto-renew (card mandate or UPI Autopay): no tick to choose.
 * This box just tells the buyer how it works, with the first-month offer when they can take it.
 */
export function AutoRenewNote({
  className = '',
  offer,
  planPrice,
}: {
  className?: string;
  /** The first-month offer the user can take. */
  offer?: MyPlanOffer;
  /** Price of the plan the offer is shown for (struck through, savings). */
  planPrice?: number;
}) {
  if (offer && planPrice)
    return <OfferBanner offer={offer} planPrice={planPrice} className={className} />;
  return (
    <div
      className={`flex items-start gap-3 rounded-2xl border border-line bg-white p-4 ${className}`}
    >
      <span
        aria-hidden
        className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand text-xs font-bold text-white"
      >
        ↻
      </span>
      <span className="text-sm">
        <b className="block text-[15px] text-brand-900">
          Plan renews by itself with card or UPI Autopay
        </b>
        <span className="text-ink-muted">
          Your card is saved securely by Razorpay, or UPI Autopay is set up with one UPI PIN. You
          get a message before each payment. You can turn auto-renew off any time from Plan &amp;
          usage.
        </span>
      </span>
    </div>
  );
}

/** "Save ₹598" pill. */
export function SavePill({ amount, className = '' }: { amount: number; className?: string }) {
  if (amount <= 0) return null;
  return (
    <span
      className={`inline-flex items-center rounded-full bg-success px-2.5 py-0.5 text-xs font-extrabold text-white ${className}`}
    >
      Save {rupees(amount)}
    </span>
  );
}

/** Big first-month offer banner shown above the plans. */
export function OfferBanner({
  offer,
  planPrice,
  className = '',
}: {
  offer: NonNullable<MyPlanOffer>;
  planPrice: number;
  className?: string;
}) {
  const span = offerSpan(offer.months);
  const after = offer.months > 1 ? `${offer.months} months` : '1 month';
  return (
    <div
      className={`relative overflow-hidden rounded-2xl bg-gradient-to-br from-brand-900 via-brand to-[#2f5fd8] p-5 text-white shadow-[0_12px_30px_rgba(30,64,175,0.25)] sm:p-6 ${className}`}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full bg-white/10"
      />
      <span
        aria-hidden
        className="pointer-events-none absolute -bottom-16 right-16 h-32 w-32 rounded-full bg-accent/30"
      />
      <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-6">
        <div className="min-w-0 sm:flex-1">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-gradient-to-r from-accent to-orange-400 px-3 py-1 text-[11px] font-extrabold uppercase tracking-[0.1em]">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden>
              <path d="M21.4 11.6 12.4 2.6A2 2 0 0 0 11 2H4a2 2 0 0 0-2 2v7c0 .5.2 1 .6 1.4l9 9a2 2 0 0 0 2.8 0l7-7a2 2 0 0 0 0-2.8ZM6.5 8A1.5 1.5 0 1 1 6.5 5a1.5 1.5 0 0 1 0 3Z" />
            </svg>
            Limited offer · new members
          </span>
          <p className="mt-2.5 text-[1.45rem] font-extrabold leading-tight sm:text-[1.75rem]">
            Your {span} for just {rupees(offer.price)}
          </p>
          <p className="mt-1 text-sm text-white/80">
            Then {rupees(planPrice)}/month by auto-renew after {after}. Card or UPI Autopay, turn it
            off any time.
          </p>
        </div>
        <div className="flex shrink-0 items-end gap-3">
          <span className="pb-1 text-xl font-bold text-white/60 line-through decoration-accent decoration-[3px]">
            {rupees(planPrice)}
          </span>
          <span className="font-display text-[3.2rem] leading-none">{rupees(offer.price)}</span>
          <SavePill amount={planPrice - offer.price} className="mb-1.5" />
        </div>
      </div>
    </div>
  );
}

const methodText = (a: NonNullable<MyAutopay>) =>
  a.method === 'upi'
    ? `UPI Autopay · ${a.methodLabel ?? 'UPI'}`
    : a.method === 'card'
      ? `Saved card · ${a.methodLabel ?? 'Card'}`
      : 'Card or UPI';

/** Auto-renew status on Plan & usage, with the button to turn it off. */
export function AutopayBox({ autopay, onChange }: { autopay: MyAutopay; onChange: () => void }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!autopay) return null;
  const a = autopay;
  const halted = a.status === 'halted';
  const pending = a.status === 'pending';
  const tone = halted
    ? 'border-danger/30 bg-danger-50'
    : pending
      ? 'border-accent/40 bg-accent-50'
      : 'border-brand/25 bg-brand-50';

  async function turnOff() {
    setBusy(true);
    setErr(null);
    try {
      await apiFetch('/me/autopay/cancel', { method: 'POST' });
      onChange();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
      setAsking(false);
    }
  }

  return (
    <div className={`rounded-2xl border p-4 sm:p-5 ${tone}`}>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-bold uppercase tracking-[0.08em] text-ink-muted">
            Auto-renew
          </p>
          <p className="text-lg font-bold leading-tight text-brand-900 sm:text-xl">
            {halted ? 'Stopped by the bank' : pending ? 'Payment did not go through' : 'On'}
            <span className="font-semibold text-ink-soft"> · {methodText(a)}</span>
          </p>
          <p
            className={`mt-0.5 text-sm font-semibold ${halted ? 'text-danger' : pending ? 'text-accent-700' : 'text-ink-soft'}`}
          >
            {halted
              ? 'The bank could not take the payment after several tries. Renew below to keep your plan.'
              : pending
                ? 'The bank will try again. Your plan stays on for 3 more days.'
                : a.nextChargeAt
                  ? `Next ${rupees(a.amount)} for ${a.planName} around ${longDate(a.nextChargeAt)}`
                  : `${rupees(a.amount)} for ${a.planName}, taken when your plan ends`}
          </p>
        </div>
        {asking ? (
          <div className="flex w-full gap-2 sm:w-auto">
            <button
              type="button"
              className="btn btn-outline flex-1 sm:flex-none"
              disabled={busy}
              onClick={() => setAsking(false)}
            >
              Keep it on
            </button>
            <button
              type="button"
              className="btn flex-1 bg-danger text-white hover:bg-danger/90 sm:flex-none"
              disabled={busy}
              onClick={() => void turnOff()}
            >
              {busy ? 'Turning off…' : 'Yes, turn off'}
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="btn btn-outline w-full sm:w-auto"
            onClick={() => setAsking(true)}
          >
            Turn off auto-renew
          </button>
        )}
      </div>
      {asking && (
        <p className="mt-3 text-sm text-ink-soft">
          No more automatic payments. The days you have paid for stay.
        </p>
      )}
      {err && <p className="mt-3 text-sm text-danger">{err}</p>}
    </div>
  );
}

export function PayMessage({ msg }: { msg: { ok: boolean; text: string } | null }) {
  if (!msg) return null;
  return (
    <p
      role="status"
      className={`rounded-xl p-3 text-sm ${msg.ok ? 'bg-success-50 text-success' : 'bg-danger-50 text-danger'}`}
    >
      {msg.text}
    </p>
  );
}

const TABS = [
  { href: '/dashboard/plans', label: 'Plan & usage' },
  { href: '/dashboard/feature', label: 'Feature a listing' },
  { href: '/dashboard/payments', label: 'Payments' },
];

/** Page title plus the three Membership tabs. */
export function MembershipHeader({ title, text }: { title: string; text?: string }) {
  const path = usePathname();
  return (
    <header className="mb-5">
      <p className="text-[13px] text-ink-muted">Membership</p>
      <h1 className="text-[1.8rem] leading-tight sm:text-[2.1rem]">{title}</h1>
      {text && <p className="mt-1 text-sm text-ink-muted sm:text-[15px]">{text}</p>}
      <nav aria-label="Membership" className="mt-4 flex gap-2 overflow-x-auto">
        {TABS.map((t) => {
          const on = path.startsWith(t.href);
          return (
            <Link
              key={t.href}
              href={t.href}
              aria-current={on ? 'page' : undefined}
              className={`shrink-0 rounded-[11px] px-4 py-2 text-[13.5px] font-bold ${
                on
                  ? 'bg-brand-900 text-white'
                  : 'border border-[#e6eaf2] bg-white text-ink-soft hover:border-brand/40'
              }`}
            >
              {t.label}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}

const DAY_MS = 86_400_000;
/** Days left before a plan ends, shown as soon as 7 or fewer remain. */
export const RENEW_WARN_DAYS = 7;

/**
 * When the user's paid plan time runs out, counting a renewal paid early (it starts when the
 * current plan ends). `ended` is set when they had a plan and it is over.
 */
export function planValidity(sub: MySubscription, payments: Payment[], now = Date.now()) {
  const ends = payments
    .filter((p) => p.kind !== 'featured' && p.status === 'paid' && p.endsAt)
    .map((p) => new Date(p.endsAt!).getTime());
  const last = ends.length ? Math.max(...ends) : null;
  if (sub) {
    const till = Math.max(last ?? 0, new Date(sub.endsAt).getTime());
    return { till, daysLeft: Math.max(0, Math.ceil((till - now) / DAY_MS)), ended: false };
  }
  if (last && last <= now) return { till: last, daysLeft: 0, ended: true };
  return null;
}

/** The "Valid till" box on Plan & usage: green while active, orange near the end, red after. */
export function PlanValidity({
  sub,
  payments,
  onRenew,
  busy,
  autoRenews = false,
}: {
  sub: MySubscription;
  payments: Payment[];
  onRenew?: () => void;
  busy?: boolean;
  /** Auto-renew is on: no "renew now" nudge near the end. */
  autoRenews?: boolean;
}) {
  const v = planValidity(sub, payments);
  if (!v) return null;
  const soon = !v.ended && !autoRenews && v.daysLeft <= RENEW_WARN_DAYS;
  const tone = v.ended
    ? 'border-danger/30 bg-danger-50'
    : soon
      ? 'border-accent/40 bg-accent-50'
      : 'border-success/30 bg-success-50';
  const dateText = longDate(new Date(v.till).toISOString());
  return (
    <div
      className={`flex flex-wrap items-center gap-x-6 gap-y-3 rounded-2xl border p-4 sm:p-5 ${tone}`}
    >
      <div className="min-w-0 flex-1">
        <p className="text-[12px] font-bold uppercase tracking-[0.08em] text-ink-muted">
          {v.ended ? 'Plan ended' : 'Valid till'}
        </p>
        <p className="text-2xl font-bold leading-tight text-brand-900 sm:text-[1.7rem]">
          {dateText}
        </p>
        <p
          className={`mt-0.5 text-sm font-semibold ${v.ended ? 'text-danger' : soon ? 'text-accent-700' : 'text-success'}`}
        >
          {v.ended
            ? 'Renew to get your Premium benefits back.'
            : v.daysLeft === 0
              ? 'Ends today'
              : `${v.daysLeft} ${v.daysLeft === 1 ? 'day' : 'days'} left${soon ? ' · renew so your listings stay live' : autoRenews ? ' · renews by itself' : ''}`}
        </p>
      </div>
      {(soon || v.ended) && onRenew && (
        <button
          type="button"
          className="btn btn-accent w-full sm:w-auto"
          disabled={busy}
          onClick={onRenew}
        >
          {busy ? 'Opening…' : v.ended ? 'Renew plan' : 'Renew now'}
        </button>
      )}
    </div>
  );
}
