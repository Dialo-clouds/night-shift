// "repo" switches on AI repair for a site: its code is then sent to the AI provider.
export type Site = { id: string; url: string; contains: string; repo?: string };
export type Result = { site: string; at: number; ms: number; state: 'up' | 'down' | 'unknown'; reason: string; page?: string };
type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

const TIMEOUT = 20_000;
// If neither of these answers, the fault is our own connection, not the site.
const CONTROLS = ['https://www.gstatic.com/generate_204', 'https://1.1.1.1/cdn-cgi/trace'];

export async function online(fetcher: Fetch = fetch): Promise<boolean> {
  const tries = CONTROLS.map(async (url) => {
    const res = await fetcher(url, { signal: AbortSignal.timeout(TIMEOUT) });
    if (!res.ok) throw new Error('control failed');
  });
  return Promise.any(tries).then(() => true, () => false);
}

function explain(error: unknown): string {
  if (!(error instanceof Error)) return 'Could not connect';
  if (error.name === 'TimeoutError') return `No answer within ${TIMEOUT / 1000} seconds`;
  const code = (error.cause as { code?: string } | undefined)?.code;
  return code ? `Could not connect (${code})` : 'Could not connect';
}

export async function checkSite(site: Site, fetcher: Fetch = fetch, now = Date.now): Promise<Result> {
  const at = now();
  const done = (state: Result['state'], reason: string): Result => ({ site: site.id, at, ms: now() - at, state, reason });
  try {
    const res = await fetcher(site.url, { signal: AbortSignal.timeout(TIMEOUT), headers: { 'cache-control': 'no-cache' } });
    const body = await res.text();
    const page = body.slice(0, 1500);
    if (!res.ok) return { ...done('down', `Answered with status ${res.status}`), page };
    if (site.contains && !body.includes(site.contains)) return { ...done('down', `Page loaded, but "${site.contains}" is missing`), page };
    return done('up', '');
  } catch (error) {
    if (!(await online(fetcher))) return done('unknown', 'Our own connection is down');
    return done('down', explain(error));
  }
}
