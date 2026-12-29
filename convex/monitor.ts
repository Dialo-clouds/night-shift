import { v } from 'convex/values';
import { internal } from './_generated/api';
import { internalAction, internalMutation, internalQuery } from './_generated/server';
import { checkSite } from '../src/check.ts';
import { step } from '../src/incidents.ts';
import { checkState } from './schema';

const KEEP = 2 * 24 * 60 * 60_000;

export const list = internalQuery({ args: {}, handler: (ctx) => ctx.db.query('sites').take(50) });

export const run = internalAction({
  args: {},
  handler: async (ctx) => {
    const sites = await ctx.runQuery(internal.monitor.list, {});
    const results = await Promise.all(sites.map(async (s) => {
      const { at, ms, state, reason, page } = await checkSite({ id: s.name, url: s.url, contains: s.contains });
      return { site: s._id, at, ms, state, reason, page: page ?? '' };
    }));
    if (results.length) await ctx.runMutation(internal.monitor.record, { results });
  },
});

export const record = internalMutation({
  args: { results: v.array(v.object({ site: v.id('sites'), at: v.number(), ms: v.number(), state: checkState, reason: v.string(), page: v.string() })) },
  handler: async (ctx, { results }) => {
    for (const { page, ...r } of results) {
      const site = await ctx.db.get(r.site);
      if (!site) continue;
      await ctx.db.insert('checks', r);
      const { track, change } = step({ fails: site.fails, passes: site.passes, open: site.open }, r.state);
      await ctx.db.patch(r.site, track);
      if (change === 'opened') {
        await ctx.db.insert('incidents', { site: r.site, reason: r.reason, page, openedAt: r.at, resolvedAt: null });
        await ctx.scheduler.runAfter(0, internal.alerts.send, { title: `${site.name} is down`, body: r.reason });
      }
      if (change === 'resolved') {
        const open = await ctx.db.query('incidents').withIndex('by_site_resolved', (q) => q.eq('site', r.site).eq('resolvedAt', null)).collect();
        for (const i of open) await ctx.db.patch(i._id, { resolvedAt: r.at });
        await ctx.scheduler.runAfter(0, internal.alerts.send, { title: `${site.name} is back up`, body: 'It passed two checks in a row.' });
      }
    }
  },
});

export const tidy = internalMutation({
  args: {},
  handler: async (ctx) => {
    const old = await ctx.db.query('checks').withIndex('by_at', (q) => q.lt('at', Date.now() - KEEP)).take(1000);
    for (const c of old) await ctx.db.delete(c._id);
  },
});

/** Run by hand from the Convex dashboard or command line, never from the internet. */
export const saveSite = internalMutation({
  args: { name: v.string(), url: v.string(), contains: v.string(), repair: v.boolean() },
  handler: async (ctx, args) => {
    if (!args.url.startsWith('https://')) throw new Error('Only https addresses can be watched');
    const site = await ctx.db.query('sites').withIndex('by_name', (q) => q.eq('name', args.name)).unique();
    if (site) await ctx.db.patch(site._id, args);
    else await ctx.db.insert('sites', { ...args, fails: 0, passes: 0, open: false });
  },
});
