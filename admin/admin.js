import { api, esc, formatMoney, picture } from '/api.js';

const $ = (id) => document.getElementById(id);
const statuses = ['pending', 'confirmed', 'shipped', 'delivered', 'cancelled'];
let settings;
let me;
let rows = [];

const money = (n, currency = settings.currency) => formatMoney(n, currency);
const orderCount = (n) => `${n} ${n === 1 ? 'order' : 'orders'}`;
const day = (iso) => new Date(iso).toLocaleDateString();
const checked = (on) => (on ? 'checked' : '');
const input = (label, name, value = '', attrs = 'required', cls = '') => `<label class="${cls}">${label}<input name="${name}" value="${esc(value)}" ${attrs}></label>`;
const options = (list, current) => list.map((o) => `<option ${o === current ? 'selected' : ''}>${o}</option>`).join('');
const table = (heads, body, empty) => (body.length
  ? `<div class="table"><table><thead><tr>${heads.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${body.join('')}</tbody></table></div>`
  : `<div class="table empty">${empty}</div>`);

let toastTimer;
function toast(message) {
  if ($('toast').matches(':popover-open')) $('toast').hidePopover();
  $('toast').showPopover();
  $('toast').textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').hidePopover(), 3000);
}

let onSave;
function edit(title, body, save) {
  $('editor-title').textContent = title;
  $('editor-body').innerHTML = body;
  $('editor-form').querySelector('.error').textContent = '';
  $('editor-save').hidden = !save;
  onSave = save;
  $('editor').showModal();
}

const pages = {
  dashboard: { title: 'Dashboard', render: renderDashboard },
  orders: { title: 'Orders', actions: '<a class="btn plain" href="/api/admin/orders.csv" download>Export CSV</a>', render: renderOrders },
  products: { title: 'Products', actions: '<button class="btn" type="button" data-act="new-product">Add product</button>', render: renderProducts },
  customers: { title: 'Customers', render: renderCustomers },
  coupons: { title: 'Coupons', actions: '<button class="btn" type="button" data-act="new-coupon">Add coupon</button>', render: renderCoupons },
  reviews: { title: 'Reviews', render: renderReviews },
  settings: { title: 'Settings', actions: '<a class="btn plain" href="/api/admin/subscribers.csv" download>Newsletter emails</a>', render: renderSettings },
};
const current = () => (Object.hasOwn(pages, location.hash.slice(1)) ? location.hash.slice(1) : 'dashboard');

async function show() {
  const name = current();
  const page = pages[name];
  $('nav').innerHTML = Object.entries(pages).map(([key, p]) => `<a href="#${key}" ${key === name ? 'aria-current="page"' : ''}>${p.title}</a>`).join('');
  $('title').textContent = page.title;
  $('actions').innerHTML = page.actions ?? '';
  try {
    const data = name === 'settings' ? null : await api('GET', `admin/${name}`);
    if (name !== current()) return;
    rows = Array.isArray(data) ? data : [];
    page.render(data);
  } catch (error) { failed(error); }
}

function failed(error) {
  if (error.status === 401 || error.status === 403) return showLogin();
  toast(error.message);
}

function renderDashboard(d) {
  const top = Math.max(...d.days.map((x) => x.total), 1);
  $('view').innerHTML = `
    <div class="stats">
      <a href="#orders">Sales today<strong>${money(d.today.revenue)}</strong><span class="muted">${orderCount(d.today.orders)}</span></a>
      <a href="#orders">Last 30 days<strong>${money(d.month.revenue)}</strong><span class="muted">${orderCount(d.month.orders)}</span></a>
      <a href="#orders">Waiting for you<strong>${d.pending}</strong><span class="muted">pending orders</span></a>
      <a href="#customers">Customers<strong>${d.customers}</strong><span class="muted">${d.pendingReviews} reviews to approve</span></a>
    </div>
    <div class="cols">
      <section class="panel"><h2>Sales, last 14 days (UTC)</h2><div class="bars">${d.days.map((x) => `<div title="${x.day}: ${esc(money(x.total))}"><i style="height:${(x.total / top) * 85}%"></i>${Number(x.day.slice(8))}</div>`).join('')}</div></section>
      <section class="panel list"><h2>Best sellers</h2>${d.best.map((b) => `<p><span>${esc(b.name)}</span><strong>${b.qty}</strong></p>`).join('') || '<span class="muted">No sales yet.</span>'}</section>
    </div>
    <div class="cols"><section class="panel list"><h2>Low stock</h2>${d.lowStock.map((p) => `<p><span>${esc(p.name)}</span><strong class="low">${p.stock} left</strong></p>`).join('') || '<span class="muted">Everything is well stocked.</span>'}</section></div>`;
}

