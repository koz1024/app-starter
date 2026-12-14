// Per-run token usage of a Claude Code session: the main conversation and every subagent run
// (architect, developer, reviewer, tester) as one table row each.
//
//   npm run usage                 the most recently active session of this project
//   npm run usage -- <session-id> a session by id or id prefix
//   npm run usage -- --list       recent sessions
//
// Reads the transcripts under ~/.claude/projects/<project>/ (set CLAUDE_CONFIG_DIR if yours
// is elsewhere). "cache read" is what dominates: every turn re-reads the whole context, so a
// long single run grows roughly quadratically. "peak ctx" is the largest context any turn saw.
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const root = join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'), 'projects');
const projectDir = join(root, process.cwd().replace(/[^a-zA-Z0-9]/g, '-'));
if (!existsSync(projectDir)) {
  console.error(`No transcripts at ${projectDir}`);
  process.exit(1);
}

const sessions = readdirSync(projectDir)
  .filter((f) => f.endsWith('.jsonl'))
  .map((f) => ({ id: f.slice(0, -6), mtime: statSync(join(projectDir, f)).mtimeMs }))
  .sort((a, b) => b.mtime - a.mtime);

const arg = process.argv[2];
if (arg === '--list') {
  for (const s of sessions.slice(0, 15)) console.log(`${s.id}  ${new Date(s.mtime).toISOString()}`);
  process.exit(0);
}
const session = arg ? sessions.find((s) => s.id.startsWith(arg)) : sessions[0];
if (!session) {
  console.error(`No session matching '${arg}'. Try --list.`);
  process.exit(1);
}

interface Usage {
  input_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
  output_tokens?: number;
}

interface Summary {
  first: number;
  turns: number;
  minutes: number;
  fresh: number;
  cacheRead: number;
  output: number;
  peak: number;
  model: string;
}

/** Totals for one transcript file. One API response can be logged several times; count it once. */
function summarise(file: string): Summary {
  const byMessage = new Map<string, Usage>();
  let first: number | null = null;
  let last: number | null = null;
  let model = '';
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line) continue;
    let d: { timestamp?: string; type?: string; uuid?: string; message?: { id?: string; model?: string; usage?: Usage } };
    try {
      d = JSON.parse(line);
    } catch {
      continue;
    }
    if (d.timestamp) {
      const t = Date.parse(d.timestamp);
      if (first === null || t < first) first = t;
      if (last === null || t > last) last = t;
    }
    if (d.type !== 'assistant' || !d.message?.usage) continue;
    model = d.message.model ?? model;
    byMessage.set(d.message.id ?? d.uuid ?? String(byMessage.size), d.message.usage);
  }
  let fresh = 0;
  let cacheRead = 0;
  let output = 0;
  let peak = 0;
  for (const u of byMessage.values()) {
    const read = u.cache_read_input_tokens ?? 0;
    const written = u.cache_creation_input_tokens ?? 0;
    fresh += (u.input_tokens ?? 0) + written;
    cacheRead += read;
    output += u.output_tokens ?? 0;
    peak = Math.max(peak, (u.input_tokens ?? 0) + read + written);
  }
  return { first: first ?? 0, turns: byMessage.size, minutes: first === null || last === null ? 0 : (last - first) / 60000, fresh, cacheRead, output, peak, model };
}

const rows: Array<Summary & { name: string }> = [{ name: 'main session', ...summarise(join(projectDir, `${session.id}.jsonl`)) }];
const subDir = join(projectDir, session.id, 'subagents');
if (existsSync(subDir)) {
  const runs = readdirSync(subDir).filter((f) => f.endsWith('.jsonl'));
  for (const f of runs) {
    let meta: { agentType?: string; description?: string } = {};
    try {
      meta = JSON.parse(readFileSync(join(subDir, f.replace(/\.jsonl$/, '.meta.json')), 'utf8'));
    } catch {
      // no meta file: show the id instead
    }
    const s = summarise(join(subDir, f));
    rows.push({ name: `${meta.agentType ?? 'agent'} (${meta.description ?? f.slice(6, 14)})`, ...s });
  }
}
// Subagent runs in the order they started.
const mainRow = rows.shift()!;
rows.sort((a, b) => a.first - b.first);
rows.unshift(mainRow);

const k = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n));
const modelName = (m: string) => m.replace(/^claude-/, '');
const header = ['run', 'model', 'turns', 'min', 'cache read', 'fresh in', 'out', 'peak ctx'];
const body: Array<Array<string | number>> = rows.map((r) => [r.name, modelName(r.model), r.turns, r.minutes.toFixed(0), k(r.cacheRead), k(r.fresh), k(r.output), k(r.peak)]);
const total = rows.reduce(
  (t, r) => ({ turns: t.turns + r.turns, cacheRead: t.cacheRead + r.cacheRead, fresh: t.fresh + r.fresh, output: t.output + r.output }),
  { turns: 0, cacheRead: 0, fresh: 0, output: 0 },
);
body.push(['TOTAL', '', total.turns, '', k(total.cacheRead), k(total.fresh), k(total.output), '']);

const widths = header.map((h, i) => Math.max(h.length, ...body.map((r) => String(r[i]).length)));
const fmt = (r: Array<string | number>) => r.map((c, i) => (i < 2 ? String(c).padEnd(widths[i]) : String(c).padStart(widths[i]))).join('  ');
console.log(`session ${session.id}`);
console.log(fmt(header));
console.log(widths.map((w) => '-'.repeat(w)).join('  '));
for (const r of body) console.log(fmt(r));
