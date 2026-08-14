# Zapnutí nahrávání přes web (jednorázově, ~15 minut)

Web je statický (GitHub Pages), takže nahrávání fotek od kamarádů zajišťuje
malý „worker" na Cloudflare (zdarma). Worker drží GitHub token a ukládá fotky
rovnou do repozitáře — kamarádi nepotřebují GitHub účet, jen heslo.

## 1. GitHub token

1. Jdi na <https://github.com/settings/personal-access-tokens/new>
2. Token name: `012-life-upload` · Expiration: 1 rok (pak obnovit)
3. Repository access: **Only select repositories** → `Kompicka/012-life`
4. Permissions → Repository permissions → **Contents: Read and write**
5. Generate token a zkopíruj ho (uvidíš ho jen jednou).

## 2. Cloudflare worker

1. Založ zdarma účet na <https://dash.cloudflare.com/sign-up> (stačí e-mail).
2. V terminálu ve složce `worker/`:

   ```
   npx wrangler login          # otevře prohlížeč, potvrď
   npx wrangler deploy         # nasadí worker, vypíše URL
   npx wrangler secret put GH_TOKEN          # vlož GitHub token z kroku 1
   npx wrangler secret put UPLOAD_PASSWORD   # heslo, které dáš kamarádům
   npx wrangler secret put ADMIN_PASSWORD    # jiné heslo jen pro tebe (admin.html)
   ```

3. `wrangler deploy` vypíše URL typu
   `https://012-life-upload.<něco>.workers.dev` — zkopíruj ji.

## 3. Propojení se stránkou

1. Otevři `site/js/config.js` a vlož URL workeru:

   ```js
   WORKER_URL: "https://012-life-upload.<něco>.workers.dev",
   ```

2. Commitni a pushni — hotovo. Na webu začne fungovat tlačítko „+"
   (nahrávání pro kamarády s UPLOAD_PASSWORD) a ukládání jmen na `admin.html`
   (s ADMIN_PASSWORD).

## Kontrola

- `https://…workers.dev/health` musí vrátit `{"ok":true}`.
- Nahraj zkušební fotku přes web — do pár minut se objeví v repu ve složce
  `parties/…` a web se sám přestaví (záložka Actions na GitHubu).

## Poznámky

- Bez workeru web normálně funguje, jen tlačítko „+" ukazuje vzkaz
  „pošli fotky Ondrovi".
- Hesla jdou kdykoli změnit: `npx wrangler secret put UPLOAD_PASSWORD`.
- Token má přístup jen k tomuto jednomu repu a jen k obsahu (Contents).
