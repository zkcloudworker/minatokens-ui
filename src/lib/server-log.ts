import { Logger } from "@logtail/next";

/** The values of the fields with these names never get into the logs. */
export const REDACTED_FIELDS: RegExp[] = [
  /private/i,
  /secret/i,
  /password/i,
  /jwt/i,
  /api.?key$/i,
  /authorization/i,
];

export const log = new Logger({ redact: REDACTED_FIELDS });
