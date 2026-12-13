# Roadmap

## Titolo e linea della pagina di accesso
- [x] Titolo centrato sul box login e punto rosso da sinistra a destra, con pausa e rispetto delle animazioni ridotte.
- [x] Verificati nel browser titolo centrato, punto da sinistra a destra, pausa/ripresa e movimento ridotto; box allineati e telefono invariato. 15 test video e design system superati.

## Footer della pagina di accesso
- [x] Aggiunto il footer approvato: linea sottile, logo StreamPlus centrato e dicitura TechMedia nelle due lingue, senza gradienti.
- [x] Verificato nel browser su desktop e telefono, nei due temi e in inglese: logo centrato, nessuno sbordamento, video e accesso ancora allineati; 15 test video e design system superati.

## Nuovo video di accesso (13 dicembre 2026)
- [x] Sostituito il video bocciato dal team live con i tre passaggi approvati: «Dirette», «Regia», «Tutto sotto controllo», titoli grandi; italiano e inglese, 8 secondi silenziosi, 443/470 KB.
- [x] Verificati nel browser video reale, pausa/ripresa, cambio lingua, immagine statica senza richiesta del clip con movimento ridotto e leggibilità a 348 px; allineamenti invariati. Test video: 2 superati.

## Allineamento pagina di accesso
- [x] Introduzione a tutta larghezza sopra video e accesso, titolo di accesso allineato al video; dicitura approvata «Il centro di controllo delle tue dirette». Verificati i due temi, telefono, inglese e passaggi registrazione/recupero; 219 test superati.

## Pagina di accesso con video broadcast
- [x] Composizione approvata: presentazione a sinistra, accesso a destra; logo v1.2 separato dal video; funzioni di accesso invariate.
- [x] Video silenzioso di 8 secondi, 165.796 byte, pausa e alternativa statica; riproduzione reale nei due temi, telefono, inglese e mancato caricamento con movimento ridotto verificati. 219 test superati.

## Identità visiva v1.2 (11/12/2026)
- [x] Sostituite le scritte del logo con i sei PNG originali v1.2, nelle versioni verticale, con pay off e orizzontale per entrambi i temi.
- [x] Mantenuti invariati simbolo Orbita, logo vivo, colori, carattere e icone già conformi (tracciati e PNG confrontati con i file forniti); proporzioni, accesso e catalogo verificati visivamente nei due temi, anche sotto 320 px, senza errori nel browser né risposte fallite; 215 test superati.

## Correzione logo ufficiale e pay off
- [x] Scritta originale nelle due disposizioni e nei due temi, mantenendo il logo vivo.
- [x] Pay off ripristinato nelle schermate di accesso a 320 px; sotto la larghezza minima resta il logo senza pay off.
- [x] Verifica visiva di accesso, catalogo nei due temi e Allarmi con barra laterale/intestazione (sessione simulata); 191 test verdi.

Fatto: accesso (password, link via email, recupero password), organizzazioni, ruoli con regole nel database, primo accesso, selettore di organizzazione, inviti con link, app di autenticazione, catalogo per owner e admin, tabelle operative con regole sui comandi, Realtime, Simulatore (solo sviluppo, owner e admin; scrive solo su StreamHub con is_simulated), soglie di qualità per organizzazione, sessioni di visione a 20 secondi, funzioni dei permessi isolate. Indirizzo di ritorno dell'anteprima aggiunto dall'utente in Supabase (Authentication → URL Configuration).

- [ ] Prova completa con un account vero (registrazione, conferma email, creazione organizzazione, codice, invito accettato): attende la prima registrazione dell'utente; da qui non si possono creare sessioni sul suo Supabase.
- [ ] Email di invito automatiche: attende la configurazione del dominio email.
- [ ] Service worker per l'uso offline (passo dedicato, con la skill PWA); oggi esiste solo il piccolo servizio delle notifiche.
- [ ] Prova del Simulatore con l'account vero dell'utente (ciclo ogni 2 secondi e comando di prova completato in tempo reale): da qui non si possono aprire sessioni sul suo Supabase.
- [ ] Regola di conservazione per link_samples quando arriverà l'Agent vero (non richiesta finora).
- [ ] Schermata per modificare le soglie di qualità (owner e admin): non richiesta finora, le soglie si tarano nel pilota.

