const SENSITIVE_KEY_PATTERN =
  /(password|senha|token|secret|client[_-]?id|authorization|cookie|jwt|api[_-]?key|database_url)/i;

const BEARER_PATTERN = /(Bearer\s+)[A-Za-z0-9\-._~+/]+=*/gi;
const URL_CREDS_PATTERN = /(https?:\/\/|postgresql:\/\/)([^:@\s]+):([^@\s]+)@/gi;

export function sanitizeString(value: string): string {
  return value
    .replace(BEARER_PATTERN, '$1[REDACTED]')
    .replace(URL_CREDS_PATTERN, '$1[REDACTED]:[REDACTED]@');
}

export function sanitizeForLog<T>(input: T): T {
  if (input === null || input === undefined) {
    return input;
  }

  if (typeof input === 'string') {
    return sanitizeString(input) as unknown as T;
  }

  if (Array.isArray(input)) {
    return input.map((item) => sanitizeForLog(item)) as unknown as T;
  }

  if (typeof input === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        result[key] = '[REDACTED]';
      } else {
        result[key] = sanitizeForLog(value);
      }
    }
    return result as T;
  }

  return input;
}
