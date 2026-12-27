import type { Response } from 'express';

/** A CSV download. Never through `@RenderX`. The filename is generated ASCII, never user input. */
export function sendCsv(res: Response, filename: string, body: string): void {
  res.status(200);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(body);
}
