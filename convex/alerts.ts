import { v } from 'convex/values';
import { internal } from './_generated/api';
import { internalAction, internalMutation, internalQuery } from './_generated/server';

export const devices = internalQuery({ args: {}, handler: async (ctx) => (await ctx.db.query('devices').take(20)).map((d) => d.token) });

export const forget = internalMutation({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const device = await ctx.db.query('devices').withIndex('by_token', (q) => q.eq('token', token)).unique();
    if (device) await ctx.db.delete(device._id);
  },
});

/** Sends an alert to the owner's phones through Expo's push service. */
export const send = internalAction({
  args: { title: v.string(), body: v.string() },
  handler: async (ctx, { title, body }) => {
    const tokens = await ctx.runQuery(internal.alerts.devices, {});
    if (!tokens.length) return;
    const res = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(tokens.map((to) => ({ to, title, body: body.slice(0, 180), sound: 'default', priority: 'high', channelId: 'default' }))),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`Expo answered ${res.status}`);
    const { data } = await res.json() as { data: { status: string; details?: { error?: string } }[] };
    for (const [i, ticket] of data.entries()) {
      if (ticket.status === 'ok') continue;
      console.error('Alert not delivered:', ticket.details?.error ?? 'unknown');
      if (ticket.details?.error === 'DeviceNotRegistered') await ctx.runMutation(internal.alerts.forget, { token: tokens[i]! });
    }
  },
});
