/**
 * CMS access — set in .env.local / Vercel (never hardcode in source).
 *
 * ALLOWED_CMS_EMAIL  the CMS admin: full access.
 * CMS_AGENT_EMAIL    optional automation login(s), comma-separated: can sign in and
 *                    create/edit/publish, but cannot delete anything.
 */

function normalize(email: string | undefined | null): string {
  return email?.trim().toLowerCase() ?? '';
}

export function getAllowedCmsEmail(): string | null {
  return normalize(process.env.ALLOWED_CMS_EMAIL) || null;
}

function getAgentEmails(): string[] {
  return (process.env.CMS_AGENT_EMAIL ?? '')
    .split(',')
    .map(normalize)
    .filter(Boolean);
}

/** True for automation logins, which may not delete. The admin email always wins. */
export function isCmsAgentEmail(email: string | undefined | null): boolean {
  const value = normalize(email);
  if (!value || value === getAllowedCmsEmail()) return false;
  return getAgentEmails().includes(value);
}

export function isAllowedCmsEmail(email: string | undefined | null): boolean {
  const allowed = getAllowedCmsEmail();
  const value = normalize(email);
  if (!allowed || !value) return false;
  return value === allowed || isCmsAgentEmail(value);
}

export const CMS_DELETE_BLOCKED_MESSAGE =
  'This account is not allowed to delete. Ask the CMS admin.';

export const CMS_ACCESS_DENIED_MESSAGE =
  'This account is not authorized to access the CMS.';

export const CMS_NOT_CONFIGURED_MESSAGE =
  'CMS admin email is not configured. Set ALLOWED_CMS_EMAIL in .env.local.';
