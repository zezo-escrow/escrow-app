const fs = require('fs');
const B = 'http://localhost:8099';
async function auth(name) {
  let r = await fetch(B + '/api/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, password: 'pass1234' }) });
  if (r.status === 409) r = await fetch(B + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, password: 'pass1234' }) });
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  return cookie;
}
async function offer(cookie, payload) {
  const r = await fetch(B + '/api/offers', { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(payload) });
  return r.json();
}
(async () => {
  const middle = await auth('zezo');
  const seller = await auth('seller1');
  const buyer = await auth('buyer1');
  const photo = 'data:image/png;base64,' + fs.readFileSync('/downloads/shots/app-home.png').toString('base64');
  const created = [];
  created.push(await offer(seller, { kind: 'sell', server: 'The Grind', amount: 5000, price: 450, contact: 'discord: seller1', photo }));
  created.push(await offer(seller, { kind: 'sell', server: 'Electus', amount: 20000, price: 1750, contact: 'discord: seller1' }));
  created.push(await offer(buyer, { kind: 'buy', server: 'The Grind', amount: 10000, price: 980, contact: 'wa 0100 000 000', photo }));
  created.push(await offer(buyer, { kind: 'buy', server: 'Electus', amount: 3000, price: 260, contact: 'wa 0100 000 000' }));
  console.log(created.map((o) => `${o.offer?.id}:${o.offer?.kind}:${o.offer?.server}:${o.offer?.photoUrl ? 'photo' : 'no-photo'}${o.error ? ' ERR ' + o.error : ''}`).join('\n'));
})();
