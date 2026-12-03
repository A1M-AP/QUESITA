# Evoluzione verso il SaaS

Questo documento descrive come QUESITA desktop è organizzato per poter diventare, in futuro, un servizio
online con account, sincronizzazione e piani. **Nessuna di queste funzioni SaaS è implementata**: la versione
attuale è solo desktop e salva tutto sul computer dell'utente. Qui sono descritti i confini già presenti, cosa
manca, cosa andrebbe cambiato e in che ordine.

Stato di riferimento: versione 0.13.0, schema dati v8.

## 1. Cosa è già separato

| Livello | Cartella | Dipende da | Riusabile in un backend |
| --- | --- | --- | --- |
| Dominio | `src/core` | solo `zod`, `node:crypto`, `@anthropic-ai/sdk` | Sì, così com'è |
| Persistenza | `src/db` | `core`, `node:sqlite`, `node:fs` | Come riferimento; un database remoto richiede un nuovo adattatore |
| Contratto | `src/shared/api.ts` | solo tipi | Sì: elenco chiuso di operazioni con input e output tipizzati |
| Interfaccia | `src/renderer` | `core` (tipi e costanti), `shared` | Sì: non usa Electron né Node.js |
| Desktop | `src/main`, `src/preload` | Electron | No: è il "guscio" desktop |

Questi confini sono **controllati da un test** (`tests/architecture.test.ts`): se un file del dominio importa
Electron, il database o il file system, i test falliscono.

Punti già pensati per una futura sincronizzazione:

- **Identificativi UUID** generati dall'app, non numeri progressivi: due dispositivi possono creare dati senza
  collisioni.
- **Date ISO 8601** con `created_at` e `updated_at` su corsi, materie, esami, panieri e domande.
- **Migrazioni versionate** (`schema_migrations`) con copia di sicurezza prima di ogni aggiornamento.
- **Risposta originale separata** dagli esiti di verifica e dalle sessioni quiz: ogni tabella ha un solo
  proprietario logico dei dati.
- **Sessioni quiz con copia del testo**: lo storico resta coerente anche se le domande cambiano su un altro
  dispositivo.
- **Provider AI configurabili** con adattatori (`src/core/ai/adapters.ts`): nessun fornitore è cablato nel
  dominio.

## 2. Come l'interfaccia parla con il resto

L'interfaccia chiama `call('nomeOperazione', ...argomenti)` (`src/renderer/src/api.ts`). Oggi la chiamata passa
per un solo canale IPC di Electron (`quesita:call`) e il processo principale la smista a una tabella di
funzioni (`handlers` in `src/main/index.ts`), validando gli input.

In un SaaS la stessa interfaccia può parlare con un server sostituendo solo il trasporto:

```
oggi:   renderer → call() → IPC quesita:call → handlers (main) → servizi core → SQLite locale
SaaS:   renderer → call() → HTTPS POST /api/<operazione> → handlers (server) → servizi core → database remoto
```

Le operazioni che dipendono dal desktop vanno sostituite o rimosse nella versione web:
`openDataFolder`, `exportDatabase`, `backupImportFile`, `backupRestore`, `dataDeleteAll` e la scelta dei file da
importare (`importChooseFile`, `importFromPath`, `importAddSolutionsFile`, `lessonAddFiles`, `lessonAddPaths`), che in un browser diventa un caricamento.

## 3. Cosa manca per un SaaS (e perché non c'è ancora)

Il master prompt chiede di non introdurre infrastrutture SaaS non necessarie alla versione desktop. Quindi
mancano, di proposito:

1. **Account e autenticazione.** Nessuna tabella utenti, nessun login.
2. **Proprietario dei dati.** Le tabelle non hanno una colonna `owner_id` (o `tenant_id`): oggi il database
   appartiene a un solo utente.
3. **Repository asincrono.** `QuesitaRepository`, `QuizStore`, `ImportStore` e `VerificationStore` sono
   sincroni, perché `node:sqlite` lo è. Un database remoto richiede interfacce che restituiscono `Promise`.
   L'interfaccia utente non cambia (le chiamate sono già asincrone), ma i servizi del dominio vanno adattati.
