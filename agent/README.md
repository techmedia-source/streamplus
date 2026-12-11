# StreamPlus Agent

Il programma che gira nella rete del cliente, accanto a un Haivision StreamHub. Legge lo stato
dall'API di StreamHub, lo manda a StreamPlus ed esegue i comandi della regia.

- Apre **solo connessioni in uscita**: nessuna porta in ascolto.
- Parla con StreamPlus secondo il documento "StreamPlus — Interfaccia dell'Agent v1".
- Parte in **modalità prova**: finché non la si spegne, non cambia nulla su StreamHub.
- È separato dall'app web: questa cartella ha il suo `package.json` e non importa nulla dall'app.

## Cosa serve

- Una macchina Linux con Docker nella stessa rete dello StreamHub (amd64 o arm64).
- L'indirizzo dello StreamHub e la sua API key (StreamHub → Settings → REST API).
- Il comando generato da StreamPlus: **Altro → Impostazioni → StreamHub → Installa l'Agent**.
  Contiene un token monouso valido 30 minuti.

## Installazione

**La versione `0.1.0` si usa solo in modalità prova.** Lasciare `STREAMPLUS_DRY_RUN=1`
(valore predefinito) e non impostare `STREAMPLUS_DRY_RUN=0`: i comandi attivi si usano
solo dalla versione `0.1.1` in poi, dopo che la relativa immagine è stata pubblicata.

**1. Creare il file `streamplus.env`**, leggibile solo da chi lo crea, prima di scriverci la chiave:

```sh
install -m 600 /dev/null streamplus.env
```

Poi aprirlo con un editor e scrivere:

```
STREAMHUB_HOST=192.168.1.20
STREAMHUB_API_KEY=la-api-key-di-streamhub
# STREAMHUB_TLS_FINGERPRINT=AA:BB:...   (facoltativa, vedi sotto)
```

**2. Avviare l'Agent** con il comando copiato dalla procedura guidata:

```sh
docker run -d --name streamplus-agent \
  --env-file streamplus.env \
  -e STREAMPLUS_URL=https://<progetto>.supabase.co \
  -e STREAMPLUS_KEY=<chiave pubblica di StreamPlus> \
  -e STREAMPLUS_ENROLL_TOKEN=<token monouso> \
  -v streamplus-agent:/data \
  --read-only --tmpfs /tmp:rw,size=16m --cap-drop ALL --security-opt no-new-privileges \
  --restart unless-stopped \
  ghcr.io/techmedia-source/streamplus-agent:0.1.0
```

Al primo avvio l'Agent scambia il token monouso con un token permanente e lo salva in
`/data/agent.json` (permessi 600) nel volume `streamplus-agent`. Da quel momento
`STREAMPLUS_ENROLL_TOKEN` non serve più e viene ignorato. In StreamPlus lo StreamHub diventa verde.

Controllo:

```sh
docker logs -f streamplus-agent
docker inspect --format '{{.State.Health.Status}}' streamplus-agent   # healthy
```

## Variabili

| Variabile | Obbligatoria | Significato |
| --- | --- | --- |
| `STREAMPLUS_URL` | sì | Indirizzo di StreamPlus (`https://…`). |
| `STREAMPLUS_KEY` | sì | La **chiave pubblica** di StreamPlus, la stessa dell'app web. |
| `STREAMPLUS_ENROLL_TOKEN` | solo al primo avvio | Token monouso della procedura guidata. |
| `STREAMHUB_HOST` | sì | Indirizzo dello StreamHub, anche `indirizzo:porta`. |
| `STREAMHUB_API_KEY` | sì | API key di StreamHub. Resta solo su questa macchina. |
| `STREAMHUB_TLS_FINGERPRINT` | no | Impronta SHA-256 del certificato di StreamHub: attiva HTTPS. |
| `STREAMPLUS_DRY_RUN` | no | `1` (predefinito) modalità prova; `0` comandi attivi. |
| `LOG_LEVEL` | no | `debug`, `info` (predefinito), `warn`, `error`. |

`STREAMPLUS_DRY_RUN=0` si usa **solo dalla `0.1.1` in poi**: la `0.1.0` è riservata
alla modalità prova. Questa è una regola d'installazione, non un blocco nella vecchia immagine.

### La chiave pubblica (`STREAMPLUS_KEY`)

È la stessa chiave pubblica che usa l'app web: da sola non dà accesso a nulla, l'Agent si
identifica con il suo token. **Mai la chiave di servizio**: se `STREAMPLUS_KEY` è una chiave di
servizio (`role = service_role` o `sb_secret_…`) l'Agent non parte e lo scrive nei log.

