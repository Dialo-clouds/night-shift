import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';

export const checkState = v.union(v.literal('up'), v.literal('down'), v.literal('unknown'));
export const fixStatus = v.union(v.literal('fix_ready'), v.literal('not_code'), v.literal('gave_up'));
export const decision = v.union(v.literal('approved'), v.literal('rejected'));

export default defineSchema({
  sites: defineTable({
    name: v.string(), url: v.string(), contains: v.string(), repair: v.boolean(),
    fails: v.number(), passes: v.number(), open: v.boolean(),
  }).index('by_name', ['name']),

  checks: defineTable({ site: v.id('sites'), at: v.number(), ms: v.number(), state: checkState, reason: v.string() })
    .index('by_site', ['site', 'at']).index('by_at', ['at']),

  incidents: defineTable({
    site: v.id('sites'), reason: v.string(), page: v.string(), openedAt: v.number(), resolvedAt: v.union(v.number(), v.null()),
  }).index('by_site_resolved', ['site', 'resolvedAt']).index('by_resolved', ['resolvedAt']),

  /** The owner's phones, for alerts. */
  devices: defineTable({ token: v.string() }).index('by_token', ['token']),

  /** The change itself for reading. The full files stay on the computer that holds the code. */
  fixes: defineTable({
    incident: v.id('incidents'), status: fixStatus, cause: v.string(), diff: v.string(), digest: v.string(), at: v.number(),
    decision: v.union(decision, v.null()), branch: v.union(v.string(), v.null()),
  }).index('by_incident', ['incident']).index('by_decision_branch', ['decision', 'branch']),
});
