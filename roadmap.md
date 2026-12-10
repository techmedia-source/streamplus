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
- [ ] Specifica dell'Agent (quando verrà scritto): a ogni ciclo riuscito scrive agents.last_poll_at, hub_status e hub_last_error; scrive la miniatura e preview_updated_at; scrive inputs.state secondo src/contracts/agent-contract.ts.

Fatto: freschezza degli ingressi da agents.last_poll_at (grigio oltre 10 s), agents.hub_status e hub_last_error, "StreamHub non risponde", contratto src/contracts/agent-contract.ts (liveInfo, links, streamStats dell'API 3.3.0 più la sezione dell'Agent), perdita residua sul gruppo ip per intervalli con media su 10 s, simulatore e dettaglio sul contratto, "Agent non ancora installato" con link per owner e admin e pagina segnaposto "Procedura guidata in arrivo".

- [ ] Procedura guidata di installazione dell'Agent in Impostazioni → StreamHub: prompt 7 (oggi c'è la pagina segnaposto).
- [ ] Verificare con una risposta vera dello StreamHub che il gruppo ip di streamStats sia quello giusto per la perdita residua: serve l'Agent vero o un esempio di risposta dall'utente.
- [ ] Rigenerare la API key di StreamHub (comparsa in chiaro in chat): la fa l'utente su StreamHub.

In attesa del "procedi" dell'utente (piano già presentato):

- [ ] "Agent in avvio" quando hub_status è vuoto.
- [ ] Simulatore: pulsanti per ogni guasto con il proprio "ripristina" (Agent muto, StreamHub non risponde, auth_error, link degradato, perdita residua alta, caduta della diretta, unità disconnessa).
- [ ] Contratto: letture della finestra di 10 s solo in memoria; in inputs.state solo perdita residua e classe di qualità, al cambio di classe o al massimo ogni 5 s.
- [ ] Prompt 4, Dettaglio ingresso: anteprima e VU meter dal canale preview:{input_id}, watch_sessions, grafico 5 minuti da link_samples, parametri live, comandi con stato in tempo reale, pulsanti nascosti per ruolo.
- [ ] Verificare con lo StreamHub vero a quale registrazione (unità o StreamHub) si riferisce lo stato riportato per un ingresso: si parte assumendo StreamHub.
