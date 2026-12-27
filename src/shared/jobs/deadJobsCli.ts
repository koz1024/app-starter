import type { JobStore } from './infrastructure/stores/JobStore';

type CliStore = Pick<JobStore, 'findDead' | 'findDeadIds' | 'retryDead'>;

const USAGE = [
  'Usage:',
  '  jobs dead [--type <type>] [--limit <n>]',
  '  jobs retry <id>',
  '  jobs retry --type <type>',
];

function usage(out: (line: string) => void): number {
  for (const line of USAGE) out(line);
  return 2;
}

/** Reads `--name value` pairs; null when anything else is there. */
function readFlags(args: string[], names: string[]): Record<string, string> | null {
  const flags: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i];
    const value = args[i + 1];
    if (!name?.startsWith('--') || !names.includes(name.slice(2)) || value === undefined || value.startsWith('--')) {
      return null;
    }
    if (name.slice(2) in flags) return null;
    flags[name.slice(2)] = value;
  }
  return flags;
}

function formatDate(date: Date | null): string {
  return date ? date.toISOString().slice(0, 19).replace('T', ' ') : '-';
}

function notRetriedLine(id: number, reason: 'not_found' | 'not_dead' | 'key_waiting', extra?: { uniqueKey: string; waitingId: number }): string {
  if (reason === 'not_found') return `Job ${id} was not found.`;
  if (reason === 'not_dead') return `Job ${id} is not dead.`;
  return `Job ${id} was not retried: job ${extra?.waitingId} with the same unique key "${extra?.uniqueKey}" is already waiting.`;
}

/** The `jobs` script: lists dead jobs and retries them. Returns the exit code. */
export async function runDeadJobsCli(
  args: string[],
  store: CliStore,
  out: (line: string) => void,
  now: () => Date = () => new Date(),
): Promise<number> {
  const [command, ...rest] = args;

  if (command === 'dead') {
    const flags = readFlags(rest, ['type', 'limit']);
    if (!flags) return usage(out);
    let limit = 100;
    if (flags.limit !== undefined) {
      if (!/^[1-9]\d*$/.test(flags.limit)) return usage(out);
      limit = Number(flags.limit);
    }
    const { rows, total } = await store.findDead({ type: flags.type, limit });
    if (total === 0) {
      out('No dead jobs.');
      return 0;
    }
    for (const job of rows) {
      out(`#${job.id}  ${job.type}  tries ${job.attempts}  died ${formatDate(job.finishedAt)} UTC`);
      out(`  payload ${job.payload}`);
      out(`  error   ${job.lastError ?? ''}`);
    }
    out(rows.length < total ? `Showing ${rows.length} of ${total} dead jobs.` : `${total} dead jobs.`);
    return 0;
  }

  if (command === 'retry') {
    if (rest.length === 1 && /^\d+$/.test(rest[0])) {
      const id = Number(rest[0]);
      const result = await store.retryDead(id, now());
      if (result.ok) {
        out(`Job ${id} will run again.`);
        return 0;
      }
      out(notRetriedLine(id, result.reason, result.reason === 'key_waiting' ? result : undefined));
      return 1;
    }
    const flags = rest.length === 2 ? readFlags(rest, ['type']) : null;
    if (!flags?.type) return usage(out);
    const ids = await store.findDeadIds(flags.type);
    if (ids.length === 0) {
      out(`No dead jobs of type "${flags.type}".`);
      return 0;
    }
    let retried = 0;
    for (const id of ids) {
      const result = await store.retryDead(id, now());
      if (result.ok) retried++;
      else out(notRetriedLine(id, result.reason, result.reason === 'key_waiting' ? result : undefined));
    }
    out(`Retried ${retried} of ${ids.length} dead "${flags.type}" jobs.`);
    return 0;
  }

  return usage(out);
}