function withFilter(placeholder, draw, extra = '') {
  $('view').innerHTML = `<div class="filters"><input type="search" id="filter" placeholder="${placeholder}" aria-label="${placeholder}">${extra}</div><div id="rows"></div>`;
  const update = () => {
    const words = $('filter').value.toLowerCase();
    $('rows').innerHTML = draw(rows.filter((r) => JSON.stringify(r).toLowerCase().includes(words)));
  };
  $('view').querySelectorAll('.filters > *').forEach((el) => el.addEventListener('input', update));
  update();
}

function renderOrders() {
  withFilter('Search orders', (list) => {
    const status = $('status-filter').value;
    return table(['Order', 'Date', 'Customer', 'Total', 'Payment', 'Status', ''], list.filter((o) => !status || o.status === status).map((o) => `<tr>
      <td><strong>${esc(o.number)}</strong></td><td>${day(o.created_at)}</td><td>${esc(o.name)}<br><span class="muted">${esc(o.phone)}</span></td>
      <td>${money(o.total, o.currency)}</td><td>${o.payment === 'cash' ? 'Cash' : 'WhatsApp'}</td>
      <td><select data-status="${o.id}" aria-label="Status of ${esc(o.number)}" ${o.status === 'cancelled' ? 'disabled' : ''}>${options(statuses, o.status)}</select></td>
      <td class="act"><button class="link" type="button" data-act="view-order" data-id="${o.id}">View</button></td></tr>`), 'No orders to show.');
  }, `<select id="status-filter" aria-label="Filter by status"><option value="">All statuses</option>${options(statuses)}</select>`);
}

function viewOrder(o) {
  edit(`Order ${o.number}`, `<div class="list">
    <p><span>${esc(o.name)}</span><span>${esc(o.phone)}</span></p><p><span>${esc(o.address)}, ${esc(o.city)}</span><span>${esc(o.email)}</span></p>
    ${o.note ? `<p><span>Note: ${esc(o.note)}</span></p>` : ''}
    ${o.items.map((i) => `<p><span>${i.qty} × ${esc(i.name)}</span><span>${money(i.price * i.qty, o.currency)}</span></p>`).join('')}
    ${o.discount ? `<p><span>Discount (${esc(o.coupon)})</span><span>-${money(o.discount, o.currency)}</span></p>` : ''}
    <p><span>Delivery</span><span>${money(o.delivery, o.currency)}</span></p><p><strong>Total</strong><strong>${money(o.total, o.currency)}</strong></p></div>`);
}

function renderProducts() {
  withFilter('Search products', (list) => table(['', 'Product', 'Price', 'Stock', 'Shown', ''], list.map((p) => `<tr>
    <td><div class="thumb">${picture(p).replace('<img ', '<img class="thumb" ')}</div></td><td><strong>${esc(p.name)}</strong><br><span class="muted">${esc(p.category)}</span></td>
    <td>${money(p.price)}</td><td class="${p.stock <= 5 ? 'low' : ''}">${p.stock}</td><td>${p.active ? 'Yes' : 'Hidden'}</td>
    <td class="act"><button class="link" type="button" data-act="edit-product" data-id="${p.id}">Edit</button><button class="link" type="button" data-act="delete" data-path="products" data-id="${p.id}">Delete</button></td></tr>`), 'No products to show.'));
}

