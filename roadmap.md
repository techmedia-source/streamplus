# Roadmap

In attesa di: collegamento del progetto Supabase dell'utente a questo progetto (Settings → General → External Supabase → Connect). Finché manca, nessuno dei punti sotto è realizzabile.

- [ ] Accesso: email+password, magic link, recupero password; controllo di accesso su `src/routes/_authenticated.tsx`.
- [ ] Codice da app di autenticazione obbligatorio per owner e admin; due app registrabili; reset da parte di un owner dopo conferma.
- [ ] Tabelle `organizations`, `memberships` (ruoli owner, admin, regia, operatore, viewer), `profiles` (nome, lingua, tema, ultima organizzazione), con RLS.
- [ ] Regole nel database: almeno un owner per organizzazione; un admin non modifica né rimuove un owner; nessuno cambia il proprio ruolo; un admin invita fino ad admin, solo un owner nomina un owner.
- [ ] Onboarding: chi si registra senza invito crea la propria organizzazione e ne diventa owner.
- [ ] Selettore di organizzazione in alto (solo con più organizzazioni), ultima scelta salvata nel profilo.
- [ ] Inviti con link da copiare: monouso, 7 giorni, validi solo per l'email invitata, con ruolo. Email di invito dopo la configurazione del dominio.
- [ ] Catalogo per gli admin sul sito pubblicato: passare il ruolo a `canViewCatalog` in `src/lib/catalog-access.functions.ts`.
- [ ] Service worker per l'uso offline (passo dedicato).
