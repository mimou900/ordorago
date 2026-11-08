// One JSON line per event. Callers pass ids and kinds only: never tokens, endpoints, phone
// numbers or anything else about a customer (CLAUDE.md rule 4).

type Fields = Record<string, string | number | boolean | null | undefined>;

export interface Logger {
  info(msg: string, fields?: Fields): void;
  warn(msg: string, fields?: Fields): void;
  error(msg: string, fields?: Fields): void;
}

export function createLogger(write: (line: string) => void = (l) => process.stdout.write(l)) {
  const line =
    (level: string) =>
    (msg: string, fields: Fields = {}) =>
      write(`${JSON.stringify({ time: new Date().toISOString(), level, msg, ...fields })}\n`);
  return { info: line("info"), warn: line("warn"), error: line("error") } satisfies Logger;
}

/** A loggable message for anything thrown: the message of an Error, otherwise its text. */
export const describeError = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** For tests and callers that want silence. */
export const silentLogger: Logger = { info: () => {}, warn: () => {}, error: () => {} };
