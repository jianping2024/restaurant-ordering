/**
 * Sole shared email format validator across web forms and API routes.
 * NIF lives solely in `@/lib/pt-nif`; E.164 phone lives solely in `@/lib/phone-input`.
 */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const EMAIL_MAX_LENGTH = 254;

export function isValidEmail(raw: string): boolean {
  const trimmed = raw.trim();
  return trimmed.length > 0 && trimmed.length <= EMAIL_MAX_LENGTH && EMAIL_RE.test(trimmed);
}
