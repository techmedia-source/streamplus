# Roadmap

Fatto: accesso (password, link via email, recupero password), organizzazioni, ruoli con regole nel database, primo accesso, selettore di organizzazione, inviti con link, app di autenticazione, catalogo per owner e admin, tabelle operative con regole sui comandi, Realtime, Simulatore (solo sviluppo, owner e admin; scrive solo su StreamHub con is_simulated), soglie di qualità per organizzazione, sessioni di visione a 20 secondi, funzioni dei permessi isolate. Indirizzo di ritorno dell'anteprima aggiunto dall'utente in Supabase (Authentication → URL Configuration).

- [ ] Prova completa con un account vero (registrazione, conferma email, creazione organizzazione, codice, invito accettato): attende la prima registrazione dell'utente; da qui non si possono creare sessioni sul suo Supabase.
- [ ] Email di invito automatiche: attende la configurazione del dominio email.
- [ ] Service worker per l'uso offline (passo dedicato, con la skill PWA).
- [ ] Prova del Simulatore con l'account vero dell'utente (ciclo ogni 2 secondi e comando di prova completato in tempo reale): da qui non si possono aprire sessioni sul suo Supabase.
- [ ] Regola di conservazione per link_samples quando arriverà l'Agent vero (non richiesta finora).
- [ ] Schermata per modificare le soglie di qualità (owner e admin): non richiesta finora, le soglie si tarano nel pilota.

Schermata Dirette (in corso):
- [ ] Miniature: bucket previews, preview_updated_at, regole di lettura, miniature finte dal simulatore ogni 5 s.
- [ ] Regole e test: ordinamento, stato dell'ingresso, Agent oltre 15 s, miniatura oltre 15 s, tastiera.
- [ ] Lettura in tempo reale di ingressi e agent.
- [ ] Lista, multiviewer 2x2/3x3/4x4, filtri, banner Agent, dettaglio (pannello 400 px e pagina telefono).
- [ ] Catalogo, prova su telefono e desktop.
- [ ] Sessioni di visione (watch_sessions) all'apertura del dettaglio: da collegare con i comandi (prompt 4).