4. **Cancellazioni sincronizzabili.** Le cancellazioni sono definitive e a cascata. Per sincronizzare più
   dispositivi servono "lapidi" (`deleted_at`) o un registro delle modifiche.
5. **`updated_at` ovunque.** Manca su opzioni delle domande, esiti di verifica, fonti e sessioni quiz.
6. **Chiavi API lato server.** Oggi le chiavi sono dell'utente e cifrate con il sistema operativo
   (`credenziali.json`, DPAPI su Windows). In un SaaS le chiavi dei provider sarebbero del servizio, in un
   gestore di segreti del server, oppure dell'utente ("porta la tua chiave") cifrate lato server.
7. **Quote per piano.** Il limite giornaliero (`aiDailyLimit`) e il contatore `ai_usage` sono locali. In un SaaS
   diventerebbero quote per account e per piano, calcolate dal server.
8. **File importati.** Oggi i PDF si leggono sul computer (`src/main/pdfText.ts`) e l'archivio è una cartella
   locale. In un SaaS serve uno storage di oggetti, con limiti di dimensione e scansione dei file.

## 4. Percorso proposto

Ordine pensato per non rompere mai la versione desktop:

| Fase | Contenuto | Impatto sul desktop |
| --- | --- | --- |
| A | Interfacce di persistenza asincrone (`Promise`) nel dominio; l'adattatore SQLite le implementa restando locale | Nessuno per l'utente |
| B | `owner_id`, `updated_at` e `deleted_at` su tutte le tabelle sincronizzabili (migrazione v6+, con copia di sicurezza) | Nessuno: un solo proprietario locale |
| C | Server HTTP che espone le stesse operazioni di `shared/api.ts`, con autenticazione e lo stesso codice `core` | Nessuno |
| D | Adattatore PostgreSQL (o simile) di `QuesitaRepository` e degli altri store, con isolamento per utente | Nessuno |
| E | Sincronizzazione facoltativa desktop ↔ server (l'utente sceglie; il desktop resta usabile offline) | Nuova opzione, disattivata di default |
| F | Versione web dell'interfaccia: stesso `renderer`, trasporto HTTP al posto dell'IPC | Nessuno |
| G | Piani, quote AI per account, fatturazione | Nessuno |

Le fasi A e B si possono fare anche solo per il desktop, quando serviranno. Le fasi C–G richiedono decisioni di
prodotto (hosting, prezzi, trattamento dei dati) che vanno prese prima di scrivere codice.

## 5. Privacy e dati

Una versione SaaS sposterebbe sul server dati che oggi restano sul computer: domande, risposte, esiti e storico
dei quiz. Prima di farlo servono:

- informativa e base giuridica del trattamento (GDPR), con elenco dei fornitori che ricevono dati;
- esportazione completa e cancellazione dell'account da parte dell'utente;
- scelta esplicita, per ogni utente, se inviare i contenuti ai provider AI cloud (come oggi con il consenso
  per provider);
- conservazione nei log solo di eventi, mai di testi o chiavi (come oggi in `logs/quesita.log`).

La versione desktop deve restare utilizzabile **senza account e senza rete**: la sincronizzazione sarebbe
un'aggiunta, non un requisito.

## 6. Rischi principali

- **Conflitti di sincronizzazione** tra modifiche fatte offline su più dispositivi: serve una regola chiara
  (ad esempio "l'ultima modifica vince" per campo, con storico) prima di implementare la fase E.
- **Costi AI** con chiavi del servizio: senza quote per piano un singolo utente può generare costi elevati.
- **Diritti sui contenuti**: i panieri possono contenere materiale protetto. Un servizio che li ospita deve
  avere regole su caricamento, condivisione e rimozione.
- **Doppia manutenzione** desktop e web: il dominio condiviso in `src/core` la riduce, ma i test devono girare
  su entrambi gli adattatori di persistenza.
