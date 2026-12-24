import { api, esc, formatMoney } from './api.js';

const $ = (id) => document.getElementById(id);
const field = (label, name, value = '', attrs = 'required') => `<label>${label}<input name="${name}" value="${esc(value)}" ${attrs}></label>`;
const errorBox = '<p class="error" role="alert"></p>';

const totalsHtml = (o, currency) => `<div class="totals">
  <p><span>Subtotal</span><span>${formatMoney(o.subtotal, currency)}</span></p>
  ${o.discount ? `<p><span>Discount</span><span>-${formatMoney(o.discount, currency)}</span></p>` : ''}
  <p><span>Delivery</span><span>${o.delivery ? formatMoney(o.delivery, currency) : 'Free'}</span></p>
  <p class="total"><span>Total</span><span>${formatMoney(o.total, currency)}</span></p></div>`;

const orderHtml = (o, own) => `<article class="order">
  <header><strong>${esc(o.number)}</strong><span class="status status-${o.status}">${o.status}</span></header>
  <small class="muted">${new Date(o.created_at).toLocaleDateString()}</small>
  <ul>${o.items.map((i) => `<li>${i.qty} × ${esc(i.name)}${own && o.status === 'delivered' && i.product_id
    ? ` <button class="link" type="button" data-review="${i.product_id}" data-name="${esc(i.name)}">Review</button>` : ''}</li>`).join('')}</ul>
  ${totalsHtml(o, o.currency)}
  ${own && ['pending', 'confirmed'].includes(o.status) ? `<button class="link" type="button" data-cancel="${o.id}">Cancel order</button>` : ''}
</article>`;

