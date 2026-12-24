import { createAccount } from './account.js';
import { api, esc, formatMoney, live, picture } from './api.js';
import { products as demoProducts, drawing } from './products.js';
import { cartTotals, demoSettings, discount, findProducts } from './store.js';

const $ = (id) => document.getElementById(id);
const state = { products: demoProducts, settings: demoSettings, user: null };
const money = (n) => formatMoney(n, state.settings.currency);
const heart = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20S4 15 4 9a4 4 0 0 1 8-1 4 4 0 0 1 8 1c0 6-8 11-8 11Z"/></svg>';

const load = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
};
const store = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage can be blocked */ }
};

const cart = load('dukano-cart', {});
let saved = load('dukano-saved', []);
const view = { category: 'All', query: '', sort: 'popular', savedOnly: false };

const priceHtml = (p) => `<p class="price"><strong>${money(p.price)}</strong>${p.was ? `<s><span class="sr">Was </span>${money(p.was)}</s>` : ''}</p>`;
const ratingHtml = (p) => `<p class="rating">${p.rating ? `<span aria-hidden="true">★</span> <span class="sr">Rated </span>${p.rating}` : 'No reviews yet'}${p.sold ? ` · ${p.sold.toLocaleString('en')} sold` : ''}</p>`;
const left = (p) => p.stock ?? Infinity;
const addButton = (p, label = '') => (left(p) > 0
  ? `<button class="btn" type="button" data-add="${p.id}"${label}>Add to cart</button>`
  : '<button class="btn" type="button" disabled>Out of stock</button>');

const cardHtml = (p) => `
  <article class="card" style="--tint:${esc(p.tint)}">
    <button class="card-image" type="button" data-quick="${p.id}" aria-label="View ${esc(p.name)}">${picture(p)}</button>
    ${discount(p) > 0 ? `<span class="off">-${discount(p)}%</span>` : ''}
    <button class="save" type="button" data-save="${p.id}" aria-pressed="${saved.includes(p.id)}" aria-label="Save ${esc(p.name)}">${heart}</button>
    <h3>${esc(p.name)}</h3>
    ${ratingHtml(p)}
    ${priceHtml(p)}
    ${addButton(p, ` aria-label="Add ${esc(p.name)} to cart"`)}
  </article>`;

function renderProducts() {
  const found = findProducts(state.products, { ...view, only: view.savedOnly ? saved : null });
  $('grid').innerHTML = found.map(cardHtml).join('');
  $('empty').hidden = found.length > 0;
  $('result-count').textContent = `${found.length} ${found.length === 1 ? 'product' : 'products'}`;
  $('products-title').textContent = view.savedOnly ? 'Saved products'
    : view.query ? `Results for "${view.query}"`
    : view.category === 'All' ? 'All products' : view.category;
  for (const chip of $('chips').children) chip.setAttribute('aria-pressed', chip.dataset.go === view.category && !view.savedOnly);
  $('saved-btn').setAttribute('aria-pressed', view.savedOnly);
}

function renderSaved() {
  $('saved-count').textContent = saved.length;
  $('saved-count').hidden = saved.length === 0;
  document.querySelectorAll('[data-save]').forEach((b) => b.setAttribute('aria-pressed', saved.includes(Number(b.dataset.save))));
}

function renderCart() {
  const { lines, count, subtotal, delivery, total } = cartTotals(state.products, cart, state.settings);
  $('cart-count').textContent = count;
  $('cart-count').hidden = count === 0;
  $('cart-items').innerHTML = lines.length ? lines.map((l) => `
    <div class="line" style="--tint:${esc(l.tint)}">
      <div class="line-art">${picture(l)}</div>
      <div><h3>${esc(l.name)}</h3>
        <div class="qty">
          <button type="button" data-step="-1" data-id="${l.id}" aria-label="Remove one ${esc(l.name)}">−</button>
          <span>${l.qty}</span>
          <button type="button" data-step="1" data-id="${l.id}" aria-label="Add one ${esc(l.name)}">+</button>
        </div>
      </div>
      <strong>${money(l.price * l.qty)}</strong>
    </div>`).join('') : '<p class="cart-empty">Your cart is empty. Add something you like and it will show up here.</p>';
  $('cart-foot').innerHTML = lines.length ? `
    <p><span>Subtotal</span><span>${money(subtotal)}</span></p>
    <p><span>Delivery</span><span>${delivery ? money(delivery) : 'Free'}</span></p>
    ${delivery ? `<p class="hint">Delivery is free on orders over ${money(state.settings.freeOver)}.</p>` : ''}
    <p class="total"><span>Total</span><span>${money(total)}</span></p>
    <button class="btn" type="button" id="checkout">Checkout</button>` : '';
}