function editProduct(p) {
  const v = p ?? { stock: 0, active: true, image: '' };
  edit(p ? 'Edit product' : 'Add product', `<div class="fields">
    ${input('Name', 'name', v.name, 'maxlength="200" required', 'wide')}
    ${input('Category', 'category', v.category, 'list="categories" maxlength="40" required')}<datalist id="categories">${[...new Set(rows.map((r) => r.category))].map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
    ${input('Stock', 'stock', v.stock, 'type="number" min="0" step="1" required')}
    ${input(`Price (${settings.currency})`, 'price', v.price, 'type="number" min="0.01" step="0.01" required')}
    ${input('Old price (optional)', 'was', v.was ?? '', 'type="number" min="0.01" step="0.01"')}
    <label class="wide">Description<textarea name="about" rows="3" maxlength="2000">${esc(v.about)}</textarea></label>
    <label class="wide">Photo (PNG, JPEG or WebP, up to 5 MB)<input type="file" name="photo" accept="image/png,image/jpeg,image/webp"></label>
    <label class="check"><input type="checkbox" name="deal" ${checked(v.deal)}>Show in today's deals</label>
    <label class="check"><input type="checkbox" name="active" ${checked(v.active)}>Show in store</label>
    ${v.image ? '<label class="check"><input type="checkbox" name="remove">Remove current photo</label>' : ''}</div>`, async (f) => {
    const photo = f.get('photo');
    let image = f.has('remove') ? '' : v.image;
    if (photo.size) ({ image } = await api('POST', 'admin/upload', photo));
    await api(p ? 'PUT' : 'POST', `admin/products${p ? `/${p.id}` : ''}`, {
      name: f.get('name'), category: f.get('category'), about: f.get('about'), image, price: Number(f.get('price')),
      was: f.get('was') ? Number(f.get('was')) : null, stock: Number(f.get('stock')), deal: f.has('deal'), active: f.has('active'),
    });
  });
}

function renderCustomers() {
  withFilter('Search customers', (list) => table(['Name', 'Contact', 'Orders', 'Joined', 'Role', ''], list.map((u) => `<tr>
    <td><strong>${esc(u.name)}</strong></td><td>${esc(u.email)}<br><span class="muted">${esc(u.phone)}</span></td><td>${u.orders}</td><td>${day(u.created_at)}</td><td>${u.role}</td>
    <td class="act">${u.id === me.id ? '<span class="muted">You</span>' : `<button class="link" type="button" data-act="role" data-id="${u.id}">${u.role === 'admin' ? 'Remove admin' : 'Make admin'}</button><button class="link" type="button" data-act="reset" data-id="${u.id}">Reset password</button>`}</td></tr>`), 'No customers to show.'));
}

function renderCoupons() {
  $('view').innerHTML = table(['Code', 'Discount', 'Minimum spend', 'Used', 'Expires', 'Active', ''], rows.map((c) => `<tr>
    <td><strong>${esc(c.code)}</strong></td><td>${c.type === 'percent' ? `${c.value}%` : money(c.value)}</td><td>${c.min_total ? money(c.min_total) : 'None'}</td>
    <td>${c.used}${c.max_uses ? ` of ${c.max_uses}` : ''}</td><td>${c.expires_on ?? 'Never'}</td><td>${c.active ? 'Yes' : 'No'}</td>
    <td class="act"><button class="link" type="button" data-act="edit-coupon" data-id="${c.id}">Edit</button><button class="link" type="button" data-act="delete" data-path="coupons" data-id="${c.id}">Delete</button></td></tr>`), 'No coupons yet. Add one to run a promotion.');
}

