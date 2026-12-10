# Roadmap

Fatto: accesso (password, link via email, recupero password), organizzazioni, ruoli con regole nel database, primo accesso, selettore di organizzazione, inviti con link, app di autenticazione, catalogo per owner e admin, tabelle operative con regole sui comandi, Realtime, Simulatore (solo sviluppo, owner e admin; scrive solo su StreamHub con is_simulated), soglie di qualità per organizzazione, sessioni di visione a 20 secondi, funzioni dei permessi isolate. Indirizzo di ritorno dell'anteprima aggiunto dall'utente in Supabase (Authentication → URL Configuration).

- [ ] Prova completa con un account vero (registrazione, conferma email, creazione organizzazione, codice, invito accettato): attende la prima registrazione dell'utente; da qui non si possono creare sessioni sul suo Supabase.
- [ ] Email di invito automatiche: attende la configurazione del dominio email.
- [ ] Service worker per l'uso offline (passo dedicato, con la skill PWA).
- [ ] Prova del Simulatore con l'account vero dell'utente (ciclo ogni 2 secondi e comando di prova completato in tempo reale): da qui non si possono aprire sessioni sul suo Supabase.
- [ ] Regola di conservazione per link_samples quando arriverà l'Agent vero (non richiesta finora).
- [ ] Schermata per modificare le soglie di qualità (owner e admin): non richiesta finora, le soglie si tarano nel pilota.

Schermata Dirette fatta: lista ordinata, multiviewer 2x2/3x3/4x4, filtri nell'indirizzo, banner Agent oltre 15 s, schede grigie oltre 10 s, aggiornamento in tempo reale, dettaglio unico (pannello 400 px da 1024 px, pagina su telefono) con area comandi vuota, miniature dal bucket privato previews, miniature finte dal simulatore ogni 5 s, catalogo aggiornato.

- [ ] Prova della schermata Dirette con l'account vero e il Simulatore aperto: da qui non si possono aprire sessioni sul Supabase dell'utente.
- [ ] Comandi nel dettaglio dell'ingresso e sessioni di visione (watch_sessions) all'apertura del dettaglio: prompt 4.
- [ ] Specifica dell'Agent: aggiornare updated_at di ogni ingresso a ogni ciclo, scrivere la miniatura e preview_updated_at, e definire la forma di inputs.state (bitrate, latenza, link) che il dettaglio legge.
