# وساطة السلك — app

Arabic RTL classifieds + escrow app. Node 22, built-in `node:sqlite`, no runtime dependencies.

## Run locally
```
node server.js            # http://localhost:8080
DATA_DIR=/data node server.js
```
First account to register becomes the middleman (role `middle`).

## What is real
- Accounts: register/login with scrypt-hashed passwords, server-side sessions in an httpOnly cookie.
- Offers: sell or buy silk, server, amount, price, contact, optional photo (stored under DATA_DIR/uploads).
- Orders: created against an offer, short code (ZM-XXXX), seller/buyer derived from offer type, single middleman, fee snapshot.
- Statuses: requested -> silk -> paid -> done, plus cancel. Only the middleman advances steps.
- Per-order chat: only the three participants can read or post.
- Every user sees only their own orders; the middleman sees all.

## Data
SQLite file at `$DATA_DIR/escrow.db` and photos at `$DATA_DIR/uploads`.
The filesystem must persist, or the database resets (Render free web services are ephemeral).

## Deploy notes
- Fly.io: needs a card on file for the recurring free allowance; attach a volume at /data.
- Render free: no card, but the disk is ephemeral and free Postgres expires after 30 days.

## النسخة المنشورة

- الرابط: https://escrow-app-gtdb.onrender.com
- استضافة Render على الخطة المجانية: الخدمة بتنام بعد 15 دقيقة بدون استخدام (أول فتح بعد النوم بياخد حوالي دقيقة)، ومفيش قرص دائم، فأي إعادة نشر أو restart بترجع قاعدة البيانات فاضية.
- أول حساب بيتسجل في التطبيق بيبقى الوسيط المسؤول.

## عنوان تاني (لو الشبكة بتحجب onrender.com)

- https://escrow-silk.netlify.app - نفس التطبيق، بيوصل لنفس السيرفر عن طريق بروكسي على Netlify (ملف netlify.toml).