function editCoupon(c) {
  const v = c ?? { type: 'percent', active: true, min_total: 0 };
  edit(c ? 'Edit coupon' : 'Add coupon', `<div class="fields">
    ${input('Code', 'code', v.code, 'maxlength="40" pattern="[A-Za-z0-9_\\-]+" required', 'wide')}
    <label>Type<select name="type"><option value="percent" ${v.type === 'percent' ? 'selected' : ''}>Percent off</option><option value="fixed" ${v.type === 'fixed' ? 'selected' : ''}>Amount off</option></select></label>
    ${input('Value', 'value', v.value, 'type="number" min="0.01" step="0.01" required')}
    ${input('Minimum spend', 'min_total', v.min_total, 'type="number" min="0" step="0.01"')}
    ${input('Maximum uses (optional)', 'max_uses', v.max_uses ?? '', 'type="number" min="1" step="1"')}
    ${input('Last day (optional)', 'expires_on', v.expires_on ?? '', 'type="date"')}
    <label class="check"><input type="checkbox" name="active" ${checked(v.active)}>Active</label></div>`, (f) => api(c ? 'PUT' : 'POST', `admin/coupons${c ? `/${c.id}` : ''}`, {
    code: f.get('code'), type: f.get('type'), value: Number(f.get('value')), min_total: Number(f.get('min_total')),
    max_uses: f.get('max_uses') ? Number(f.get('max_uses')) : null, expires_on: f.get('expires_on'), active: f.has('active'),
  }));
}

function renderReviews() {
  $('view').innerHTML = table(['Product', 'Customer', 'Rating', 'Review', 'Status', ''], rows.map((r) => `<tr>
    <td>${esc(r.product)}</td><td>${esc(r.customer)}</td><td>${r.rating} / 5</td><td class="quote">${esc(r.body)}</td><td>${r.status}</td>
    <td class="act"><button class="link" type="button" data-act="review" data-id="${r.id}">${r.status === 'pending' ? 'Approve' : 'Hide'}</button><button class="link" type="button" data-act="delete" data-path="reviews" data-id="${r.id}">Delete</button></td></tr>`), 'No reviews yet.');
}

function renderSettings() {
  const s = settings;
  $('view').innerHTML = `
    <form class="panel" data-form="settings"><p class="error" role="alert"></p><div class="fields">
      ${input('Store name', 'storeName', s.storeName, 'maxlength="60" required')}
      <label>Currency<select name="currency">${Intl.supportedValuesOf('currency').map((c) => `<option value="${c}" ${c === s.currency ? 'selected' : ''}>${c} - ${esc(new Intl.DisplayNames('en', { type: 'currency' }).of(c))}</option>`).join('')}</select></label>
      <p class="wide muted">Changing the currency does not convert prices. Update your product prices, delivery fee and coupons afterwards.</p>
      ${input('Delivery fee', 'deliveryFee', s.deliveryFee, 'type="number" min="0" step="0.01" required')}
      ${input('Free delivery on orders over', 'freeOver', s.freeOver, 'type="number" min="0" step="0.01" required')}
      ${input('WhatsApp number with country code (optional)', 'whatsapp', s.whatsapp, 'placeholder="254712345678"')}
      ${input('Support email (optional)', 'supportEmail', s.supportEmail, 'type="email"')}
      ${input('Banner title', 'heroTitle', s.heroTitle, 'maxlength="80" required', 'wide')}
      ${input('Banner text', 'heroText', s.heroText, 'maxlength="200" required', 'wide')}
      ${input('Last day of current deals (optional, shows a countdown)', 'dealsEnd', s.dealsEnd, 'type="date"', 'wide')}
      </div><p style="margin-top:18px"><button class="btn">Save settings</button></p></form>
    <form class="panel" data-form="password" style="margin-top:14px"><h2>Change your password</h2><p class="error" role="alert"></p><div class="fields">
      ${input('Current password', 'current', '', 'type="password" autocomplete="current-password" required')}
      ${input('New password', 'password', '', 'type="password" autocomplete="new-password" minlength="8" required')}
      </div><p style="margin-top:18px"><button class="btn">Change password</button></p></form>`;
}