**Se la chiave pubblica di Supabase cambia, `STREAMPLUS_KEY` va aggiornata su ogni Agent**: si
ricrea il contenitore con la chiave nuova (vedi "Aggiornamento"). Finché non viene aggiornata
l'Agent non riesce a parlare con StreamPlus e nei log compare "STREAMPLUS_KEY rifiutata".

### HTTP o HTTPS verso StreamHub

- **Senza impronta**: HTTP sulla porta 8893, nella rete locale.
- **Con `STREAMHUB_TLS_FINGERPRINT`**: HTTPS sulla porta 8896. Il certificato autofirmato di
  StreamHub è accettato solo se la sua impronta SHA-256 coincide; se è diverso l'Agent non invia
  nulla, nemmeno la API key. La verifica TLS non viene mai spenta in modo generico.

Per leggere l'impronta, dalla macchina dell'Agent:

```sh
openssl s_client -connect 192.168.1.20:8896 </dev/null 2>/dev/null \
  | openssl x509 -noout -fingerprint -sha256
```

## Modalità prova

L'Agent parte sempre in modalità prova (`STREAMPLUS_DRY_RUN=1`, anche se la variabile manca):

- legge tutto da StreamHub e lo manda a StreamPlus: ingressi, uscite, link, anteprime;
- **non chiama nessun indirizzo di StreamHub che cambia qualcosa**;
- chiude ogni comando ricevuto con l'errore `dry_run` e lo scrive nei log.

Serve per verificare, al primo collegamento, che in StreamPlus si veda lo stato vero.

**Per attivare i comandi, dalla `0.1.1` in poi**, si aggiorna prima l'immagine e si
ricrea il contenitore aggiungendo `-e STREAMPLUS_DRY_RUN=0`. Il seguente esempio si usa
solo dopo la pubblicazione della `0.1.1`, mai con la `0.1.0`:

```sh
docker pull ghcr.io/techmedia-source/streamplus-agent:0.1.1
docker rm -f streamplus-agent
docker run -d --name streamplus-agent \
  --env-file streamplus.env \
  -e STREAMPLUS_URL=… -e STREAMPLUS_KEY=… \
  -e STREAMPLUS_DRY_RUN=0 \
  -v streamplus-agent:/data \
  --read-only --tmpfs /tmp:rw,size=16m --cap-drop ALL --security-opt no-new-privileges \
  --restart unless-stopped \
  ghcr.io/techmedia-source/streamplus-agent:0.1.1
```

Non serve un nuovo token: il volume `streamplus-agent` conserva la registrazione. In alternativa
si può scrivere `STREAMPLUS_DRY_RUN=0` in `streamplus.env`.

Inoltre lo StreamHub resta in **sola lettura** finché un owner o admin non approva il suo
firmware dalle Impostazioni di StreamPlus: fino ad allora nessun comando viene consegnato.

## Aggiornamento

Per aggiornare si cambia **la versione esatta sia nel `docker pull` sia nell'immagine
alla fine del `docker run`**, poi si ricrea il contenitore mantenendo il volume.
Il comando qui sotto usa la versione attualmente pubblicata per la modalità prova:

```sh
docker pull ghcr.io/techmedia-source/streamplus-agent:0.1.0
docker rm -f streamplus-agent
# poi lo stesso docker run dell'installazione, senza STREAMPLUS_ENROLL_TOKEN
```

Il volume conserva il token: non serve registrare di nuovo l'Agent.

Dopo la creazione del tag `agent-v0.1.1` e la pubblicazione riuscita dell'immagine,
sostituire `:0.1.0` con `:0.1.1` nei due comandi. Solo da quel momento la configurazione
`AGENT_IMAGE` di StreamPlus passa a `ghcr.io/techmedia-source/streamplus-agent:0.1.1`.
Fino ad allora resta `:0.1.0`, solo in modalità prova. I tag mobili `0.1` e `0`
non identificano una versione precisa; il tag `1` non esiste.

## Disinstallazione

1. In StreamPlus: **Impostazioni → StreamHub → Revoca l'Agent** (il token smette di funzionare subito).
2. Sulla macchina:

```sh
docker rm -f streamplus-agent
docker volume rm streamplus-agent
rm streamplus.env
```

## Problemi comuni