function changeCart(id, step) {
  const product = state.products.find((p) => p.id === id);
  if (step > 0 && (cart[id] ?? 0) + step > left(product)) {
    toast(`Only ${product.stock} in stock`);
    return false;
  }
  cart[id] = (cart[id] ?? 0) + step;
  if (cart[id] <= 0) delete cart[id];
  store('dukano-cart', cart);
  renderCart();
  return true;
}

async function openQuick(id) {
  const p = state.products.find((item) => item.id === id);
  $('quick-body').innerHTML = `
    <div class="quick" style="--tint:${esc(p.tint)}">
      <div class="quick-art">${picture(p)}</div>
      <div class="quick-info">
        <h2 id="quick-title">${esc(p.name)}</h2>
        ${ratingHtml(p)}${priceHtml(p)}
        <p>${esc(p.about)}</p>
        ${left(p) > 0 && left(p) <= 5 ? `<p class="stock">Only ${p.stock} left</p>` : ''}
        ${addButton(p)}
      </div>
      <button class="close" type="button" data-close aria-label="Close">&times;</button>
      ${p.reviews ? '<div class="reviews" id="reviews"></div>' : ''}
    </div>`;
  $('quick').showModal();
  if (!p.reviews) return;
  const reviews = await api('GET', `products/${id}/reviews`).catch(() => []);
  if ($('reviews')) {
    $('reviews').innerHTML = `<h3>Reviews</h3>${reviews.map((r) => `<div class="review"><small>${'★'.repeat(r.rating)} ${esc(r.name)}, ${new Date(r.created_at).toLocaleDateString()}</small><p>${esc(r.body)}</p></div>`).join('')}`;
  }
}

let toastTimer;
function toast(message) {
  // Reopening the popover lifts it above any dialog opened since.
  if ($('toast').matches(':popover-open')) $('toast').hidePopover();
  $('toast').showPopover();
  $('toast').textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').hidePopover(), 2600);
}

function show(changes) {
  Object.assign(view, { category: 'All', query: '', savedOnly: false }, changes);
  $('search').value = view.query;
  renderProducts();
}

function tick() {
  const now = new Date();
  const { dealsEnd } = state.settings;
  const end = dealsEnd ? new Date(`${dealsEnd}T23:59:59`) : new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const seconds = Math.floor((end - now) / 1000);
  $('deals-timer').hidden = live && !dealsEnd;
  $('deals').hidden = seconds < 0 || !state.products.some((p) => p.deal);
  $('countdown').textContent = [seconds / 3600, (seconds % 3600) / 60, seconds % 60]
    .map((n) => String(Math.floor(n)).padStart(2, '0')).join(':');
}

document.addEventListener('click', (event) => {
  if (event.target instanceof HTMLDialogElement) return event.target.close();
  const el = event.target.closest('button, a');
  if (!el) return;
  const { add, save, quick, step, id, go } = el.dataset;
  if (add) {
    if (changeCart(Number(add), 1)) {
      if ($('quick').open) $('quick').close();
      toast('Added to cart');
    }
  } else if (save) {
    const item = Number(save);
    saved = saved.includes(item) ? saved.filter((s) => s !== item) : [...saved, item];
    store('dukano-saved', saved);
    renderSaved();
    if (view.savedOnly) renderProducts();
  } else if (quick) {
    openQuick(Number(quick));
  } else if (step) {
    changeCart(Number(id), Number(step));
    (document.querySelector(`[data-id="${id}"][data-step="${step}"]`) ?? document.querySelector('#cart [data-close]')).focus();
  } else if (go) {
    show({ category: go });
    if (el.closest('#departments')) $('products').scrollIntoView();
  } else if ('close' in el.dataset) {
    el.closest('dialog').close();
  } else if (el.id === 'checkout') {
    $('cart').close();
    if (live) account.showCheckout();
    else toast('This is a demo store, so checkout is turned off');
  }
});

