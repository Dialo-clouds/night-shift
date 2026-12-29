import { ConvexError, v } from 'convex/values';
import { mutation, query, type MutationCtx, type QueryCtx } from './_generated/server';
import { decision } from './schema';

/** One person owns this. With no OWNER_ID set, nobody gets in. */
async function requireOwner(ctx: QueryCtx | MutationCtx) {
  const user = await ctx.auth.getUserIdentity();
  const owner = process.env.OWNER_ID;
  if (!user || !owner || user.subject !== owner) throw new ConvexError('This account cannot open Night Shift');
}

export const overview = query({
  args: {},
  handler: async (ctx) => {
    await requireOwner(ctx);
    const sites = await ctx.db.query('sites').take(50);
    const names = new Map(sites.map((s) => [s._id, s.name]));
    const incidents = await ctx.db.query('incidents').order('desc').take(30);
    return {
      sites: await Promise.all(sites.map(async (s) => ({
        id: s._id, name: s.name, url: s.url, repair: s.repair,
        checks: (await ctx.db.query('checks').withIndex('by_site', (q) => q.eq('site', s._id)).order('desc').take(60)).reverse().map(({ at, ms, state, reason }) => ({ at, ms, state, reason })),
      }))),
      incidents: await Promise.all(incidents.map(async (i) => {
        const fix = await ctx.db.query('fixes').withIndex('by_incident', (q) => q.eq('incident', i._id)).unique();
        return {
          id: i._id, site: names.get(i.site) ?? 'Removed site', reason: i.reason, openedAt: i.openedAt, resolvedAt: i.resolvedAt,
          fix: fix && { status: fix.status, cause: fix.cause, diff: fix.diff, digest: fix.digest, decision: fix.decision, branch: fix.branch },
        };
      })),
    };
  },
});

export const decide = mutation({
  args: { incident: v.id('incidents'), digest: v.string(), decision },
  handler: async (ctx, args) => {
    await requireOwner(ctx);
    const fix = await ctx.db.query('fixes').withIndex('by_incident', (q) => q.eq('incident', args.incident)).unique();
    if (!fix || fix.status !== 'fix_ready') throw new ConvexError('There is no fix to decide on');
    if (fix.decision) throw new ConvexError(`This fix was already ${fix.decision}`);
    if (fix.digest !== args.digest) throw new ConvexError('This is not the version you were shown');
    await ctx.db.patch(fix._id, { decision: args.decision });
  },
});

const isToken = (token: string) => /^ExponentPushToken\[[\w-]{10,60}\]$/.test(token);

export const saveDevice = mutation({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    await requireOwner(ctx);
    if (!isToken(token)) throw new ConvexError('This phone sent a strange alert address');
    const known = await ctx.db.query('devices').withIndex('by_token', (q) => q.eq('token', token)).unique();
    if (!known) await ctx.db.insert('devices', { token });
  },
});

/** Called on sign-out, so a phone you hand over stops getting your alerts. */
export const removeDevice = mutation({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    await requireOwner(ctx);
    const known = await ctx.db.query('devices').withIndex('by_token', (q) => q.eq('token', token)).unique();
    if (known) await ctx.db.delete(known._id);
  },
});
