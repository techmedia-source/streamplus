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

In attesa del "procedi" dell'utente (API StreamHub 3.3.0 ricevuta, destinazione del link decisa):

- [ ] Freschezza da agents.last_poll_at (scritto da Agent e simulatore a ogni ciclo riuscito): ingresso grigio oltre 10 s; inputs.updated_at non più aggiornato a ogni ciclo.
- [ ] src/contracts/agent-contract.ts con i tipi di inputs.state (liveInfo, links, streamStats) dall'API 3.3.0; simulatore e dettaglio solo su questi tipi.
- [ ] Agent mai collegato: "Agent non ancora installato"; per owner e admin link a Impostazioni → StreamHub → procedura guidata di quello StreamHub, con pagina segnaposto "Procedura guidata in arrivo" (la procedura vera è il prompt 7); per gli altri ruoli nessun link e testo "chiedi a un admin dell'organizzazione".
- [ ] Da confermare con l'utente: testo "StreamHub non risponde" quando l'Agent è vivo ma il ciclo non riesce; gruppo di streamStats su cui calcolare la perdita residua (proposto: ip).