$('cart-btn').addEventListener('click', () => $('cart').showModal());
$('saved-btn').addEventListener('click', () => {
  show({ savedOnly: !view.savedOnly });
  $('products').scrollIntoView();
});
$('reset').addEventListener('click', () => show({}));
$('sort').addEventListener('change', (event) => { view.sort = event.target.value; renderProducts(); });
$('search').addEventListener('input', (event) => {
  Object.assign(view, { query: event.target.value.trim(), category: 'All', savedOnly: false });
  renderProducts();
});
$('search-form').addEventListener('submit', (event) => {
  event.preventDefault();
  $('products').scrollIntoView();
});
$('news-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    if (live) await api('POST', 'newsletter', { email: $('email').value });
    event.target.reset();
    toast(live ? 'You are on the list' : 'Demo only: your email was not sent or stored');
  } catch (error) {
    toast(error.message);
  }
});

function renderPage() {
  const { settings, products, user } = state;
  const categories = [...new Set(products.map((p) => p.category))].map((name) => [name, products.find((p) => p.category === name)]);
  const link = (name) => `<a href="#products" data-go="${esc(name)}">${esc(name)}</a>`;
  $('departments').innerHTML = categories.map(([name, p]) => `<button type="button" data-go="${esc(name)}">${drawing(p.art)}${esc(name)}</button>`).join('');
  $('chips').innerHTML = ['All', ...categories.map(([name]) => name)].map((name) => `<button type="button" data-go="${esc(name)}">${esc(name)}</button>`).join('');
  $('footer-shop').innerHTML = categories.map(([name]) => link(name)).join('');
  $('deal-row').innerHTML = products.filter((p) => p.deal).map(cardHtml).join('');
  $('free-note').textContent = `Free delivery on orders over ${money(settings.freeOver)}`;
  $('delivery-note').textContent = `${money(settings.deliveryFee)} flat rate, or free when your order is over ${money(settings.freeOver)}.`;
  document.querySelectorAll('[data-from]').forEach((el) => {
    const prices = products.filter((p) => p.category === el.dataset.from).map((p) => p.price);
    el.textContent = `${el.dataset.from} from ${money(Math.min(...prices, Infinity))}`;
    el.closest('.promo').hidden = !prices.length;
  });
  if (live) {
    document.querySelectorAll('[data-store-name]').forEach((el) => { el.textContent = settings.storeName.toLowerCase(); });
    $('hero-title').textContent = settings.heroTitle;
    $('hero-text').textContent = settings.heroText;
    $('account-label').textContent = user ? user.name.split(' ')[0] : 'Log in';
    if (settings.whatsapp) $('payment-note').textContent = 'Pay with cash when your order arrives, or arrange payment on WhatsApp.';
    $('support-email').hidden = !settings.supportEmail;
    $('support-email').href = `mailto:${settings.supportEmail}`;
    $('support-email').textContent = settings.supportEmail;
    for (const id of Object.keys(cart)) {
      const p = products.find((item) => item.id === Number(id));
      cart[id] = Math.min(cart[id], p?.stock ?? 0);
      if (!cart[id]) delete cart[id];
    }
    store('dukano-cart', cart);
  }
  renderProducts();
  renderSaved();
  renderCart();
  tick();
}

async function reload() {
  Object.assign(state, await api('GET', 'store'));
  renderPage();
}

const account = live && createAccount({
  state, reload, toast,
  cartItems: () => Object.entries(cart).map(([id, qty]) => ({ id: Number(id), qty })),
  clearCart: () => {
    for (const id of Object.keys(cart)) delete cart[id];
    store('dukano-cart', cart);
    renderCart();
  },
});

$('hero-art').innerHTML = drawing('phone') + drawing('headphones');
document.querySelectorAll('[data-art]').forEach((el) => { el.innerHTML = drawing(el.dataset.art); });

if (live) await reload().catch((error) => { $('result-count').textContent = error.message; });
else renderPage();
setInterval(tick, 1000);
