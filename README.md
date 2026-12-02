# QUESITA

**Preparati. Esercitati. Supera.**

QUESITA è un'applicazione desktop per Windows per organizzare i panieri universitari, inserire domande e
risposte e, nelle prossime versioni, verificarle ed esercitarsi con quiz e simulazioni d'esame.

> Stato: **Milestone 1** (versione 0.1.0). Questo README descrive solo ciò che è realmente implementato.

## Cosa funziona oggi

- Corsi, materie, esami (appelli con data) e panieri: creazione, modifica ed eliminazione con conferma
  che mostra cosa verrà eliminato insieme all'elemento.
- Domande a scelta multipla (da 2 a 26 opzioni) e domande aperte, inserite manualmente.
- **Risposta originale** separata da qualunque verifica: per la scelta multipla si marcano le opzioni
  indicate come corrette dalla fonte, per le domande aperte si scrive la risposta della fonte. Se la fonte
  non indica una risposta, la domanda resta salvabile e viene segnalata come "Non indicata".
- Elenco delle domande con ricerca nel testo, nelle opzioni e nelle risposte, e filtri per corso, materia,
  paniere e tipo.
- Dettaglio della domanda con risposta originale e un riquadro "Verifica" che dichiara esplicitamente che
  la verifica non è ancora disponibile.
- Dashboard con conteggi reali, panieri recenti e prossimi esami.
- Impostazioni: tema (sistema, chiaro, scuro), cartella dati, copie di sicurezza manuali e automatiche,
  esportazione di una copia del database.
- Interfaccia in italiano, navigabile da tastiera, con stati di caricamento, vuoto ed errore.
- Funziona completamente offline. **Nessun dato viene inviato in rete.**

## Non ancora disponibile

