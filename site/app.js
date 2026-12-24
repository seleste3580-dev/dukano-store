import { categories, products, drawing } from './products.js';
import { FREE_DELIVERY_OVER, cartTotals, discount, findProducts } from './store.js';

const $ = (id) => document.getElementById(id);
const money = (n) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n);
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

const priceHtml = (p) => `<p class="price"><strong>${money(p.price)}</strong><s><span class="sr">Was </span>${money(p.was)}</s></p>`;
const ratingHtml = (p) => `<p class="rating"><span aria-hidden="true">★</span> <span class="sr">Rated </span>${p.rating} · ${p.sold.toLocaleString('en-US')} sold</p>`;

const cardHtml = (p) => `
  <article class="card" style="--tint:${p.tint}">
    <button class="card-image" type="button" data-quick="${p.id}" aria-label="View ${p.name}">${drawing(p.art)}</button>
    <span class="off">-${discount(p)}%</span>
    <button class="save" type="button" data-save="${p.id}" aria-pressed="${saved.includes(p.id)}" aria-label="Save ${p.name}">${heart}</button>
    <h3>${p.name}</h3>
    ${ratingHtml(p)}
    ${priceHtml(p)}
    <button class="btn" type="button" data-add="${p.id}" aria-label="Add ${p.name} to cart">Add to cart</button>
  </article>`;

function renderProducts() {
  const found = findProducts(products, { ...view, only: view.savedOnly ? saved : null });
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
  const { lines, count, subtotal, delivery, total } = cartTotals(products, cart);
  $('cart-count').textContent = count;
  $('cart-count').hidden = count === 0;
  $('cart-items').innerHTML = lines.length ? lines.map((l) => `
    <div class="line" style="--tint:${l.tint}">
      <div class="line-art">${drawing(l.art)}</div>
      <div><h3>${l.name}</h3>
        <div class="qty">
          <button type="button" data-step="-1" data-id="${l.id}" aria-label="Remove one ${l.name}">−</button>
          <span>${l.qty}</span>
          <button type="button" data-step="1" data-id="${l.id}" aria-label="Add one ${l.name}">+</button>
        </div>
      </div>
      <strong>${money(l.price * l.qty)}</strong>
    </div>`).join('') : '<p class="cart-empty">Your cart is empty. Add something you like and it will show up here.</p>';
  $('cart-foot').innerHTML = lines.length ? `
    <p><span>Subtotal</span><span>${money(subtotal)}</span></p>
    <p><span>Delivery</span><span>${delivery ? money(delivery) : 'Free'}</span></p>
    ${delivery ? `<p class="hint">Delivery is free on orders over ${money(FREE_DELIVERY_OVER)}.</p>` : ''}
    <p class="total"><span>Total</span><span>${money(total)}</span></p>
    <button class="btn" type="button" id="checkout">Checkout</button>` : '';
}

function changeCart(id, step) {
  cart[id] = (cart[id] ?? 0) + step;
  if (cart[id] <= 0) delete cart[id];
  store('dukano-cart', cart);
  renderCart();
}

function openQuick(id) {
  const p = products.find((item) => item.id === id);
  $('quick-body').innerHTML = `
    <div class="quick" style="--tint:${p.tint}">
      <div class="quick-art">${drawing(p.art)}</div>
      <div class="quick-info">
        <h2 id="quick-title">${p.name}</h2>
        ${ratingHtml(p)}${priceHtml(p)}
        <p>${p.about}</p>
        <button class="btn" type="button" data-add="${p.id}">Add to cart</button>
      </div>
      <button class="close" type="button" data-close aria-label="Close">&times;</button>
    </div>`;
  $('quick').showModal();
}

let toastTimer;
function toast(message) {
  $('toast').textContent = message;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 2600);
}

function show(changes) {
  Object.assign(view, { category: 'All', query: '', savedOnly: false }, changes);
  $('search').value = view.query;
  renderProducts();
}

function tick() {
  const now = new Date();
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const left = Math.floor((midnight - now) / 1000);
  $('countdown').textContent = [left / 3600, (left % 3600) / 60, left % 60]
    .map((n) => String(Math.floor(n)).padStart(2, '0')).join(':');
}

document.addEventListener('click', (event) => {
  if (event.target instanceof HTMLDialogElement) return event.target.close();
  const el = event.target.closest('button, a');
  if (!el) return;
  const { add, save, quick, step, id, go } = el.dataset;
  if (add) {
    changeCart(Number(add), 1);
    if ($('quick').open) $('quick').close();
    toast('Added to cart');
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
    toast('This is a demo store, so checkout is turned off');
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
$('news-form').addEventListener('submit', (event) => {
  event.preventDefault();
  event.target.reset();
  toast('Demo only: your email was not sent or stored');
});

$('departments').innerHTML = categories.map((c) => `<button type="button" data-go="${c.name}">${drawing(c.art)}${c.name}</button>`).join('');
$('chips').innerHTML = ['All', ...categories.map((c) => c.name)].map((c) => `<button type="button" data-go="${c}">${c}</button>`).join('');
$('hero-art').innerHTML = drawing('phone') + drawing('headphones');
document.querySelectorAll('[data-art]').forEach((el) => { el.innerHTML = drawing(el.dataset.art); });
$('deal-row').innerHTML = products.filter((p) => p.deal).map(cardHtml).join('');

renderProducts();
renderSaved();
renderCart();
tick();
setInterval(tick, 1000);
