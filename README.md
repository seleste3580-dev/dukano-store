# Dukano store

A responsive ecommerce landing page in plain HTML, CSS and JavaScript, with no build step.

Live site: https://seleste3580-dev.github.io/dukano-store/

It has product search, department filters, sorting, daily deals, quick view, saved products and a cart that is remembered in the browser.

This is a demo storefront. Products, prices and ratings are samples. Checkout and the newsletter form are not connected to a backend.

## Run it

```sh
npm start   # http://localhost:8080
npm test
```

## Change it

- Products, prices and artwork: `site/products.js`
- Delivery fee and free delivery limit: `site/store.js` (the page text is in `site/index.html`)
- Currency: `money` in `site/app.js`
- Colours: the variables at the top of `site/styles.css`

Every push to `main` runs the tests and deploys `site/` to GitHub Pages.
