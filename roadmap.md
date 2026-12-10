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
- [ ] Specifica dell'Agent (quando verrà scritto): a ogni ciclo riuscito scrive agents.last_poll_at, hub_status e hub_last_error; scrive la miniatura e preview_updated_at; scrive inputs.state secondo src/contracts/agent-contract.ts (al cambio di classe o al massimo ogni 5 s); invia l'anteprima su preview:{input_id} solo con una sessione di visione aperta; esegue i comandi elencati in COMMAND.

Fatto: freschezza degli ingressi da agents.last_poll_at (grigio oltre 10 s), agents.hub_status e hub_last_error, "StreamHub non risponde", contratto src/contracts/agent-contract.ts (liveInfo, links, streamStats dell'API 3.3.0 più la sezione dell'Agent), perdita residua sul gruppo ip per intervalli con media su 10 s, simulatore e dettaglio sul contratto, "Agent non ancora installato" con link per owner e admin e pagina segnaposto "Procedura guidata in arrivo".

- [ ] Procedura guidata di installazione dell'Agent in Impostazioni → StreamHub: prompt 7 (oggi c'è la pagina segnaposto).
- [ ] Verificare con una risposta vera dello StreamHub che il gruppo ip di streamStats sia quello giusto per la perdita residua: serve l'Agent vero o un esempio di risposta dall'utente.
- [ ] Rigenerare la API key di StreamHub (comparsa in chiaro in chat): la fa l'utente su StreamHub.

Fatto: "Agent in avvio" con hub_status vuoto; guasti del simulatore con "ripristina" (Agent muto, StreamHub non risponde, auth_error, link degradato, perdita residua alta, caduta della diretta, unità disconnessa); letture della finestra solo nella memoria della pagina del simulatore; inputs.state al cambio di classe o di stato, altrimenti ogni 5 s; Dettaglio ingresso (anteprima dal vivo e VU meter dal canale preview:{input_id}, sessione di visione, grafico 5 minuti, parametri live, comandi con stato in tempo reale, pulsanti nascosti per ruolo).

- [ ] Prova del Dettaglio ingresso e dei guasti con l'account vero e il Simulatore aperto in un'altra scheda: da qui non si possono aprire sessioni sul Supabase dell'utente.
- [ ] Verificare con lo StreamHub vero a quale registrazione (unità o StreamHub) si riferisce lo stato riportato per un ingresso: oggi si assume StreamHub.
- [ ] Simulatore: lo stato "in esecuzione" non viene simulato (i comandi passano da in coda a fatto o fallito).

Fatto (prompt 5): schermata Regia (matrice ingressi attivi × uscite per tipo, foglio di conferma, comandi route.sdi e route.ip, uscite bloccate con lucchetto, NDI in sola lettura con "comando non ancora disponibile", solo owner, admin e regia; su telefono un tipo di uscita alla volta); Registro in Altro (filtri nell'indirizzo, pagine da 50, esportazione CSV, immutabile; nella RLS owner, admin e regia vedono tutto, gli operatori solo i propri comandi, i viewer nulla); simulatore con 4 SDI (una bloccata), 2 NDI, 2 IP e instradamenti.

- [ ] Prova di Regia e Registro con l'account vero e il Simulatore aperto: da qui non si possono aprire sessioni sul Supabase dell'utente. Se esiste già uno StreamHub finto, va rimosso e ricreato per avere le nuove uscite.
- [ ] Comando route.ndi per le uscite NDI: attende la verifica sull'apparato reale.
- [ ] Verificare con lo StreamHub vero le chiamate di instradamento (playStream per SDI con l'identificativo dell'uscita, playIPStream per IP con il nome dell'uscita) e i codici di stato delle uscite.
- [ ] Registro azioni completo (inviti, ruoli, MFA) previsto dalla specifica: non richiesto finora.

Fatto (10 dicembre 2026): correzioni al Registro (comandi conservati quando si cancella ingresso o StreamHub, fotografia dei nomi all'invio, pulizia automatica oltre 12 mesi alle 03:14 UTC, apostrofo nel CSV, "scaduto" solo se ancora in coda); immagine coordinata v1.0 (logo, icone della scheda e dell'app, logo vivo nella cornice e nella scheda del browser, sezione Marchio nel catalogo).

- [ ] Comando fermo "in esecuzione": se l'Agent si blocca a metà resta così senza limite; l'Agent vero dovrà scrivere un esito al riavvio.
- [ ] Conferma dell'utente: punto del logo nel tema chiaro con il rosso del tema chiaro (#C4221A) invece del rosso del PDF; logo vivo attivo sia nell'app sia nell'icona della scheda.
- [ ] Prova di logo vivo e Registro con l'account vero: da qui non si possono aprire sessioni sul Supabase dell'utente.

## In attesa di "procedi" (10/12/2026)
- [ ] Logo vivo: funzione unica con priorità grigio > rosso+braccio ambra > rosso > verde, con test
- [ ] Comandi "running" da oltre 60 s → failed "Nessun esito dall'Agent" con controllo ogni minuto (indice parziale su running) e allarme "comando senza risposta"; esito tardivo in late_result/late_at, mostrato nel Registro; stessa regola nel simulatore
- [ ] Cancellazione organizzazione: solo owner, sospensione 30 giorni (entrano solo gli owner, export Registro, annullamento; altri vedono "Organizzazione sospesa: contatta l'owner"; database rifiuta comandi, nessun allarme), poi job di cancellazione; ripristino da qualunque owner fino al 30° giorno; email agli owner (avvio, -7 giorni, -1 giorno: serve il dominio email); avvio e ripristino nel Registro
- [ ] Registro: ricerca per nome su input_label e output_label
- [ ] Prompt 6: alert_rules, alerts, push_subscriptions; Web Push VAPID; Edge Function dispatch-alerts; schermata Allarmi con "Ci penso io" e badge; cinque regole di default
