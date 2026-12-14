/** Requests from the Vercel cron, or an operator holding the same secret:
 * `Authorization: Bearer $CRON_SECRET`. */
export function hasCronSecret(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  return Boolean(secret) && request.headers.get("authorization") === `Bearer ${secret}`;
}
