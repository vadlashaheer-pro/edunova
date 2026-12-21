/**
 * Strict, deterministic email validation shared across frontend and backend.
 * Rejects malformed addresses, whitespace, consecutive dots, invalid TLDs,
 * and obvious random/placeholder domains (e.g., a@b.c, test@test.test).
 */

const BLOCKED_PLACEHOLDER_DOMAINS = new Set([
  'example.c',
  'test.test',
  'asdf.asdf',
  'fake.fake',
  'invalid.invalid',
  'localhost',
  'localdomain',
  'a.b',
  'x.y',
  'abc.xyz1',
]);

export interface EmailValidationResult {
  valid: boolean;
  normalized: string;
  error?: string;
}

export function validateEmailStrict(raw: string): EmailValidationResult {
  if (typeof raw !== 'string') {
    return { valid: false, normalized: '', error: 'Email address is required.' };
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, normalized: '', error: 'Please enter your email address.' };
  }
  if (/\s/.test(trimmed)) {
    return { valid: false, normalized: '', error: 'Email address cannot contain spaces.' };
  }
  if (trimmed.length > 254) {
    return { valid: false, normalized: '', error: 'Email address is too long (max 254 characters).' };
  }

  const normalized = trimmed.toLowerCase();
  const atParts = normalized.split('@');
  if (atParts.length !== 2) {
    return { valid: false, normalized, error: 'Please enter a valid email address with a single "@" symbol.' };
  }

  const [local, domain] = atParts;
  if (!local || local.length > 64) {
    return { valid: false, normalized, error: 'The username portion of the email address is invalid.' };
  }
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) {
    return { valid: false, normalized, error: 'Email address cannot start/end with a dot or have consecutive dots.' };
  }
  if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(local)) {
    return { valid: false, normalized, error: 'Email address contains unsupported characters.' };
  }

  if (!domain || domain.length > 253 || !domain.includes('.')) {
    return { valid: false, normalized, error: 'Please enter a valid email domain (for example, name@gmail.com).' };
  }
  if (domain.startsWith('.') || domain.endsWith('.') || domain.includes('..')) {
    return { valid: false, normalized, error: 'Email domain format is invalid.' };
  }
  if (BLOCKED_PLACEHOLDER_DOMAINS.has(domain)) {
    return { valid: false, normalized, error: 'Please use a real, valid email domain.' };
  }

  const labels = domain.split('.');
  if (labels.length < 2) {
    return { valid: false, normalized, error: 'Please include a valid domain extension (such as .com or .edu).' };
  }
  for (const label of labels) {
    if (!label || label.length > 63 || label.startsWith('-') || label.endsWith('-')) {
      return { valid: false, normalized, error: 'Email domain label format is invalid.' };
    }
    if (!/^[a-z0-9-]+$/.test(label)) {
      return { valid: false, normalized, error: 'Email domain contains invalid characters.' };
    }
  }

  const tld = labels[labels.length - 1];
  // Require real alphabetic TLD of at least 2 characters (rejects a@b.c, user@123.456)
  if (!/^[a-z]{2,24}$/.test(tld)) {
    return { valid: false, normalized, error: 'Email must end with a valid top-level domain (e.g., .com, .org, .edu).' };
  }
  // Reject 1-char domain with 1-char local junk like a@b.co unless reasonable
  const sld = labels[labels.length - 2];
  if (sld.length < 2 && local.length < 2) {
    return { valid: false, normalized, error: 'Please enter a real email address.' };
  }

  return { valid: true, normalized };
}

export const DIFFICULTY_STAGE_LABELS: Record<1 | 2 | 3 | 4 | 5 | 6 | 7, string> = {
  1: 'Stage 1 · Foundational',
  2: 'Stage 2 · Basic Understanding',
  3: 'Stage 3 · Application',
  4: 'Stage 4 · Conceptual Reasoning',
  5: 'Stage 5 · Analytical Thinking',
  6: 'Stage 6 · Advanced Problem-Solving',
  7: 'Stage 7 · Challenge / Extension',
};
