import { McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import * as z from 'zod/v4';
import type { Engine } from './engine.ts';

type State = ReturnType<Engine['view']>;

const time = (at: number) => new Date(at).toISOString();
const STAGE = { fix_ready: 'a fix is ready', not_code: 'not a code problem', gave_up: 'the AI could not find the cause' };

export function statusText(state: State): string {
  const lines = state.sites.map((s) => {
    const last = s.checks.at(-1);
    if (!last) return `- ${s.id}: not checked yet`;
    const state = { up: 'UP', down: 'DOWN', unknown: 'UNKNOWN, because Night Shift has no internet connection' }[last.state];
    return `- ${s.id} (${s.url}): ${state}${last.state === 'down' ? `. ${last.reason}` : ''}. Last checked ${time(last.at)}. ${s.checks.filter((c) => c.state === 'up').length} of the last ${s.checks.length} checks passed.`;
  });
  const waiting = state.incidents.filter((i) => i.fix?.status === 'fix_ready' && !i.fix.decision);
  if (waiting.length) lines.push('', `Waiting for the owner's approval: incident ${waiting.map((i) => i.id).join(', ')}.`);
  return lines.join('\n') || 'No sites are being watched.';
}

export function incidentsText(state: State, openOnly: boolean): string {
  const list = state.incidents.filter((i) => !openOnly || i.resolvedAt === null);
  if (!list.length) return openOnly ? 'Nothing is broken right now.' : 'No incidents recorded.';
  return list.map((i) => {
    const stage = i.fix ? i.fix.decision ? `the owner ${i.fix.decision} the fix` : STAGE[i.fix.status]
      : state.working === i.id ? 'the AI is looking for the cause' : i.repair ? 'not investigated yet' : 'AI repair is off for this site';
    return `- Incident ${i.id}, ${i.site}: ${i.reason}. Started ${time(i.openedAt)}. ${i.resolvedAt ? `Working again since ${time(i.resolvedAt)}` : 'Still broken'}. Repair: ${stage}.`;
  }).join('\n');
}

export function fixText(state: State, id: number): string {
  const incident = state.incidents.find((i) => i.id === id);
  if (!incident) throw new Error(`There is no recent incident ${id}`);
  if (!incident.fix) return `Incident ${id} has not been investigated yet.`;
  const { cause, status, diff, decision, branch } = incident.fix;
  const parts = [`Result: ${STAGE[status]}`, `Cause, as written by the repair AI: ${cause}`];
  if (diff) parts.push(`Change:\n${diff}`);
  if (decision) parts.push(`Decision: ${decision}${branch ? `. Saved on branch ${branch}. That does not mean it is live` : ''}.`);
  else if (diff) parts.push('Decision: waiting. Only the owner can approve or reject it, in the Night Shift dashboard.');
  return parts.join('\n\n');
}

// Read-only on purpose. A chat can be tricked by text it reads, so it must never be able to approve a fix.
export function connector(base: string): McpServer {
  const server = new McpServer({ name: 'night-shift', version: '0.1.0' });
  const answer = async (write: (state: State) => string) => {
    try {
      const res = await fetch(`${base}/api/state`, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) throw new Error(`Night Shift answered ${res.status}`);
      return { content: [{ type: 'text' as const, text: write(await res.json() as State) }] };
    } catch (error) {
      const text = error instanceof TypeError || (error as Error).name === 'TimeoutError' ? 'Night Shift is not running, so the state of the sites is unknown.' : (error as Error).message;
      return { isError: true, content: [{ type: 'text' as const, text }] };
    }
  };
  const annotations = { readOnlyHint: true, openWorldHint: false };

  server.registerTool('get_site_status', {
    title: 'Site status', annotations, inputSchema: z.object({}),
    description: 'Says which of the watched websites are up or down right now, and whether a fix is waiting for approval.',
  }, () => answer(statusText));
  server.registerTool('list_incidents', {
    title: 'Incidents', annotations,
    description: 'Lists recent times a watched website broke, newest first, and how far the repair has got.',
    inputSchema: z.object({ open_only: z.boolean().default(false).describe('Only incidents that are still broken') }),
  }, ({ open_only }) => answer((s) => incidentsText(s, open_only)));
  server.registerTool('get_fix', {
    title: 'Proposed fix', annotations,
    description: 'Shows the cause and the exact code change for one incident. It cannot approve or apply the change.',
    inputSchema: z.object({ incident_id: z.number().int().positive().describe('Number from list_incidents') }),
  }, ({ incident_id }) => answer((s) => fixText(s, incident_id)));
  return server;
}

if (import.meta.main) {
  const port = Number(process.env.NIGHT_SHIFT_PORT ?? 4600);
  await connector(`http://127.0.0.1:${port}`).connect(new StdioServerTransport());
}