const actions = {
  'new-product': () => editProduct(),
  'edit-product': (el, row) => editProduct(row),
  'new-coupon': () => editCoupon(),
  'edit-coupon': (el, row) => editCoupon(row),
  'view-order': (el, row) => viewOrder(row),
  delete: async (el) => {
    if (!confirm('Delete this permanently?')) return;
    await api('DELETE', `admin/${el.dataset.path}/${el.dataset.id}`);
    toast('Deleted');
    await show();
  },
  role: async (el, row) => {
    const role = row.role === 'admin' ? 'customer' : 'admin';
    if (!confirm(role === 'admin' ? `Give ${row.name} full control of the store?` : `Remove admin access from ${row.name}?`)) return;
    await api('PATCH', `admin/customers/${row.id}`, { role });
    await show();
  },
  reset: async (el, row) => {
    if (!confirm(`Reset the password for ${row.name}? Their current one will stop working.`)) return;
    const { password } = await api('POST', `admin/customers/${row.id}/password`);
    edit('New password', `<p>Send this to ${esc(row.email)}. It is only shown once.</p><p style="margin-top:12px;font-size:1.3rem"><strong>${esc(password)}</strong></p>`);
  },
  review: async (el, row) => {
    await api('PATCH', `admin/reviews/${row.id}`, { status: row.status === 'pending' ? 'approved' : 'pending' });
    await show();
  },
};

document.addEventListener('click', (event) => {
  const el = event.target.closest('[data-act]');
  if (el) Promise.resolve(actions[el.dataset.act](el, rows.find((r) => r.id === Number(el.dataset.id)))).catch(failed);
});

$('view').addEventListener('change', async (event) => {
  const { status: id } = event.target.dataset;
  if (!id) return;
  const { value } = event.target;
  try {
    if (value !== 'cancelled' || confirm('Cancel this order? Its items go back into stock, and this cannot be undone.')) {
      await api('PATCH', `admin/orders/${id}`, { status: value });
      rows.find((r) => r.id === Number(id)).status = value;
      event.target.disabled = value === 'cancelled';
      toast('Order updated');
    } else event.target.value = rows.find((r) => r.id === Number(id)).status;
  } catch (error) {
    failed(error);
    await show();
  }
});

async function submit(form, work) {
  const button = form.querySelector('.btn:not([type=button])');
  form.querySelector('.error').textContent = '';
  button.disabled = true;
  try { await work(new FormData(form)); } catch (error) { form.querySelector('.error').textContent = error.message; } finally { button.disabled = false; }
}

$('editor-form').addEventListener('submit', (event) => {
  event.preventDefault();
  submit(event.target, async (f) => {
    await onSave(f);
    $('editor').close();
    toast('Saved');
    await show();
  });
});
$('editor-close').addEventListener('click', () => $('editor').close());

$('view').addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.target;
  submit(form, async (f) => {
    const data = Object.fromEntries(f);
    if (form.dataset.form === 'settings') {
      settings = await api('PUT', 'admin/settings', { ...data, deliveryFee: Number(data.deliveryFee), freeOver: Number(data.freeOver) });
      $('store-name').textContent = settings.storeName;
      toast('Settings saved');
    } else {
      await api('POST', 'me/password', data);
      form.reset();
      toast('Password changed');
    }
  });
});

function showLogin() {
  if ($('editor').open) $('editor').close();
  $('layout').hidden = true;
  $('login').hidden = false;
}

async function start() {
  const store = await api('GET', 'store');
  if (store.user?.role !== 'admin') return showLogin();
  ({ settings, user: me } = store);
  $('store-name').textContent = settings.storeName;
  $('login').hidden = true;
  $('layout').hidden = false;
  await show();
}

$('login-form').addEventListener('submit', (event) => {
  event.preventDefault();
  submit(event.target, async (f) => {
    const user = await api('POST', 'login', Object.fromEntries(f));
    if (user.role !== 'admin') throw new Error('This account is not an admin');
    event.target.reset();
    await start();
  });
});
$('logout').addEventListener('click', () => api('POST', 'logout').then(showLogin).catch(failed));
addEventListener('hashchange', show);
start().catch((error) => { showLogin(); toast(error.message); });
