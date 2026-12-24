import { drawing } from './products.js';

export const live = 'live' in document.documentElement.dataset;

export const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export async function api(method, path, body) {
  const raw = body instanceof Blob;
  let response;
  try {
    response = await fetch(`/api/${path}`, {
      method,
      headers: body && !raw ? { 'Content-Type': 'application/json' } : {},
      body: body && !raw ? JSON.stringify(body) : body,
    });
  } catch {
    throw new Error('Could not reach the store. Check your connection and try again');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error ?? 'Something went wrong. Please try again'), { status: response.status });
  return data;
}

export const formatMoney = (amount, currency) => new Intl.NumberFormat('en', { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }).format(amount);

export const picture = (p) => (p.image ? `<img src="/${esc(p.image)}" alt="" loading="lazy">` : drawing(p.art));
