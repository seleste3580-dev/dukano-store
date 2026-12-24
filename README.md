# Dukano store

An ecommerce store with customer accounts, orders and an admin panel. It runs on your own server with Docker and has no third-party runtime packages.

Demo of the storefront, without accounts or ordering: https://seleste3580-dev.github.io/dukano-store/

## What it does

**Customers** can search and filter products, save items, check out as a guest or with an account, use coupons, pay cash on delivery or arrange payment on WhatsApp, track and cancel orders, and review products they have received.

**Admins** get a sales dashboard with low-stock alerts, and can manage products and photos, orders, customers, other admins, coupons, reviews and store settings, including any currency. Orders and newsletter emails can be exported as CSV.

## Put it on your server

You need a Linux server, and a domain whose DNS record points to it. From your own computer:

```sh
./deploy/remote.sh root@SERVER_IP shop.example.com you@example.com
```

Or on the server itself:

```sh
git clone https://github.com/seleste3580-dev/dukano-store.git /opt/dukano-store
cd /opt/dukano-store
sudo ./deploy/install.sh shop.example.com you@example.com
```

This installs Docker if needed, starts the store and prints your admin password once. If ports 80 and 443 are free, HTTPS is set up for you. If another web server is using them, the script leaves it alone and prints the few lines to add to it.

The admin panel is at `https://shop.example.com/admin/`.

| Task | Command |
| --- | --- |
| Update to the latest code | `./deploy/update.sh` |
| Back up now | `./deploy/backup.sh` |
| Restore a backup | `./deploy/restore.sh backups/FILE.tar.gz` |
| Reset a forgotten admin password | `./deploy/reset-admin.sh you@example.com` |
| See the logs | `docker compose logs -f app` |

Backups are kept in `backups/` on the same server. Copy them somewhere else too.

## Before you open

- Replace the sample products, and set the store name, currency and delivery fee in Settings.
- Check the delivery, returns and warranty wording in `site/index.html`. It is sample text.
- The store does not send emails or take online payments yet.

## Develop

Needs Node 22.13 or newer.

```sh
npm start                              # http://localhost:8080
node server/admin.js you@example.com   # create an admin
npm test
```

`site/` is the storefront, `admin/` the admin panel and `server/` the API and database. Every push to `main` tests all of it, including the deployment scripts, then publishes the demo to GitHub Pages. It does not deploy to your server.
