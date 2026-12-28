/* Телефон спортсмена: разобрать личную ссылку и зашифровать ответ — кодом сайта (asp-crypto.js). */
const fs = require('fs'), path = require('path');
globalThis.window = globalThis;
(0, eval)(fs.readFileSync(path.join(process.argv[2], 'asp-crypto.js'), 'utf8'));
const C = globalThis.ASPCrypto;
(async () => {
  const out = [];
  for (const x of JSON.parse(fs.readFileSync(0, 'utf8'))) {
    const inv = C.parseInvite('#' + x.hash);
    const reply = Object.assign({ v: 1, t: inv.teamId, a: inv.athleteId }, x.reply);
    const blob = await C.seal(inv.key, reply, C.aadFor(inv.teamId, inv.athleteId));
    out.push({ name: inv.name, body: { team: inv.teamId, athlete: inv.athleteId, blob } });
  }
  process.stdout.write(JSON.stringify(out));
})().catch(e => { console.error(e); process.exit(1); });
