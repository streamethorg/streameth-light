import "server-only";
import { resendGet, resendPatch } from "./email";
import { subscriberStats } from "./digest";

/** The editor's numbers: subscriber counts, and Resend's last event for
 * every email it sent (confirmations, issues, sign-in codes) in the past
 * 60 days, grouped by subject. Addresses are masked. */

const WINDOW_MS = 60 * 24 * 60 * 60 * 1000;
const MAX_PAGES = 20;

interface ResendEmail {
  id: string;
  to: string[];
  subject: string;
  created_at: string;
  last_event: string;
}

interface ResendDomain {
  records: { record: string; type: string; name: string; status: string; value: string }[];
  open_tracking?: boolean;
  click_tracking?: boolean;
}

function mask(address: string): string {
  const [user, domain] = address.split("@");
  return `${user.slice(0, 2)}***@${domain ?? ""}`;
}

/** Sign-in codes go through Resend too; they're not newsletter mail. */
function isNewsletter(subject: string): boolean {
  return !/sign[- ]?in|code/i.test(subject);
}

export async function digestReport() {
  const subscribers = await subscriberStats();

  const since = Date.now() - WINDOW_MS;
  const emails: ResendEmail[] = [];
  let listError: string | null = null;
  let after = "";
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await resendGet<{ data: ResendEmail[]; has_more?: boolean }>(
      `/emails?limit=100${after ? `&after=${after}` : ""}`
    );
    if (!res.ok) {
      listError = `${res.status}: ${res.error}`;
      break;
    }
    const batch: ResendEmail[] = res.data.data ?? [];
    emails.push(...batch);
    const oldest: ResendEmail | undefined = batch.at(-1);
    if (!res.data.has_more || !oldest || Date.parse(oldest.created_at) < since) break;
    after = oldest.id;
  }

  const recent = emails.filter((e) => Date.parse(e.created_at) >= since && isNewsletter(e.subject));
  const bySubject: Record<string, Record<string, number>> = {};
  for (const e of recent) {
    const key = e.subject.replace(/^\[Test\] /, "[Test] ");
    bySubject[key] ??= {};
    bySubject[key][e.last_event] = (bySubject[key][e.last_event] ?? 0) + 1;
  }

  const domains = await resendGet<{ data: { id: string; name: string; status: string; region?: string }[] }>("/domains");
  const fromDomain = (process.env.DIGEST_FROM ?? "").match(/@([^>\s]+)/)?.[1] ?? null;
  const fromDomainId = domains.ok ? domains.data.data.find((d) => d.name === fromDomain)?.id : undefined;
  const detail = fromDomainId ? await resendGet<ResendDomain>(`/domains/${fromDomainId}`) : null;

  return {
    subscribers,
    resend: {
      error: listError,
      emails: recent.length,
      bySubject,
      recent: recent.map((e) => ({ to: e.to.map(mask), subject: e.subject, at: e.created_at, lastEvent: e.last_event })),
    },
    sending: {
      fromDomain,
      domains: domains.ok ? domains.data.data.map((d) => ({ name: d.name, status: d.status, region: d.region })) : null,
      domainsError: domains.ok ? null : `${domains.status}: ${domains.error}`,
      // Which DNS records Resend checks for the sending domain, and their state.
      fromDomainRecords: detail?.ok
        ? detail.data.records.map((r) => ({ record: r.record, type: r.type, name: r.name, status: r.status, value: r.value }))
        : null,
      tracking: detail?.ok ? { opens: detail.data.open_tracking ?? null, clicks: detail.data.click_tracking ?? null } : null,
    },
  };
}

/** Turns Resend's open tracking on for the sending domain, so the report
 * can count opens. Click tracking stays off: it rewrites every link. */
export async function enableOpenTracking(): Promise<{ ok: boolean; error: string | null }> {
  const fromDomain = (process.env.DIGEST_FROM ?? "").match(/@([^>\s]+)/)?.[1];
  const domains = await resendGet<{ data: { id: string; name: string }[] }>("/domains");
  if (!domains.ok) return { ok: false, error: `${domains.status}: ${domains.error}` };
  const id = domains.data.data.find((d) => d.name === fromDomain)?.id;
  if (!id) return { ok: false, error: `No Resend domain for ${fromDomain ?? "DIGEST_FROM"}` };
  const res = await resendPatch(`/domains/${id}`, { open_tracking: true });
  return { ok: res.ok, error: res.error };
}
