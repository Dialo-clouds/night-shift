const $ = (id) => document.getElementById(id);
// Text only, never HTML: pages and AI answers are not trusted.
function el(tag, cls, text, ...kids) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  node.append(...kids);
  return node;
}
const when = (at) => new Date(at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const LABEL = { up: '✓ Up', down: '✕ Down', unknown: '? No connection' };
let shown = '';

function siteCard(site) {
  const last = site.checks.at(-1);
  const state = last?.state ?? 'unknown';
  const good = site.checks.filter((c) => c.state === 'up').length;
  const strip = el('div', 'strip');
  strip.setAttribute('role', 'img');
  strip.setAttribute('aria-label', `${good} of the last ${site.checks.length} checks passed`);
  for (const c of site.checks) { const bar = el('i', c.state); bar.title = `${when(c.at)}: ${c.reason || `${c.ms} ms`}`; strip.append(bar); }
  return el('article', 'card', '',
    el('div', 'row', '', el('h3', '', site.id), el('strong', state, last ? LABEL[state] : 'Not checked yet')),
    el('p', 'soft', last?.reason || (last ? `Answered in ${last.ms} ms` : '')), strip,
    el('p', 'soft', `${good} of the last ${site.checks.length} checks passed. AI repair is ${site.repair ? 'on' : 'off'}.`));
}

function diffView(diff) {
  const pre = el('pre'); pre.tabIndex = 0; pre.setAttribute('aria-label', 'The change');
  for (const line of diff.split('\n').filter((l) => l && !/^(diff|index|---|\\ )/.test(l))) {
    pre.append(line.startsWith('+++') ? el('span', 'soft', line.slice(4).replace(/^b\//, '')) : el('span', { '+': 'add', '-': 'cut', '@': 'soft' }[line[0]] ?? '', line));
  }
  return pre;
}

function incidentCard(incident, working, ai) {
  const { fix } = incident;
  const waiting = fix?.status === 'fix_ready' && !fix.decision;
  const card = el('article', `card${waiting ? ' waiting' : ''}`, '',
    el('div', 'row', '', el('h3', '', incident.site), el('strong', incident.resolvedAt ? 'up' : 'down', incident.resolvedAt ? '✓ Fixed' : '✕ Still broken')),
    el('p', '', incident.reason),
    el('p', 'soft', `Started ${when(incident.openedAt)}${incident.resolvedAt ? `, working again ${when(incident.resolvedAt)}` : ''}`));
  if (!fix) {
    const note = working === incident.id ? 'The AI is looking for the cause.' : incident.resolvedAt ? '' : !incident.repair ? 'AI repair is off for this site.' : ai ? 'Waiting for the AI.' : 'Add a Groq key to turn the AI on.';
    if (note) card.append(el('p', '', note));
    return card;
  }
  const title = { fix_ready: 'What went wrong', not_code: 'Not a code problem', gave_up: 'The AI could not find the cause' }[fix.status];
  card.append(el('p', '', '', el('strong', '', `${title}: `), fix.cause));
  if (fix.diff) card.append(diffView(fix.diff));
  if (fix.decision) card.append(el('p', '', fix.decision === 'approved' ? `You approved this. It is saved on the branch ${fix.branch}, not live yet.` : 'You rejected this fix.'));
  if (waiting) {
    const note = el('p', 'soft', 'Approving saves the change on its own branch. It does not go live.');
    note.setAttribute('role', 'status');
    const buttons = [['approved', 'Approve fix', 'go'], ['rejected', 'Reject', '']].map(([decision, text, cls]) => {
      const b = el('button', cls, text);
      b.onclick = async () => {
        buttons.forEach((x) => { x.disabled = true; });
        try {
          const res = await fetch('/api/decide', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ incident: incident.id, decision, digest: fix.digest }) });
          if (!res.ok) throw new Error((await res.json()).error);
          await refresh();
        } catch (e) { note.textContent = `That did not work: ${e.message}`; buttons.forEach((x) => { x.disabled = false; }); }
      };
      return b;
    });
    card.append(el('div', 'actions', '', ...buttons), note);
  }
  return card;
}

async function refresh() {
  const state = await (await fetch('/api/state')).json();
  const incidents = JSON.stringify([state.incidents, state.working, state.ai]);
  // Redrawn only when something changed, so reading or pressing a button is never interrupted.
  if (incidents !== shown) {
    shown = incidents;
    $('incidents').replaceChildren(...(state.incidents.length ? state.incidents.map((i) => incidentCard(i, state.working, state.ai)) : [el('p', 'soft', 'Nothing has broken so far.')]));
  }
  $('sites').replaceChildren(...state.sites.map(siteCard));
  const down = state.incidents.filter((i) => !i.resolvedAt).length;
  const waiting = state.incidents.filter((i) => i.fix?.status === 'fix_ready' && !i.fix.decision).length;
  const text = waiting ? `${waiting} ${waiting === 1 ? 'fix needs' : 'fixes need'} your answer` : down ? `${down} ${down === 1 ? 'site is' : 'sites are'} broken`
    : state.sites.some((s) => s.checks.at(-1)?.state === 'unknown') ? 'Your connection is down' : state.sites.every((s) => s.checks.at(-1)?.state === 'up') ? 'Everything is working' : 'Checking a possible problem';
  if ($('summary').textContent !== text) $('summary').textContent = text;
}

(async function loop() {
  try { await refresh(); } catch { $('summary').textContent = 'Night Shift is not answering'; }
  setTimeout(loop, 3000);
})();