Schermata Dirette fatta: lista ordinata, multiviewer 2x2/3x3/4x4, filtri nell'indirizzo, banner Agent oltre 15 s, schede grigie oltre 10 s, aggiornamento in tempo reale, dettaglio unico (pannello 400 px da 1024 px, pagina su telefono) con area comandi vuota, miniature dal bucket privato previews, miniature finte dal simulatore ogni 5 s, catalogo aggiornato.

- [ ] Prova della schermata Dirette con l'account vero e il Simulatore aperto: da qui non si possono aprire sessioni sul Supabase dell'utente.
- [ ] Specifica dell'Agent (quando verrà scritto): a ogni ciclo riuscito scrive agents.last_poll_at, hub_status e hub_last_error; scrive la miniatura e preview_updated_at; scrive inputs.state secondo src/contracts/agent-contract.ts (al cambio di classe o al massimo ogni 5 s); invia l'anteprima su preview:{input_id} solo con una sessione di visione aperta; esegue i comandi elencati in COMMAND.

Fatto: freschezza degli ingressi da agents.last_poll_at (grigio oltre 10 s), agents.hub_status e hub_last_error, "StreamHub non risponde", contratto src/contracts/agent-contract.ts (liveInfo, links, streamStats dell'API 3.3.0 più la sezione dell'Agent), perdita residua sul gruppo ip per intervalli con media su 10 s, simulatore e dettaglio sul contratto, "Agent non ancora installato" con link per owner e admin e pagina segnaposto "Procedura guidata in arrivo".

- [ ] Verificare con una risposta vera dello StreamHub che il gruppo ip di streamStats sia quello giusto per la perdita residua: serve l'Agent vero o un esempio di risposta dall'utente.
- [ ] Rigenerare la API key di StreamHub (comparsa in chiaro in chat): la fa l'utente su StreamHub.

Fatto: "Agent in avvio" con hub_status vuoto; guasti del simulatore con "ripristina" (Agent muto, StreamHub non risponde, auth_error, link degradato, perdita residua alta, caduta della diretta, unità disconnessa); letture della finestra solo nella memoria della pagina del simulatore; inputs.state al cambio di classe o di stato, altrimenti ogni 5 s; Dettaglio ingresso (anteprima dal vivo e VU meter dal canale preview:{input_id}, sessione di visione, grafico 5 minuti, parametri live, comandi con stato in tempo reale, pulsanti nascosti per ruolo).

- [ ] Prova del Dettaglio ingresso e dei guasti con l'account vero e il Simulatore aperto in un'altra scheda: da qui non si possono aprire sessioni sul Supabase dell'utente.
- [ ] Verificare con lo StreamHub vero a quale registrazione (unità o StreamHub) si riferisce lo stato riportato per un ingresso: oggi si assume StreamHub.

