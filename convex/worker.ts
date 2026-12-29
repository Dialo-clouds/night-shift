import { v } from 'convex/values';
import { internal } from './_generated/api';
import { internalMutation, internalQuery } from './_generated/server';
import { fixStatus } from './schema';

/** What the computer with the code should do next: find a cause, or save approved fixes. */
export const next = internalQuery({
  args: {},
  handler: async (ctx) => {
    const investigate = [];
    for (const i of await ctx.db.query('incidents').withIndex('by_resolved', (q) => q.eq('resolvedAt', null)).take(50)) {
      const site = await ctx.db.get(i.site);
      const fix = await ctx.db.query('fixes').withIndex('by_incident', (q) => q.eq('incident', i._id)).unique();
      if (site?.repair && !fix) investigate.push({ incident: i._id, site: site.name, url: site.url, reason: i.reason, page: i.page });
    }
    const approved = await ctx.db.query('fixes').withIndex('by_decision_branch', (q) => q.eq('decision', 'approved').eq('branch', null)).take(20);
    return { investigate, approved: approved.map((f) => ({ incident: f.incident, digest: f.digest })) };
  },
});

export const saveFix = internalMutation({
  args: { incident: v.string(), status: fixStatus, cause: v.string(), diff: v.string(), digest: v.string() },
  handler: async (ctx, args) => {
    const incident = ctx.db.normalizeId('incidents', args.incident);
    const row = incident && await ctx.db.get(incident);
    if (!incident || !row) return false;
    // The first answer stands. A repeated upload must not swap the change the owner is reading.
    const existing = await ctx.db.query('fixes').withIndex('by_incident', (q) => q.eq('incident', incident)).unique();
    if (existing) return existing.digest === args.digest;
    await ctx.db.insert('fixes', { ...args, incident, at: Date.now(), decision: null, branch: null });
    const site = await ctx.db.get(row.site);
    const title = args.status === 'fix_ready' ? 'A fix is ready for you' : 'Night Shift needs your help';
    await ctx.scheduler.runAfter(0, internal.alerts.send, { title, body: `${site?.name ?? 'Your site'}: ${args.cause}` });
    return true;
  },
});

export const saveBranch = internalMutation({
  args: { incident: v.string(), branch: v.string() },
  handler: async (ctx, args) => {
    const incident = ctx.db.normalizeId('incidents', args.incident);
    const fix = incident && await ctx.db.query('fixes').withIndex('by_incident', (q) => q.eq('incident', incident)).unique();
    if (!fix || fix.decision !== 'approved' || (fix.branch && fix.branch !== args.branch)) return false;
    await ctx.db.patch(fix._id, { branch: args.branch });
    return true;
  },
});