Importazione da CSV e PDF, verifica automatica, provider AI cloud e locali, quiz, ripasso e statistiche
arrivano nelle milestone successive (vedi [Roadmap](#roadmap)). L'interfaccia non mostra pulsanti
per queste funzioni.

## Requisiti per lo sviluppo

- Windows 10 o 11 (64 bit) per creare l'exe portable. Lo sviluppo funziona anche su Linux e macOS.
- [Node.js](https://nodejs.org/) **22.13 o successivo** (consigliata la versione LTS più recente).
- Non servono Visual Studio né strumenti di compilazione: il database usa il modulo SQLite integrato
  in Node.js ed Electron, quindi non ci sono moduli nativi da compilare.

## Avvio in sviluppo

```powershell
cd D:\QUESITA
npm install
npm run dev
```

Comandi utili:

| Comando | Cosa fa |
| --- | --- |
| `npm run dev` | Avvia l'app con ricaricamento automatico |
| `npm test` | Esegue i test (dominio, migrazioni, persistenza, copie di sicurezza) |
| `npm run typecheck` | Controllo dei tipi TypeScript |
| `npm run build` | Compila l'app in `out/` |
| `npm run dist:win` | Crea l'exe portable in `release/` (da eseguire su Windows) |

## Versione portable per Windows

`npm run dist:win` produce `release\QUESITA-0.1.0-portable.exe`: un solo file, avviabile senza
installazione e senza diritti di amministratore. Al primo avvio Windows SmartScreen può mostrare un
avviso perché l'exe non è firmato digitalmente: scegli "Ulteriori informazioni" e poi "Esegui comunque".

### Dove sono salvati i dati

I dati sono **separati dall'exe**, quindi sostituirlo o aggiornarlo non li cancella. La cartella viene
scelta in quest'ordine:

1. variabile d'ambiente `QUESITA_DATA_DIR`, se impostata;
2. cartella `QUESITA-data` **accanto all'exe**, se esiste (modalità chiavetta USB: crea tu la cartella
   vuota vicino all'exe per attivarla);
3. altrimenti `%APPDATA%\QUESITA` (ad esempio `C:\Users\<nome>\AppData\Roaming\QUESITA`).

La cartella in uso è indicata in **Impostazioni › Dati locali**, con un pulsante per aprirla.

```
QUESITA\
  quesita.sqlite        database (domande, panieri, impostazioni)
  backup\               copie di sicurezza
  logs\quesita.log      registro tecnico: solo eventi ed errori, mai il testo delle domande
  electron\             cache interna dell'interfaccia
```

### Aggiornamento

1. Chiudi QUESITA.
2. Sostituisci il vecchio exe con il nuovo (o mettilo accanto).
3. Avvia il nuovo exe. Se lo schema dei dati cambia, QUESITA salva prima una copia
   `backup\prima-della-migrazione-v<N>-<data>.sqlite` e poi aggiorna il database. Se la migrazione non
   riesce, viene annullata e i dati restano come prima.

Un exe più vecchio rifiuta di aprire un database aggiornato da una versione più recente, senza
modificarlo: in quel caso usa la versione più recente.

### Copie di sicurezza

- **Automatica**: al primo avvio di ogni giorno. Ne vengono conservate 10 (modificabile nelle
  Impostazioni); le più vecchie vengono eliminate.
- **Manuale**: Impostazioni › "Crea copia ora". Non viene mai eliminata automaticamente.
- **Esporta copia…**: salva una copia del database dove preferisci (ad esempio su un disco esterno).
- **Pre-migrazione**: creata prima di ogni aggiornamento dello schema. Non viene mai eliminata automaticamente.

### Ripristino

Il ripristino dall'app arriverà nella Milestone 6. Per ora la procedura è manuale:

1. Chiudi QUESITA.
2. Apri la cartella dati (Impostazioni › "Apri la cartella dati", oppure `%APPDATA%\QUESITA`).
3. Rinomina `quesita.sqlite` in `quesita-vecchio.sqlite` ed elimina, se presenti, `quesita.sqlite-wal` e
   `quesita.sqlite-shm`.
4. Copia il file di backup scelto nella cartella dati e rinominalo `quesita.sqlite`.
5. Avvia QUESITA.

### Limiti della versione portable

- L'exe portable si estrae in una cartella temporanea a ogni avvio: il primo avvio può richiedere
  qualche secondo.
- Non si integra con il menu Start e non si aggiorna da solo.
- Si può aprire una sola finestra di QUESITA alla volta, per non usare lo stesso database due volte.
- In modalità chiavetta USB non rimuovere la chiavetta con l'app aperta.

## Architettura

```
src/
  core/      dominio: modelli, validazione (zod), casi d'uso. Nessuna dipendenza da Electron o database.
  db/        persistenza SQLite: migrazioni versionate, adattatore del repository, impostazioni, backup.
  main/      processo principale Electron: cartella dati, finestra, IPC, log.
  preload/   ponte sicuro tra interfaccia e processo principale (un solo canale IPC).
  shared/    contratto IPC tipizzato tra interfaccia e processo principale.
  renderer/  interfaccia React in italiano.
tests/       test automatici (Vitest).
```

Scelte principali:

- **Electron + TypeScript + React**: un solo linguaggio in tutto il progetto ed exe portable nativo.
  Il dominio in `src/core` potrà essere riusato da un futuro backend SaaS.
- **SQLite (`node:sqlite`)**: database locale in un unico file, senza moduli nativi da compilare.
  Il dominio dipende solo dall'interfaccia `QuesitaRepository`, quindi un futuro database remoto si
  aggiunge con un nuovo adattatore.
- **Identificativi UUID** e date ISO 8601: stabili e pronti per una futura sincronizzazione.
- **Sicurezza**: `contextIsolation`, `sandbox`, niente Node.js nell'interfaccia, Content Security Policy,
  navigazione esterna bloccata, IPC con elenco chiuso di operazioni e input validati nel processo principale.

### Modello dati (schema v1)

```
courses 1─* subjects 1─* panieri 1─* questions 1─* question_options
                     1─* exams
app_settings (chiave/valore)        schema_migrations (versioni applicate)
```

Le cancellazioni sono a cascata, sempre precedute da una conferma con il riepilogo degli elementi coinvolti.
`questions.original_answer_text` e `question_options.is_original_correct` contengono **solo** la risposta
della fonte: gli esiti di verifica avranno tabelle proprie (Milestone 3).

## Roadmap

| Milestone | Contenuto | Stato |
| --- | --- | --- |
| 1 | App desktop, navigazione, impostazioni, persistenza, gestione manuale di corsi, materie, esami, panieri e domande | **Completata** (da verificare su Windows) |
| 2 | Importazione CSV e PDF con anteprima, revisione e risposte già presenti | Da fare |
| 3 | Verifica automatica: coda, stati, fonti, revisione manuale | Da fare |
| 4 | Provider AI cloud e gestione sicura delle chiavi | Da fare |
| 5 | Provider AI locale opzionale e modalità offline completa | Da fare |
| 6 | Quiz, ripasso, progressi, ripristino backup, rifinitura portable | Da fare |
| 7 | Preparazione architetturale e documentazione per il SaaS | Da fare |

## Licenza

Apache License 2.0. Vedi [LICENSE](LICENSE).