Fatto (prompt 5): schermata Regia (matrice ingressi attivi × uscite per tipo, foglio di conferma, comandi route.sdi e route.ip, uscite bloccate con lucchetto, NDI in sola lettura con "comando non ancora disponibile", solo owner, admin e regia; su telefono un tipo di uscita alla volta); Registro in Altro (filtri nell'indirizzo, pagine da 50, esportazione CSV, immutabile; nella RLS owner, admin e regia vedono tutto, gli operatori solo i propri comandi, i viewer nulla); simulatore con 4 SDI (una bloccata), 2 NDI, 2 IP e instradamenti.

- [ ] Prova di Regia e Registro con l'account vero e il Simulatore aperto: da qui non si possono aprire sessioni sul Supabase dell'utente. Se esiste già uno StreamHub finto, va rimosso e ricreato per avere le nuove uscite.
- [ ] Comando route.ndi per le uscite NDI: attende la verifica sull'apparato reale.
- [ ] Verificare con lo StreamHub vero le chiamate di instradamento (playStream per SDI con l'identificativo dell'uscita, playIPStream per IP con il nome dell'uscita) e i codici di stato delle uscite.
- [ ] Registro azioni completo (inviti, ruoli, MFA) previsto dalla specifica: non richiesto finora.

Fatto (10 dicembre 2026): correzioni al Registro (comandi conservati quando si cancella ingresso o StreamHub, fotografia dei nomi all'invio, pulizia automatica oltre 12 mesi alle 03:14 UTC, apostrofo nel CSV, "scaduto" solo se ancora in coda); immagine coordinata v1.0 (logo, icone della scheda e dell'app, logo vivo nella cornice e nella scheda del browser, sezione Marchio nel catalogo).

- [ ] Conferma dell'utente: punto del logo nel tema chiaro con il rosso del tema chiaro (#C4221A) invece del rosso del PDF; logo vivo attivo sia nell'app sia nell'icona della scheda.
- [ ] Prova di logo vivo e Registro con l'account vero: da qui non si possono aprire sessioni sul Supabase dell'utente.

Fatto (10 dicembre 2026, sera): logo vivo con regola unica in ordine di priorità; comandi "in esecuzione" da oltre 60 s chiusi dal database come falliti con "Nessun esito dall'Agent" (controllo ogni minuto) ed esito in ritardo conservato a parte; cancellazione dell'organizzazione con sospensione di 30 giorni, ripristino e pulizia giornaliera (03:41 UTC, 04:41 ora italiana); ricerca per nome nel Registro; allarmi (regole, schermata Allarmi con "Ci penso io", numero sulla voce, sei regole di default), notifiche Web Push (pagina Altro → Notifiche con istruzioni iPhone), indirizzo dispatch-alerts; simulatore con stato "in esecuzione", guasto "Comandi senza risposta", esito in ritardo ed eventi di allarme.

- [ ] Email agli owner per la cancellazione (avvio, 7 giorni prima, 1 giorno prima): attende il dominio email; oggi non parte nessuna email e l'app non ne promette.
- [ ] Prova delle notifiche su un telefono vero (iPhone dalla schermata Home, Android): da qui si è potuto verificare solo che la notifica viene cifrata e firmata, non la consegna.
- [ ] Prova di Allarmi, sospensione e cancellazione con l'account vero: da qui non si possono aprire sessioni sul Supabase dell'utente. In particolare il codice "appena inserito" (ultimi 10 minuti) per avviare la cancellazione va provato con una vera app di autenticazione.
- [ ] dispatch-alerts è un indirizzo dell'app (/api/public/dispatch-alerts), non una Edge Function: in questo progetto non se ne possono creare. Funziona sul sito pubblicato (e sull'anteprima per le prove); l'app non è ancora pubblicata.
- [ ] Database Webhook facoltativo su Supabase (tabella alerts, evento INSERT → dispatch-alerts con la chiave di servizio): fa partire le notifiche degli allarmi aperti dal database (comando senza risposta, Agent offline) anche quando nessuno ha l'app aperta. Senza, partono quando almeno un'app è aperta. Lo configura l'utente dopo la pubblicazione.
- [ ] Specifica dell'Agent, in aggiunta: invia gli eventi live.dropped, unit.disconnected, loss.high (con value e duration_s), output.error (con key = uscita) a dispatch-alerts con la chiave di servizio, e payload.resolved = true quando la condizione rientra; scrive lo stato "running" quando prende in carico un comando.
- [ ] Contatto per le notifiche (VAPID_SUBJECT, un indirizzo mailto: dell'organizzazione): oggi si usa l'indirizzo del progetto Supabase.
- [ ] Miniature di un'organizzazione cancellata: i file nel bucket previews restano e vanno eliminati a parte.
- [x] Regole di allarme modificabili in Altro → Impostazioni → Allarmi (11/12/2026).
- [ ] Simulatore: nessun guasto per "uscita in errore"; la prova dei nuovi guasti richiede l'account vero.
- [ ] Conferme dell'utente: "Comando senza risposta" come sesta regola di default; esito in ritardo accettato una sola volta; "Ci penso io" non annullabile e sposta l'allarme nello storico; logo vivo grigio appena uno StreamHub ha dati fermi; Agent offline segnalato dopo 60 s.

## Allarmi e notifiche: in attesa dell'utente (10/12/2026)
- [ ] Caricare su Supabase la Edge Function send-push (versione 2 in Files), impostare i segreti e creare i due Database Webhook.
- [ ] Ricevere la chiave pubblica VAPID e salvarla come VAPID_PUBLIC_KEY: fino ad allora "Attiva le notifiche" dice che non sono configurate.
- [ ] Provare una notifica vera su un telefono e gli allarmi con l'account vero.

## Impostazioni e installazione dell'Agent (11/12/2026)
Fatto: Impostazioni in Altro (StreamHub con stato dell'Agent, firmware, ultimo contatto; aggiunta, modifica, rimozione; procedura guidata con comando docker, token monouso di 30 minuti e attesa che diventa verde; revoca dell'Agent; nomi personalizzati di ingressi e uscite; utenti e ruoli; assegnazione degli ingressi anche dal Dettaglio), registro di amministrazione admin_events con filtro "Comandi / Amministrazione" ed esportazione, file register-agent consegnato.

- [ ] Caricare su Supabase la Edge Function register-agent (in Files) con --no-verify-jwt: la carica l'utente.
- [x] AGENT_IMAGE configurata dopo la pubblicazione dichiarata dall'utente: versione esatta 0.1.0, solo modalità prova.
- [ ] Prova delle Impostazioni con l'account vero e della registrazione con la funzione pubblicata: da qui provate solo con dati finti.
- [ ] Email di invito e avvisi: sempre in attesa del dominio email.

## Interfaccia dell'Agent v1 (11/12/2026)
Documento "StreamPlus — Interfaccia dell'Agent v1": nomi, parametri e codici di errore non si cambiano.

Fatto: funzioni del database (private.agent_from_token, agent_heartbeat, agent_sync_state, agent_report_links, agent_fetch_commands, agent_complete_command, agent_report_event con token nell'intestazione, agent_authorize_preview, agent_commit_preview), avviso Realtime sul canale agents.wake_topic, ingressi riconosciuti da uid, StreamHub in sola lettura fino all'approvazione del firmware (pulsante nelle Impostazioni), tipi nel contratto, simulatore sulle funzioni dell'Agent con token suo, file agent-preview consegnato, 20 test di accettazione superati sul progetto reale (agent-preview provata in locale contro il database reale).

- [ ] Ripubblicare su Supabase la Edge Function agent-preview aggiornata (zip in Files, 11/12/2026: anteprime dal vivo via HTTP di Realtime, x-agent-ip): la pubblica l'utente; poi ripetere il test di accettazione senza AGENT_PREVIEW_URL e verificare che agent_auth_failures registri l'indirizzo vero dell'Agent.
- [ ] Prova del simulatore e dell'approvazione del firmware con l'account vero: da qui il simulatore è stato provato solo dal lato server.
- Confermato dall'utente (11/12/2026): forma di inputs.state, internal_error, ingresso assente segnato scollegato, campioni dei link 24 ore, tolleranze delle anteprime. Corretto: uscita assente in una fotografia completa segnata non presente (outputs.present), mai cancellata; anteprime dal vivo fuori dal database (agent_commit_preview solo miniature); x-agent-ip valido solo con la chiave di servizio.
- Deciso (11/12/2026): nessun firmware certificato per ora, ogni StreamHub vero resta senza comandi finché owner o admin non approva il firmware dalle Impostazioni; register-agent resta com'è pubblicata (401 unauthorized, 410 token_used / token_expired / token_revoked).

## Agent StreamPlus, PROMPT 8 (11/12/2026)
Fatto: programma in /agent (Node 24 LTS, TypeScript strict), modalità prova predefinita, registrazione, battito, stato, link, comandi, eventi, anteprime, canale di avviso, HTTPS con impronta, filtro dei segreti nei log, 42 test con finto StreamHub e finta parte server, Dockerfile, flusso GitHub Actions, README; il comando della procedura guidata porta STREAMPLUS_KEY, --read-only con --tmpfs /tmp:rw,size=16m e le altre opzioni di sicurezza.

Fatto (via libera dell'11/12/2026): agents.dry_run e agents.started_at, agent_heartbeat, agent_report_event con hub.unexpected_response e agent.events_dropped, private.hub_dry_run, commands_block_dry_run (errore agent_dry_run); nell'app etichetta "Modalità prova" e comandi visibili ma disattivati con "StreamHub in modalità prova: comandi non attivi"; comando accettato ma non confermato entro 10 s chiuso come fallito con errore unverified e mostrato in ambra "Non confermato, verifica su StreamHub"; forward.* e files.list chiusi con unsupported_type; ogni codice di errore dei comandi ha il suo messaggio in italiano e in inglese (un codice sconosciuto diventa "Errore non riconosciuto dall'app").

- Fatto (11/12/2026): i membri leggono agents.revoked_at e agents.registered_at; token_hash e wake_topic restano nascosti.
- Fatto (11/12/2026): test per ruolo (e2e/pages_by_role.py) con cinque utenti temporanei creati e cancellati dal test stesso (owner, admin, regia, operatore, viewer): 16 pagine per ruolo, nessuna lettura rifiutata; pulizia verificata anche fermando il test a metà. L'elenco delle pagine che falliscono va sempre mandato all'utente prima di correggerle.
- [x] Destinazione dell'immagine scelta dall'utente: ghcr.io/techmedia-source/streamplus-agent; AGENT_IMAGE configurata sulla versione pubblicata 0.1.0.
- [ ] Non provato qui: costruzione dell'immagine Docker (amd64/arm64), flusso GitHub Actions, StreamHub vero. Sei punti da verificare al primo collegamento sono in agent/README.md.
- [ ] Conferma dell'utente: nel Registro il filtro "Fallito" comprende anche i "Non confermato".

## Correzioni prima del tag (11/12/2026)
- [x] Stop solo già soddisfatto in idle, start solo in running; test degli stati intermedi e sesto punto README.
- [x] Esito verified:false: “Inviato, non verificabile” in Dirette e catalogo; fase del Registro pronta.
- [x] Fase del Registro attivata con list_command_log: “Inviato, non verificabile”, anche tardivo; identificativo dell’Agent escluso.
- [x] Rilettura immediata e limitata dopo timeout; consegna verificata come esito tardivo, senza ripetere l’azione. Quattro funzioni applicate.
- [x] 57 test Agent e 198 test app superati; catalogo scuro/chiaro con “Inviato, non verificabile” e “Eseguito in ritardo”. Nessun tag creato.
- [x] Quattro test reali superati: ricevuta immutabile, esito tardivo verificato entro limite, rifiuto oltre limite, rifiuto dell’Agent sostitutivo. Prova con annullamento: confine esatto di 5 minuti accettato, un microsecondo dopo rifiutato; Registro senza identificativo.
- [x] Sei test sul database reale superati, inclusi completamento normale e percorso dopo watchdog; organizzazioni e account di prova assenti al controllo finale.

- [x] Condizioni esito tardivo: solo Agent destinatario, entro expires_at + 5 minuti, stato “Eseguito in ritardo” con timeout e dettaglio visibili; search_path vuoto e controlli invariati.
- [x] Agent destinatario registrato in result._agent_id alla consegna; nessuna nuova colonna.

- [x] Verificato sul database reale che completamento normale, timeout e risultato tardivo non cancellino o cambino l’Agent destinatario; identificativo escluso dal Registro.

- [x] Protezione aggiuntiva verificata: senza conferma di ricezione del timeout, nessun invio tardivo che possa nasconderlo.

## Preparazione release 0.1.1
- [x] Configurare l'immagine installabile 0.1.0; README con 0.1.0 solo prova, comandi attivi dalla 0.1.1 e cambio della versione in pull/run.
- [x] Aggiornare tutte le azioni del workflow alle versioni con Node 24, verificate sui file ufficiali.
- [x] Pacchetto e lockfile Agent allineati a 0.1.1, senza tag; 57 test Agent e 200 test app superati, tipi Agent verificati. Le tre correzioni erano già presenti e sono state riesercitate.
- [x] Configurazione AGENT_IMAGE salvata con lo strumento dedicato; esiti verificati nel catalogo scuro/chiaro, YAML e controlli di compilazione senza errori. Procedura di installazione con account vero e nuova esecuzione GitHub Actions non provate in questo turno; i 29 test di accettazione sul database non rieseguiti.
- [x] Passare AGENT_IMAGE a 0.1.1 dopo la pubblicazione dell’immagine confermata dall’utente; aggiornamento salvato tramite il modulo dedicato, 16 test di installazione superati.
- [x] Pubblicazione dell’app richiesta con la configurazione aggiornata; scansione senza criticità e 16 test di installazione superati. Il completamento della distribuzione e la procedura con account vero non sono stati verificati.

## Sezione Mappa (prompt 9, approvata 11/12/2026)
- [x] Database: tabella input_positions (ultima posizione, regole per ruolo, tempo reale), agent_sync_state e simulatore aggiornati, inputs.lat/lon tolte.
- [x] Sezione Mappa con MapLibre e Stadia Maps: indicatori per stato, dettaglio nel pannello destro, "Unità senza posizione", ricentra, foglio su telefono.
- [x] Test: regole pure, casi per ruolo con utenti temporanei, voci nel catalogo.
- [ ] Utente: account Stadia Maps con i domini autorizzati (sito e anteprima).

- [x] Mappa: 205 test app e 80 aperture per ruolo superati, nessuna lettura rifiutata; posizioni filtrate con sessioni vere, ingresso scollegato e dato vecchio nell’elenco; tocco indicatore e dettaglio desktop, foglio e dettaglio telefono verificati. Account e organizzazioni temporanei cancellati.
- [ ] Non verificato: sfondo geografico completo di Stadia Maps nel browser e domini autorizzati; apparato vero e perdita GPS. Nessuna modifica all’Agent.

## Correzioni e regole di allarme (prompt 10, 11/12/2026)
- [x] Test delle scritture per ruolo (e2e/writes_by_role.py): 38 azioni × 5 ruoli, 190 tentativi, nessuna differenza dall'atteso; account e organizzazione di prova cancellati. Tabella mandata all'utente.
- [x] Applicato con il via libera: rifiuto agent_offline, rimozione dello StreamHub simulato di TechMedia, regole di allarme configurabili, nuova regola "StreamHub non raggiungibile".
- [x] Via libera ricevuto (11/12/2026): comando del simulato resta nel Registro; hub.unreachable aperto e chiuso in agent_heartbeat. Migrazione dell'elenco approvato applicata.
- [x] agents_close_hub_alert applicata: chiusura con motivo nell'allarme e nel Registro.
- [x] StreamHub simulato di TechMedia rimosso (0 StreamHub, ingressi, uscite, Agent; 7 miniature rimaste cancellate); il comando resta nel Registro senza StreamHub.
- [x] App: avviso "Agent non raggiungibile: comandi non disponibili" in Dirette, Mappa e Regia; pagina Altro → Impostazioni → Allarmi; Notifiche mostra le regole in sola lettura con il link alla pagina; Registro con modifiche alle regole e chiusure con motivo.
- [x] Test sul database reale con utenti temporanei: e2e/alert_rules.py 47 controlli superati (apertura a 31,9 s con durata 30 s; 5,4 s e 5,5 s con durata 5 s); tabella ruolo × azione 44 azioni × 5 ruoli senza differenze; 215 test dell'app verdi; org.* non bloccato (prova annullata).
- [ ] Utente: ripubblicare su Supabase la Edge Function send-push versione 3 (in Files): aggiunge il titolo della notifica "StreamHub non raggiungibile". Fino ad allora la notifica arriva con il titolo "hub.unreachable".
- [ ] Non provato: la nuova regola con l'Agent vero e uno StreamHub davvero scollegato; la notifica push di questo allarme su un telefono.
- [ ] Simulatore: il guasto "StreamHub non risponde" non apre l'allarme "StreamHub non raggiungibile", perché gli StreamHub simulati ne sono esclusi come per "Agent non raggiungibile".
- [x] Aperture per ruolo: 85 (17 pagine × 5 ruoli) tutte ok, nuova pagina Allarmi con 7 regole per owner/admin e avviso di accesso per gli altri; avviso comandi verificato nel dettaglio.

## Eventi che durano in un solo punto (11/12/2026)
- [x] Tabella alert_event_kinds letta da raise_alert, close_alert e dall'app; alert_rules.event collegata alla tabella.
- [x] Evento non classificato: nessun errore, trattato come "che dura", riga alert.unclassified nel Registro.
- [x] Prova annullata e2e/sql/alert_event_kinds.sql superata (battito riuscito, allarme aperto, riga nel Registro).