| Nei log | Cosa fare |
| --- | --- |
| `Token di registrazione non valido, scaduto o già usato` | Il token vale una volta sola e 30 minuti. Generare un nuovo comando dalla procedura guidata. L'Agent aspetta 5 minuti prima di chiudersi, per non riprovare a vuoto. |
| `Agent non registrato e STREAMPLUS_ENROLL_TOKEN assente` | Il volume è nuovo o è stato cancellato: serve un nuovo comando dalla procedura guidata. |
| `STREAMPLUS_KEY è una chiave di servizio` | Usare la chiave pubblica del comando generato da StreamPlus. |
| `STREAMPLUS_KEY rifiutata` | La chiave pubblica è cambiata: aggiornarla su questo Agent. |
| `Agent revocato: reinstallare dalla procedura guidata` | L'Agent è stato revocato o sostituito. Smette di chiamare StreamPlus e ricontrolla ogni 10 minuti. Per reinstallare: cancellare contenitore e volume, poi nuovo comando. |
| `StreamHub non raggiungibile` | Controllare `STREAMHUB_HOST`, la rete e che la REST API sia attiva. L'Agent riprova da solo, con attese da 1 a 60 secondi, e intanto continua il battito. |
| `StreamHub rifiuta la api key` | Correggere `STREAMHUB_API_KEY` in `streamplus.env` e ricreare il contenitore. |
| `connessione non riuscita (CERT_FINGERPRINT_MISMATCH)` | Il certificato di StreamHub non corrisponde a `STREAMHUB_TLS_FINGERPRINT`: rileggere l'impronta. |
| `risposta StreamHub inattesa` | StreamHub ha risposto con un campo mancante o di tipo diverso (firmware diverso da quello previsto). L'Agent continua; segnalare endpoint e campo indicati nel log. |
| `Organizzazione sospesa` | Restano fermi stato, comandi e anteprime; l'Agent ricontrolla ogni 5 minuti. |
| `StreamHub in sola lettura` | Approvare il firmware dalle Impostazioni di StreamPlus. |
| Contenitore `unhealthy` | Nessun battito riuscito da oltre un minuto: vedere i log. |

I log sono una riga JSON per evento (`ts`, `level`, `component`, `msg`, e quando servono
`duration_ms` e `outcome`). Token, API key e indirizzi completi di StreamHub non compaiono mai:
un filtro unico li toglie da ogni riga.

## Cosa fa, e ogni quanto

| Ciclo | Frequenza | Chiamata a StreamPlus |
| --- | --- | --- |
| Battito | 5 s | `agent_heartbeat` (porta frequenze, ingressi guardati, canale di avviso) |
| Stato | `poll_ms` (1 s): solo ciò che cambia; fotografia completa ogni 60 s | `agent_sync_state` |
| Link | 5 s, solo ingressi in diretta | `agent_report_links` |
| Comandi | `command_poll_ms` (5 s) e subito a ogni avviso sul canale | `agent_fetch_commands`, `agent_complete_command` |
| Anteprime | miniatura ogni 5 s per ingresso collegato; 1 al secondo per gli ingressi guardati | `agent-preview` |
| Eventi | quando accadono; in attesa fino a 500 se StreamPlus non risponde | `agent_report_event` |

Il canale di avviso serve solo a far arrivare prima i comandi: se cade, il controllo ogni 5 s continua.

## Endpoint di StreamHub usati (REST API 3.3.0)

Tutte le richieste portano `api_key` nella query string, hanno un tempo massimo di 3 s e sono al
massimo 4 insieme. `{id}` è il numero dell'ingresso (da 1), ricavato ogni volta dalla posizione
dell'`uid` in `GET /inputs`.

### Letture (sempre, anche in modalità prova)

