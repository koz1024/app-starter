import type { Response } from 'express';

/** A browser event, with its `detail` when it has something to say. */
export type TriggerEvent = string | { name: string; detail: Record<string, unknown> };

export interface Saved {
  path: string;
  /** Success message shown to the user; the client falls back to "Saved." or "Deleted.". */
  message?: string;
  /** Browser events fired on `document.body` (`<model>-changed`, kebab case). */
  events?: readonly TriggerEvent[];
}

/** JSON with every non-ASCII character escaped: Node throws on them in a header value. */
function asciiJson(value: unknown): string {
  return JSON.stringify(value).replace(/[\u0080-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
}

function eventsOf(events: readonly TriggerEvent[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const event of events) {
    if (typeof event === 'string') out[event] = {};
    else out[event.name] = event.detail;
  }
  return out;
}

/** "This screen is finished": a full page goes to `path`; a popup closes or goes back. */
export function sendSaved(res: Response, saved: Saved): Response {
  const trigger: Record<string, unknown> = {};
  if (saved.message !== undefined) trigger['app:saved'] = { message: saved.message };
  Object.assign(trigger, eventsOf(saved.events ?? []));
  res.setHeader('HX-Location', asciiJson({ path: saved.path, target: '#main', swap: 'innerHTML' }));
  if (Object.keys(trigger).length > 0) res.setHeader('HX-Trigger', asciiJson(trigger));
  return res.status(200).send('');
}

/**
 * For in-place edits: fires browser events, then the handler answers as usual.
 * `notice` is shown to the user as a toast (`app:notice`, handled in web/js/app.js).
 */
export function triggerEvents(res: Response, events: readonly TriggerEvent[], notice?: string): void {
  const trigger = eventsOf(events);
  if (notice !== undefined && notice !== '') trigger['app:notice'] = { message: notice };
  if (Object.keys(trigger).length === 0) return;
  res.setHeader('HX-Trigger', asciiJson(trigger));
}
