export const FREE_DELIVERY_OVER = 50;
export const DELIVERY_FEE = 4.99;

export const discount = (p) => Math.round((1 - p.price / p.was) * 100);

const sorters = {
  popular: (a, b) => b.sold - a.sold,
  low: (a, b) => a.price - b.price,
  high: (a, b) => b.price - a.price,
  discount: (a, b) => discount(b) - discount(a),
};

export function findProducts(products, { category = 'All', query = '', sort = 'popular', only = null } = {}) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return products
    .filter((p) => category === 'All' || p.category === category)
    .filter((p) => !only || only.includes(p.id))
    .filter((p) => {
      const text = `${p.name} ${p.category} ${p.about}`.toLowerCase();
      return words.every((word) => text.includes(word));
    })
    .sort(sorters[sort]);
}

export function cartTotals(products, cart) {
  const lines = products.filter((p) => cart[p.id] > 0).map((p) => ({ ...p, qty: cart[p.id] }));
  const count = lines.reduce((sum, l) => sum + l.qty, 0);
  const subtotal = lines.reduce((sum, l) => sum + l.qty * l.price, 0);
  const delivery = count === 0 || subtotal > FREE_DELIVERY_OVER ? 0 : DELIVERY_FEE;
  return { lines, count, subtotal, delivery, total: subtotal + delivery };
}
