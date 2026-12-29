import { httpRouter } from 'convex/server';
import { internal } from './_generated/api';
import { httpAction, type ActionCtx } from './_generated/server';

const http = httpRouter();
const MAX_BODY = 200_000;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const hash = async (text: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
/** Compares hashes byte by byte to the end, so the time taken gives nothing away. */
async function same(a: string, b: string) {
  const [x, y] = await Promise.all([hash(a), hash(b)]);
  return x.reduce((diff, byte, i) => diff | (byte ^ y[i]!), 0) === 0;
}

/** Only the computer with the code uses these. It can report a fix, but there is no door here for approving one. */
function door(path: string, handler: (ctx: ActionCtx, body: Record<string, unknown>) => Promise<Response>) {
  http.route({
    path, method: 'POST',
    handler: httpAction(async (ctx, request) => {
      const secret = process.env.WORKER_SECRET ?? '';
      if (secret.length < 32) return json({ error: 'Not set up' }, 503);
      if (!(await same(request.headers.get('authorization') ?? '', `Bearer ${secret}`))) return json({ error: 'Not allowed' }, 401);
      const raw = await request.text();
      if (raw.length > MAX_BODY) return json({ error: 'Too large' }, 413);
      try {
        return await handler(ctx, JSON.parse(raw) as Record<string, unknown>);
      } catch {
        return json({ error: 'Bad request' }, 400);
      }
    }),
  });
}

door('/worker/next', async (ctx) => json(await ctx.runQuery(internal.worker.next, {})));
door('/worker/fix', async (ctx, b) => {
  const { incident, status, cause, diff, digest } = b as Parameters<typeof JSON.stringify>[0];
  return await ctx.runMutation(internal.worker.saveFix, { incident, status, cause, diff, digest }) ? json({ ok: true }) : json({ error: 'Refused' }, 409);
});
door('/worker/branch', async (ctx, b) => {
  const { incident, branch } = b as Parameters<typeof JSON.stringify>[0];
  return await ctx.runMutation(internal.worker.saveBranch, { incident, branch }) ? json({ ok: true }) : json({ error: 'Refused' }, 409);
});
export default http;