| Metodo e percorso | Quando | Campi letti |
| --- | --- | --- |
| `GET /` | all'avvio e ogni 10 minuti | `version` (obbligatorio), `isoVersion`, `abusAPIVersion`; per le capacità: `nbChannel`, `nbOutput`, `NDIOutput`, `NDIInput`, `WebRTCInput`, `allowedIpOutputs`, `allowedEncoders`, `enabled4K`, `enabledAES`, `isDocker`, `product`, `brand` |
| `GET /config` | una volta all'avvio | nessuno: conta solo che StreamHub risponda 200 a questa chiave. Il contenuto non viene letto né conservato |
| `GET /inputs` | a ogni ciclo, e prima di ogni comando | `channels[]`: `uid`, `channelStatus`, `connectionStatus`, `recorderStatus` (obbligatori); `name`, `displayName`, `hardwareIdentifier`, `product`, `firmwareName`, `latitude`, `longitude`, `message`, `missionId` |
| `GET /outputs` | a ogni ciclo, e prima dei comandi `route.*` | `output[]` (SDI), `NDIOutput[]`, `IPoutput[]`: `uid`, `status` (obbligatori); `name`, `input`, `inputIdentifier`, `lockstate`, `message`; per le IP anche `mode` |
| `GET /inputs/{id}/live/info` | ogni 5 s per ingresso collegato | `liveInfo`: `videoBitrateMode`, `resolution`, `audioChannelMode`, `delay`, `videoCappedBitrate`, `videoMinBitrate`, `videoMaxBitrate`, `liveMinLatency`, `liveMaxLatency`, `liveProfileID`, `videoInput`, `videoFrequency` |
| `GET /inputs/{id}/linkStats` | a ogni ciclo per ingresso collegato | `links_stats[]`: `name` (obbligatorio), `itf_name`, `rx_bitrate`, `tx_bitrate`, `rtt`, `owdR`, `rx_percent_lost`, `rx_lost_nb_packets`, `tx_percent_lost`, `tx_lost_nb_packets`, `recv_packets`, `recv_bytes`, `send_packets`, `send_bytes` |
| `GET /inputs/{id}/streamStats` | a ogni ciclo per ingresso collegato | gruppi `ip`, `video`, `audio`, `mpegts-down`, `mpegts-up`: `name`, `rx_bitrate`, `rx_fec_bitrate`, `rx_fec_corrected`, `rx_fec_corr_percent`, `rx_packets`, `rx_bytes`, `rx_drop_packets`, `rx_lost_packets`, `rx_retrans_packets`, `tx_bitrate`, `tx_packets`, `tx_bytes`, `tx_drop_packets`, `tx_lost_packets`, `tx_retrans_packets`. La perdita residua usa `rx_packets` e `rx_lost_packets` del gruppo `ip` |
| `GET /inputs/{id}/preview` | ogni 5 s per ingresso collegato, ogni secondo se guardato | `thumbnail` (JPEG in base64, obbligatorio), `audioLevels[]`: `peak`, `decay` |

`404` su un endpoint di un ingresso significa "ingresso non collegato" e non è un errore.

### Modifiche (mai in modalità prova)

| Comando StreamPlus | Metodo e percorso | Parametri | Conferma rileggendo |
| --- | --- | --- | --- |
| `live.start` | `GET /inputs/{id}/live/start` | — | `channelStatus = 2` |
| `live.stop` | `GET /inputs/{id}/live/stop` | — | `channelStatus = 1` (idle) |
| `live.eject` | `GET /inputs/{id}/live/eject` | — | `connectionStatus = 0` |
| `live.set_latency` | `POST /inputs/{id}/live/latency` | corpo `{ "value": ms }` | `liveInfo.delay` |
| `live.set_bitrate` | `POST /inputs/{id}/live/bitrate` | corpo `{ "value": kbit/s }` | `liveInfo.videoCappedBitrate` |
| `record.start` / `record.stop` | `GET /inputs/{id}/record/{start\|stop}` | — | non verificabile: StreamHub non riporta questo stato (`done` con `verified: false`) |
| `record.streamhub_start` / `_stop` | `GET /inputs/{id}/streamhubRecord/{start\|stop}` | — | `recorderStatus` 2 o 4 / 0 o 1 |
| `route.sdi` | `GET /inputs/{id}/playStream/{output}/enable` | `{output}` = numero dell'uscita fisica (da 1), cioè la posizione dell'`uid` in `output[]` | l'uscita ha `status = 2` e `input` uguale all'ingresso |
| `route.ip` | `GET /inputs/{id}/playIPStream/{output}/enable` | `{output}` = `name` dell'uscita IP | come sopra |

**Conferma.** Dopo che StreamHub ha accettato la chiamata, l'Agent rilegge lo stato per 10 s. Se
lo stato atteso compare, il comando è `done` con `verified: true`. Se non compare, il comando
**non è un successo**: viene chiuso come `failed` con errore `unverified` (l'esito porta comunque
la risposta di StreamHub) e StreamPlus lo mostra in ambra come "Non confermato, verifica su
StreamHub".

Mai usati: `POST /config` e simili, `GET /control/restartService`, `GET /logs`, gli endpoint dei
file e di inoltro (`/files`, `/forward`), gli endpoint MojoPro. I comandi `mojo.*`, `forward.*`,
`files.list`, `route.ndi` e qualsiasi altro tipo vengono chiusi con `unsupported_type` senza
toccare StreamHub: il documento dell'interfaccia non ne definisce ancora i parametri, e l'Agent
non ne inventa.