export function createAccount({ state, cartItems, clearCart, reload, toast }) {
  let coupon = '';

  const open = (title, html) => {
    $('panel-title').textContent = title;
    $('panel-body').innerHTML = html;
    if (!$('panel').open) $('panel').showModal();
  };

  const showLogin = () => open('Log in', `
    <form class="form" data-form="login">${errorBox}
      ${field('Email', 'email', '', 'type="email" autocomplete="email" required')}
      ${field('Password', 'password', '', 'type="password" autocomplete="current-password" required')}
      <button class="btn">Log in</button></form>
    <p style="margin-top:18px">New here? <button class="link" type="button" data-open="register">Create an account</button></p>
    <p class="muted">Forgot your password? Contact the store for a new one.</p>`);

  const showRegister = () => open('Create an account', `
    <form class="form" data-form="register">${errorBox}
      ${field('Name', 'name', '', 'autocomplete="name" required')}
      ${field('Email', 'email', '', 'type="email" autocomplete="email" required')}
      ${field('Password (8 characters or more)', 'password', '', 'type="password" autocomplete="new-password" minlength="8" required')}
      <button class="btn">Create account</button></form>
    <p style="margin-top:18px">Already have one? <button class="link" type="button" data-open="account">Log in</button></p>`);

  async function showAccount() {
    const u = state.user;
    if (!u) return showLogin();
    const orders = await api('GET', 'orders');
    open('Your account', `
      ${u.role === 'admin' ? '<p><a class="btn" href="/admin/">Open admin panel</a></p>' : ''}
      <h3>Orders</h3>${orders.map((o) => orderHtml(o, true)).join('') || '<p class="muted">Your orders will show up here.</p>'}
      <h3>Your details</h3>
      <form class="form" data-form="profile">${errorBox}
        ${field('Name', 'name', u.name)}${field('Phone', 'phone', u.phone, 'type="tel"')}
        ${field('Address', 'address', u.address, '')}${field('City', 'city', u.city, '')}
        <button class="btn">Save details</button></form>
      <h3>Change password</h3>
      <form class="form" data-form="password">${errorBox}
        ${field('Current password', 'current', '', 'type="password" autocomplete="current-password" required')}
        ${field('New password', 'password', '', 'type="password" autocomplete="new-password" minlength="8" required')}
        <button class="btn">Change password</button></form>
      <h3>${esc(u.email)}</h3><button class="btn btn-plain" type="button" data-logout>Log out</button>`);
  }

  const showTrack = () => open('Track an order', `
    <form class="form" data-form="track">${errorBox}
      ${field('Order number', 'number')}${field('Email used for the order', 'email', state.user?.email, 'type="email" required')}
      <button class="btn">Find order</button></form><div id="tracked" style="margin-top:20px"></div>`);

  const showReview = (id, name) => open('Write a review', `
    <form class="form" data-form="review" data-id="${id}">${errorBox}<p>${esc(name)}</p>
      <label>Rating<select name="rating"><option value="5">5 - Excellent</option><option value="4">4 - Good</option><option value="3">3 - Okay</option><option value="2">2 - Poor</option><option value="1">1 - Bad</option></select></label>
      <label>Review<textarea name="body" rows="5" maxlength="2000" required></textarea></label>
      <button class="btn">Send review</button></form>`);

  async function refreshQuote() {
    const quote = await api('POST', 'quote', { items: cartItems(), coupon });
    $('quote').innerHTML = totalsHtml(quote, state.settings.currency);
  }

  async function showCheckout() {
    const u = state.user ?? {};
    coupon = '';
    open('Checkout', `
      ${state.user ? '' : '<p class="muted" style="margin-bottom:16px">Checking out as a guest. <button class="link" type="button" data-open="account">Log in</button> to keep your order history.</p>'}
      <form class="form" data-form="coupon">${errorBox}<div class="inline">${field('Coupon code', 'coupon', '', '')}<button class="btn btn-plain">Apply</button></div></form>
      <form class="form" data-form="checkout">
        ${field('Name', 'name', u.name, 'autocomplete="name" required')}
        ${field('Email', 'email', u.email, 'type="email" autocomplete="email" required')}
        ${field('Phone', 'phone', u.phone, 'type="tel" autocomplete="tel" required')}
        ${field('Address', 'address', u.address, 'autocomplete="street-address" required')}
        ${field('City', 'city', u.city, 'autocomplete="address-level2" required')}
        <label>Delivery note (optional)<textarea name="note" rows="2" maxlength="1000"></textarea></label>
        <fieldset><legend>Payment</legend>
          <label class="choice"><input type="radio" name="payment" value="cash" checked>Cash on delivery</label>
          ${state.settings.whatsapp ? '<label class="choice"><input type="radio" name="payment" value="whatsapp">Arrange payment on WhatsApp</label>' : ''}
        </fieldset>
        <div id="quote"></div>${errorBox}
        <button class="btn">Place order</button></form>`);
    try { await refreshQuote(); } catch (error) { $('panel-body').querySelector('[data-form=checkout] .error').textContent = error.message; }
  }

  function showPlaced(order) {
    const summary = [`Order ${order.number}`, ...order.items.map((i) => `${i.qty} x ${i.name}`),
      `Total: ${formatMoney(order.total, order.currency)}`, `Deliver to: ${order.name}, ${order.address}, ${order.city}`].join('\n');
    open('Order placed', `<p>Thank you, ${esc(order.name)}. Keep this order number so you can track your delivery.</p>
      <div style="margin:16px 0">${orderHtml(order, false)}</div>
      ${order.payment === 'whatsapp' ? `<a class="btn" target="_blank" rel="noopener" href="https://wa.me/${state.settings.whatsapp}?text=${encodeURIComponent(summary)}">Send order on WhatsApp</a>`
        : '<p>Pay with cash when your order arrives.</p>'}`);
  }

  const forms = {
    login: async (d) => { state.user = await api('POST', 'login', d); await reload(); await showAccount(); },
    register: async (d) => { state.user = await api('POST', 'register', d); await reload(); await showAccount(); },
    profile: async (d) => { state.user = await api('PATCH', 'me', d); await reload(); toast('Details saved'); },
    password: async (d, form) => { await api('POST', 'me/password', d); form.reset(); toast('Password changed'); },
    track: async (d) => { $('tracked').innerHTML = ''; $('tracked').innerHTML = orderHtml(await api('POST', 'track', d), false); },
    review: async (d, form) => {
      await api('POST', `products/${form.dataset.id}/reviews`, { ...d, rating: Number(d.rating) });
      await showAccount();
      toast('Thanks. Your review will appear once approved');
    },
    coupon: async (d) => {
      coupon = d.coupon;
      try { await refreshQuote(); } catch (error) { coupon = ''; await refreshQuote(); throw error; }
      if (coupon) toast('Coupon applied');
    },
    checkout: async (d) => {
      const order = await api('POST', 'orders', { ...d, coupon, items: cartItems() });
      clearCart();
      showPlaced(order);
      reload().catch(() => {});
    },
  };

  $('panel').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.target;
    const button = form.querySelector('button.btn');
    const box = form.querySelector('.error');
    box.textContent = '';
    button.disabled = true;
    try {
      await forms[form.dataset.form](Object.fromEntries(new FormData(form)), form);
    } catch (error) {
      box.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });

  const screens = { account: showAccount, register: showRegister, track: showTrack, checkout: showCheckout };
  document.addEventListener('click', async (event) => {
    const el = event.target.closest('button');
    if (!el) return;
    try {
      if (el.dataset.open) await screens[el.dataset.open]();
      else if (el.dataset.review) showReview(el.dataset.review, el.dataset.name);
      else if (el.dataset.cancel && confirm('Cancel this order?')) {
        await api('POST', `orders/${el.dataset.cancel}/cancel`);
        await reload();
        await showAccount();
      } else if ('logout' in el.dataset) {
        await api('POST', 'logout');
        await reload();
        $('panel').close();
        toast('You are logged out');
      }
    } catch (error) {
      if (error.status === 401) { state.user = null; showLogin(); } else toast(error.message);
    }
  });

  return { showCheckout };
}
