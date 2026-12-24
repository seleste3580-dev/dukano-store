export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const fail = (status, message) => { throw new HttpError(status, message); };

export function text(value, label, { max = 200, required = true } = {}) {
  const clean = typeof value === 'string' ? value.trim() : '';
  if (required && !clean) fail(400, `${label} is required`);
  if (clean.length > max) fail(400, `${label} must be ${max} characters or fewer`);
  return clean;
}

export function email(value) {
  const clean = text(value, 'Email').toLowerCase();
  if (!/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(clean)) fail(400, 'Enter a valid email address');
  return clean;
}

export function password(value) {
  if (typeof value !== 'string' || value.length < 8 || value.length > 200) fail(400, 'Password must be 8 to 200 characters');
  return value;
}

export function integer(value, label, { min = 0, max = 1_000_000 } = {}) {
  if (!Number.isInteger(value) || value < min || value > max) fail(400, `${label} must be a whole number from ${min} to ${max}`);
  return value;
}

export function money(value, label, { min = 0 } = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > 1e9) fail(400, `${label} is not a valid amount`);
  return Math.round(value * 100);
}

export function oneOf(value, label, choices) {
  if (!choices.includes(value)) fail(400, `${label} is not valid`);
  return value;
}

export function date(value, label) {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) fail(400, `${label} is not a valid date`);
  return value;
}