### Codici di errore dei comandi

| Codice | Significato |
| --- | --- |
| `hub_unreachable` | StreamHub non raggiungibile |
| `hub_auth_error` | StreamHub rifiuta la API key |
| `input_not_found` | l'ingresso (`uid`) non è più su StreamHub |
| `output_not_found` | l'uscita non è più su StreamHub |
| `invalid_params` | parametri del comando mancanti o non validi |
| `unsupported_type` | tipo di comando che l'Agent non esegue |
| `command_expired` | comando ricevuto dopo la sua scadenza |
| `dry_run` | Agent in modalità prova |
| `hub_error` | StreamHub ha risposto con un errore |
| `hub_timeout` | nessuna conclusione entro 45 s |
| `unverified` | accettato da StreamHub ma non confermato entro 10 s |

Ognuno ha il suo messaggio in italiano e in inglese nell'app.

### Da verificare al primo collegamento con lo StreamHub vero

1. **Ingresso collegato a un'uscita**: l'Agent confronta `input` / `inputIdentifier` dell'uscita
   con `uid` e poi con `name` degli ingressi. Se StreamHub usa un altro valore, in StreamPlus le
   uscite risulteranno libere e `route.*` si chiuderà con `unverified`: in quel caso va usato
   `channelSourceIndex`, di cui la documentazione non dice se parte da 0 o da 1.
2. **Numero dell'uscita fisica** in `playStream`: usata la posizione in `output[]`, da 1.
3. **`thumbnail`**: atteso JPEG in base64 (con o senza prefisso `data:`).
4. **`latitude` / `longitude`**: attese come testo numerico; testo vuoto = nessuna posizione.
5. **`connectionStatus` per ingressi non SafeStreams** (RTSP, SRT…): la documentazione lo dà solo
   per SST; l'Agent considera attivo anche un ingresso con `channelStatus = 2`.

6. **Valori intermedi di `channelStatus`** durante avvio, connessione, arresto ed errore:
   verificare le sequenze reali. Solo `1` (idle) soddisfa già `live.stop`, solo `2` (running)
   soddisfa già `live.start`; negli altri stati si rilegge e si invia il comando.

Dopo un timeout successivo all'invio, l'Agent rilegge subito lo stato una sola volta (massimo
10 s). Se l'effetto è verificato, consegna un secondo esito per `late_result`, senza ripetere
l'azione e senza sostituire il timeout. Il server accetta solo l’Agent destinatario e solo entro
5 minuti da `expires_at`; l’app mostra “Eseguito in ritardo” con il timeout iniziale ancora visibile. Nessun esito tardivo positivo per i comandi senza stato
leggibile (`record.start` / `record.stop`); nell'app `done` con `verified: false` significa
“Inviato, non verificabile”, non confermato.

**Ricevuta e conservazione lato server:** `agent_fetch_commands` registra l’Agent destinatario
in `commands.result._agent_id`. `agent_complete_command` mantiene questa ricevuta in ogni
completamento (anche con risultato nullo o con un identificativo diverso nel payload), e
`commands_before_update` impedisce di cancellarla o cambiarla. Nessuna nuova colonna.
L’esito tardivo non viene inviato se il server non ha confermato la ricezione del timeout iniziale.
Un Agent sostitutivo sullo stesso StreamHub non può completare i comandi del precedente.
Esiti oltre `expires_at + 5 minuti` sono rifiutati con `command_expired`; per un timeout è
ammesso solo un esito `done` con `verified: true`. Il risultato tardivo si conserva una sola
volta in `late_result` / `late_at`; il timeout e il suo orario restano intatti.
`list_command_log` non restituisce la ricevuta dell’Agent e distingue i successi non verificabili,
anche tardivi; il filtro “Fatto” continua a usare lo stato memorizzato `done`.

## Sviluppo

```sh
cd agent
npm ci
npm run typecheck
npm test          # finto StreamHub e finta parte server, nessuna rete esterna
npm run build
docker build -t streamplus-agent .
```

L'immagine viene costruita e pubblicata su `ghcr.io/techmedia-source/streamplus-agent` dal flusso
`.github/workflows/agent-image.yml` quando si crea un tag `agent-v*`. La prossima release
è `agent-v0.1.1`, che pubblica `0.1.1`, `0.1` e `0`, con le correzioni allo stop durante
l'avvio, all'esito “Inviato, non verificabile” e all'esito tardivo dopo timeout.
Le azioni del flusso usano Node 24; test e pubblicazione amd64/arm64 restano invariati.
