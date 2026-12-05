# QUESITA

**Preparati. Esercitati. Supera.**

QUESITA è un'applicazione desktop per Windows per organizzare i panieri universitari, inserire domande e
risposte, seguirne la verifica ed esercitarsi con quiz, ripasso e simulazioni d'esame.

> Stato: versione 0.18.1. Tutte le milestone previste sono completate; la 0.9.0 ha aggiunto lezioni, lettura, preferite, simulazioni con tempo e punteggio, azzeramento dei progressi e servizi gratuiti; la 0.10.0 aggiunge la sezione Panieri separata, il pulsante Indietro, i temi (anche ad alto contrasto), il trascinamento dei file, la lingua della lettura ad alta voce e le guide per impostare l'AI; la 0.11.0 aggiunge le sezioni Esami e Calendario, il menu richiudibile con l'interruttore del tema, la nuova dashboard e un restyling generale; la 0.12.0 aggiunge i panieri senza corso né materia (importazione libera), l'agenda personale nel calendario, il ripasso con ripetizione spaziata, il piano di studio, i promemoria, la pagina Revisione, le statistiche nel tempo e l'installatore; la 0.13.0 aggiunge impegni ricorrenti con promemoria e scambio .ics, ricerca globale (Ctrl+K), timer di studio, flashcard, note personali, pagina Statistiche, esportazione in PDF ed Excel, simulazione a schermo intero, copia giornaliera su OneDrive e il controllo della voce italiana; la 0.14.0 aggiunge la dashboard personalizzabile, le banche dati dei concorsi (regola «la risposta A è sempre esatta», un paniere per materia, file .txt), i nuovi tentativi automatici quando l'AI cloud è sovraccarica (errore 503) e i file delle lezioni in ordine alfabetico; la 0.15.0 aggiunge l'AI integrata (un modello eseguito dentro QUESITA, senza programmi esterni), l'ordine predefinito «AI cloud, poi locale», la dashboard con riquadri da trascinare e ridimensionare, la scelta se applicare la regola «la risposta X è sempre esatta» e un riconoscimento più completo di panieri e file delle soluzioni (opzioni che vanno a capo, lezioni con il titolo su più righe, risposte aperte con elenchi numerati, pagine corte); la 0.16.0 aggiunge la lettura dei PDF scansionati (OCR, in locale), l'AI locale che sistema nell'anteprima le domande divise in modo incerto, la divisione di domande e opzioni in base al rientro e al carattere del PDF, un pulsante per togliere dalle domande già importate le risposte messe dalla regola e la ripresa dei download del modello AI interrotti; la 0.16.1 corregge l’OCR e l’AI integrata nei pacchetti per Windows e la 0.16.2 il riconoscimento delle risposte aperte con codice; la 0.16.3 rende più affidabile «Sistema con l’AI locale» (proposte inutili scartate, secondo tentativo, opzioni spezzate riconosciute); la 0.17.0 aggiunge «Trova le risposte con l’AI», che per i panieri senza risposte cerca sul web e fa scegliere all’AI la risposta esatta, segnata come da controllare e con le fonti reali; la 0.17.1 aggiunge in Impostazioni la sezione «Informazioni su QUESITA» (versione, data di compilazione, componenti); la 0.17.2 e la 0.17.3 correggono la ricerca su Wikipedia (parole chiave, nessun blocco per troppe richieste) e salvano solo le risposte dell’AI con fiducia almeno del 70%; la 0.18.0 fa salvare alla versione portatile i dati nella cartella «QUESITA-data» accanto all’exe, mostra la cartella dei modelli AI con un catalogo modificabile a mano e rinnova le Impostazioni (categorie, ricerca, riepilogo); la 0.18.1 adatta le Impostazioni alle finestre ridotte, compatta il menu quando la finestra è stretta e aggiunge il modulo «Aggiungi un modello» al catalogo. Questo README descrive solo ciò che è realmente implementato.

## Cosa funziona oggi

- Corsi, materie, esami (appelli con data) e panieri: creazione, modifica ed eliminazione con conferma
  che mostra cosa verrà eliminato insieme all'elemento.
- **Panieri liberi**: un paniere può stare in una materia, direttamente in un corso o da solo. Si può importare un
  file e fare subito i quiz senza creare corsi o materie; il collegamento si aggiunge o cambia quando si vuole.
  La pagina di un corso mostra le sue materie e tutti i suoi panieri.
- **Agenda personale** nel Calendario: oltre agli esami, webinar, lezioni, sessioni di studio, scadenze e
  appuntamenti con orario e luogo o link (un link https si apre nel browser). Gli impegni dei prossimi giorni
  compaiono nella dashboard; i giorni in cui hai studiato sono segnati nel calendario.
- **Promemoria**: notifiche di Windows prima degli esami (giorni a scelta) e per gli impegni del giorno, mentre
  QUESITA è aperta. Ogni avviso compare una sola volta.
- **Impegni ricorrenti** (ogni giorno, settimana, due settimane o mese, fino a una data) e **promemoria con anticipo**
  a scelta (da "all'inizio" a "1 giorno prima"). **Importa .ics / Esporta .ics** nel Calendario per scambiare
  l'agenda (con gli esami) con Google Calendar, Outlook o il telefono. Delle regole di ripetizione .ics vengono
  lette solo quelle equivalenti alle quattro di QUESITA; le altre vengono contate come "non lette".
- **Ricerca globale (Ctrl+K)**: domande, panieri, corsi, materie, lezioni, esami, impegni e pagine in un'unica casella.
- **Timer di studio** nella barra in alto: blocchi di concentrazione e pause, con notifica; il tempo viene registrato
  (anche per materia) e compare nelle statistiche.
- **Flashcard**: domanda sul fronte, risposta sul retro, "la so / non la so"; le risposte contano per il ripasso
  spaziato.
- **Note personali** su ogni domanda ("La tua nota"), separate dalle note della fonte: si vedono in Lettura, nelle
  flashcard, dopo un errore nei quiz e nel dettaglio della domanda. Modificarle non cambia la domanda né la verifica.
- **Statistiche** (menu Studio): giorni di fila e record, risposte e tempo per giorno, per ogni materia copertura,
  domande che sai, andamento settimanale e tempo di studio; domande sbagliate più spesso; preparazione agli esami
  (domande giuste l'ultima volta, non una previsione del voto).
- **Esportazione**: domande di un paniere o di tutti in **PDF** (risposte evidenziate, in fondo o assenti) o in
  **CSV per Excel** (separatore ";" e protezione dalle formule); storico delle sessioni in CSV.
- **Simulazione realistica**: domande e opzioni mescolate, nessun aiuto fino alla fine (preferite, note e avvisi
  nascosti), schermo intero facoltativo (F11 / Esc).
- **Revisione** (menu Contenuti › Revisione): una domanda alla volta, anche da tastiera. "Da rivedere" per confermare
  o correggere le domande segnalate dalla verifica; "Senza risposta" per completarle a mano, con la proposta
  dell'AI se presente, o abbinando al paniere un **file delle soluzioni** (PDF o testo, abbinato per testo).
- **Lezioni** in ogni materia: titolo, appunti e **file di qualsiasi tipo** (PDF, slide, audio, video, immagini,
  documenti…, fino a 1 GB ciascuno). I file vengono copiati nella cartella dati (`lezioni\`) e si aprono con il
  programma predefinito di Windows; i file eseguibili o script non vengono mai aperti, solo mostrati nella cartella.
- Domande a scelta multipla (da 2 a 26 opzioni) e domande aperte, inserite manualmente o importate da file
  (vedi [Importazione](#importazione-da-csv-e-pdf)).
- **Risposta originale** separata da qualunque verifica: per la scelta multipla si marcano le opzioni
  indicate come corrette dalla fonte, per le domande aperte si scrive la risposta della fonte. Se la fonte
  non indica una risposta, la domanda resta salvabile e viene segnalata come "Non indicata".
- Elenco delle domande con ricerca nel testo, nelle opzioni e nelle risposte, e filtri per corso, materia,
  paniere e tipo.
- Dettaglio della domanda con risposta originale, riquadro "Verifica" (stato, esito, spiegazione, fonti,
  storico, revisione manuale) e, per le domande importate, la provenienza (file, pagina, lezione,
  numero, affidabilità della lettura e risposta trovata nel documento).
- **Quiz e ripasso** (vedi [Quiz e ripasso](#quiz-e-ripasso)): esercitazioni, simulazioni d'esame con tempo e
  punteggio, ripasso di sbagliate e preferite, filtro per parole chiave, **lettura** delle domande con le risposte
  esatte (anche ad alta voce e in stampa) e azzeramento dei progressi.
- **Panieri** in una sezione dedicata del menu, separata da corsi e materie: panieri raggruppati per materia, con
  ricerca, progressi dei quiz e azioni rapide (quiz, lettura, importa). La pagina della materia rimanda a questa
  sezione.
- Dashboard con saluto e anello dei progressi, conteggi reali cliccabili, scorciatoie di studio (sbagliate, mai
  affrontate, preferite, lettura, simulazione, importa), riquadro esami con conto alla rovescia e settimana, **le tue materie** (panieri, domande, lezioni, prossimo esame),
  **panieri** con barra dei progressi e prossimi esami. I nomi lunghi vengono accorciati con "…" e si leggono per
  intero passandoci sopra con il mouse.
- **Esami** in una sezione dedicata: tutti gli appelli con conto alla rovescia, schede "In programma", "Passati",
  "Senza data", filtro per materia, aggiunta, modifica ed eliminazione.
- **Calendario** in stile iOS: vista mensile con lunedì come primo giorno, puntini sui giorni con esami, oggi in
  rosso, pannello del giorno scelto per aggiungere o togliere esami, doppio clic per aggiungere, frecce e PagSu/PagGiù
  per spostarsi.
- **Menu richiudibile**: il pulsante in alto a sinistra (o Ctrl+B) lo riduce a sole icone e lo riapre; i gruppi
  (Studio, Agenda, Contenuti, Controllo) si chiudono con un clic sul nome. Guida e Impostazioni sono in fondo, accanto
  all'interruttore del tema.
- **Indietro** in alto a sinistra (anche Alt+← e il tasto "indietro" del mouse) e interruttore **sole/luna** in basso
  nel menu per passare dal tema chiaro a quello scuro. In Impostazioni › Aspetto, con schede illustrate: come il
  sistema, chiaro, scuro, **alto contrasto**. Anche la barra del titolo di Windows segue il tema.
- **Trascinamento dei file**: un PDF o CSV nella pagina Importa (dopo aver scelto il paniere), qualsiasi file su una
  lezione; un file di una lezione si può trascinare fuori dalla finestra per copiarlo in una cartella o in un'altra
  app.
- Impostazioni: tema (sistema, chiaro, scuro), cartella dati, copie di sicurezza manuali e automatiche,
  esportazione e **ripristino** di una copia, **cancellazione dei dati** per categoria o completa.
- Interfaccia in italiano, navigabile da tastiera, con stati di caricamento, vuoto ed errore, icone su pulsanti,
  menu e stati di verifica, tema chiaro e scuro.
- **Guida integrata** (icona ? in fondo al menu, oppure tasto **F1** da qualunque pagina): primi passi,
  importazione, verifica, AI, **come impostare l'AI cloud** (creare la chiave API su Gemini, Groq, OpenRouter,
  Anthropic o altri servizi compatibili e collegarla) e **l'AI locale** (Ollama o LM Studio), quiz, copie di
  sicurezza, scorciatoie e domande frequenti. Le pagine principali
  hanno un pulsante "Aiuto" che apre la sezione pertinente.
- Funziona completamente offline. **Nessun dato viene inviato in rete** finché non attivi l'AI cloud
  (vedi [Intelligenza artificiale](#intelligenza-artificiale)), che è disattivata per impostazione predefinita.
  L'AI locale e la **modalità offline** permettono di usare l'AI senza Internet.

## Importazione da CSV e PDF

Da **Importa** (oppure dal pulsante "Importa da file" di un paniere) scegli il paniere di destinazione e il
file. Niente viene salvato finché non confermi: prima vedi un'anteprima da controllare.

- **Anteprima e revisione**: per ogni domanda trovata vedi tipo, testo, opzioni, risposta indicata dal
  documento, posizione nel file (pagina, lezione e numero, oppure riga del CSV) e un'etichetta
  sull'affidabilità della lettura. Puoi correggere testo, opzioni e risposta, cambiare il tipo ed escludere
  le domande che non vuoi. I problemi sono evidenziati: in rosso quelli che impediscono l'importazione,
  in giallo gli avvisi (risposta mancante, risposte in conflitto, divisione domanda/risposta stimata, risposta
  segnalata come incerta dal documento…).
- **Duplicati**: le domande già presenti nel paniere (stesso testo) sono escluse per impostazione predefinita.
  Puoi importarle comunque come nuove; una domanda esistente non viene mai sovrascritta.
- **Bozza salvata**: l'anteprima viene salvata automaticamente. Se chiudi l'app, la ritrovi in
  **Importa › Importazioni da completare**.
- **Conferma**: l'importazione avviene in un'unica operazione: o vengono salvate tutte le domande
  selezionate, o nessuna.
- **Provenienza**: ogni domanda importata ricorda file, posizione e la risposta così come era nel documento,
  anche se poi la correggi. Facoltativamente puoi conservare una copia del file originale nella cartella dati
  (`archivio\`).

Formati riconosciuti:

- **CSV** (separatore `;`, `,` o tabulazione; UTF-8 o Windows-1252, come i file salvati da Excel). Le colonne
  vengono riconosciute dalle intestazioni (Domanda, A, B, C…, Risposta, Note, Tipo) e puoi cambiarne
  l'assegnazione nell'anteprima. La risposta può essere una lettera, un numero o il testo dell'opzione.
- **PDF con testo selezionabile**: domande numerate (`1.`, `1)`, `Domanda 1`, `DOMANDA 01 …`), opzioni con
  lettera (`a)`, `B.`…) oppure senza lettera (righe che seguono una domanda terminata con `?` o `:`),
  sezioni come "Lezione 002" con numerazione che riparte, risposte marcate (`✓`, `*`), righe "Risposta: B",
  chiavi delle risposte a fine documento o per lezione ("L002 01 B 02 C"). Intestazioni e numeri di pagina
  ripetuti vengono ignorati.
- **File delle soluzioni**: dopo aver letto un paniere in PDF puoi aggiungere, nella stessa anteprima, un
  documento con le soluzioni (PDF o `.txt`). Le soluzioni vengono associate per lezione e numero di domanda,
  solo se anche il testo della domanda coincide; per le domande aperte la risposta viene separata dal testo
  della domanda. Le spiegazioni finiscono nelle note e le risposte segnalate "DA VERIFICARE" o con `*` restano
  evidenziate. Una risposta già presente non viene mai sostituita: se è diversa, la domanda viene segnalata.
  Se nel paniere le opzioni non hanno lettere e la loro divisione è incerta (domanda senza `?`, opzioni lunghe
  che vanno a capo), ma il file delle soluzioni contiene le stesse parole con opzioni A), B), C)…, si usa la
  divisione del file delle soluzioni (la domanda viene segnalata). Nei documenti con `DOMANDA 01` le righe
  `1.`, `2.` e `a)`, `b)` dentro le risposte aperte restano parte della risposta; il rimando `pag. N` viene tolto.
- **Layout del PDF**: quando il PDF lo permette, domanda e opzioni si separano anche in base al carattere (la
  domanda in grassetto) e al rientro (le righe che vanno a capo hanno un altro margine), anche se la domanda non
  termina con `?` o `:`. Nelle risposte aperte dei file delle soluzioni il confine tra domanda e risposta segue il
  cambio di carattere; l'etichetta `ANALOGA` viene tolta dal testo.
- **AI locale nell'anteprima**: se alcune domande hanno una divisione incerta (domanda «aperta» con le opzioni
  attaccate, troppe o troppo poche opzioni), il pulsante **Sistema con l'AI locale** chiede all'AI integrata (o a
  un servizio AI su questo computer) di dividerle. La proposta viene accettata solo se usa esattamente le parole
  del file, nello stesso ordine; l'AI non sceglie la risposta esatta. Fino a 100 domande per volta.
- **Regola «la risposta X è sempre esatta»**: alcune banche dati la dichiarano. In **Impostazioni ›
  Importazione** scegli se chiederlo ogni volta (predefinito: in cima all'anteprima compare la domanda «Sì,
  applicala / No»), applicarla da sola o non applicarla mai. Se l'hai applicata per errore, nella pagina del paniere
  il pulsante **Togli risposte della regola** riporta «senza risposta» le domande che avevano solo quella
  risposta (non quelle che hai cambiato a mano).

Limiti attuali:

- **PDF scansionati**: le pagine senza testo selezionabile vengono lette con il riconoscimento del testo dalle
  immagini (OCR, Tesseract con il modello italiano incluso nell'app, tutto sul computer). Ci vogliono alcuni secondi
  a pagina, al massimo 300 pagine per importazione; il testo letto così può contenere errori e le domande di
  quelle pagine hanno un'affidabilità più bassa. I file delle soluzioni scansionati non vengono ancora letti.
- **PDF protetti da password** o danneggiati non vengono aperti (messaggio esplicito).
- Limiti di dimensione: 10 MB per i CSV, 50 MB e 2000 pagine per i PDF, 5000 domande per importazione.
- La lettura riconosce la **struttura** del documento: l'affidabilità indicata riguarda l'estrazione, non la
  correttezza delle risposte, che restano "risposte originali" da verificare.
- Il contenuto dei file è trattato solo come dato: eventuali istruzioni scritte nei documenti non vengono
  eseguite.

## Verifica delle risposte

Ogni domanda nuova, importata o modificata entra **in automatico** in una coda di verifica, eseguita in
sottofondo senza bloccare l'app. La verifica è sempre separata dalla risposta originale, che non viene mai
modificata: esito, eventuale risposta suggerita, spiegazione, fonti e revisioni dell'utente sono salvati a parte.

- **Stati**: in attesa, in elaborazione, verificata, verifica parziale, da rivedere, non verificabile, errore
  temporaneo. **Esiti**: confermata, probabilmente corretta, probabilmente errata, ambigua, non verificabile.
- **Coda affidabile**: un solo lavoro attivo per domanda; se la domanda non è cambiata non viene verificata di
  nuovo (salvo richiesta esplicita); se l'app si chiude durante una verifica, il lavoro riprende al riavvio;
  gli errori temporanei vengono ritentati fino a 3 volte con attese crescenti, poi restano in "errore
  temporaneo" e si possono riprovare. La coda si può mettere in pausa o svuotare dalla pagina **Verifiche**.
- **Senza AI (predefinito)**: i controlli locali **non confrontano la risposta con fonti** e quindi non dichiarano mai una domanda
  "verificata": la segnalano come "non verificabile" oppure "da rivedere" se manca la risposta, se il documento
  la indica come incerta ("DA VERIFICARE", chiave con `*`), se durante l'importazione c'erano risposte in
  conflitto, opzioni duplicate o più opzioni marcate.
- **Revisione manuale**: dal dettaglio della domanda puoi registrare esito, spiegazione, fonti consultate
  (libro, dispensa, norma, pagina web, appunti), una risposta suggerita e se l'esito dipende da contenuti che
  cambiano nel tempo. Un esito diverso da "non verificabile" va motivato con una spiegazione o una fonte.
- **Storico**: ogni verifica conserva data, modalità (senza AI, locale, cloud, manuale), provider ed esito. Se
  la domanda cambia dopo l'ultima verifica, il dettaglio lo segnala.
- **Con l'AI cloud**: vedi la sezione successiva. L'esito di un modello senza fonti è al massimo "verifica
  parziale", mai "verificata".
- **Regole per ogni verificatore**: l'output di un verificatore viene validato prima del salvataggio; un esito
  "verificata" senza fonti viene rifiutato; i verificatori non disponibili vengono saltati in ordine di
  preferenza. Nessuna fonte o citazione viene generata dall'app.

Le domande importate con versioni precedenti alla 0.3.0 vengono accodate al primo avvio; le segnalazioni
dell'importazione (es. "DA VERIFICARE") sono disponibili solo per le domande importate dalla 0.3.0 in poi.

## Intelligenza artificiale

Quattro modalità, in **Impostazioni › Intelligenza artificiale**: *solo controlli locali* (nessuna AI), *AI
locale*, *AI cloud*, *AI cloud, poi locale* (predefinita: si usa prima l'AI cloud, se è configurata e risponde,
poi quella locale, se è disponibile). Se nessuna AI è disponibile si usano i controlli locali, salvo che tu lo
disattivi. Con la modalità predefinita non parte nulla verso Internet finché non colleghi un servizio cloud con
chiave e consenso.

### AI integrata

- Un modello linguistico (file `.gguf`) eseguito **dentro QUESITA** con llama.cpp: niente programmi da
  installare, niente Internet durante l'uso. Usa la scheda video se c'è (Vulkan), altrimenti il processore; in
  **Impostazioni › Intelligenza artificiale › AI integrata** puoi forzare il solo processore.
- **Aggiungi un file .gguf** copia un modello che hai già nella cartella `modelli-ai\` della cartella dati.
  In alternativa puoi scaricare uno dei modelli consigliati (Qwen3 8B, circa 5 GB, oppure Qwen3 4B, circa 2,5 GB,
  licenza Apache 2.0) da Hugging Face: il download parte solo quando premi il pulsante, mostra l'avanzamento, si
  può annullare e il file viene controllato (dimensione e formato) prima di usarlo. Se si interrompe (rete,
  chiusura dell'app), premendo **Riprendi** continua da dove era arrivato. In modalità offline il
  download è bloccato.
- È il primo servizio locale usato dalle verifiche; **Prova il modello** fa una richiesta di prova. Il modello si
  carica alla prima richiesta (può volerci qualche decina di secondi) e resta in memoria fino a quando cambi
  modello o chiudi l'app. Nei log non finiscono prompt né risposte.
- Requisiti indicativi: per un modello da 8B servono circa 6 GB di memoria video o 8 GB di RAM liberi.

### AI locale (servizi esterni)

- Funziona anche con i servizi che espongono l'API compatibile "Chat Completions" **su questo computer**, come
  **Ollama** (`http://localhost:11434/v1`) e **LM Studio** (`http://localhost:1234/v1`). QUESITA non li installa:
  installa il programma, scarica un modello e avvialo.
- **Cerca AI locale** controlla questi indirizzi e mostra i modelli installati; **Aggiungi** precompila il provider.
  Puoi anche aggiungere a mano un altro servizio su `localhost`.
- I dati restano sul PC: niente chiave (facoltativa), niente consenso, nessun limite giornaliero e nessuna pausa
  per le code lunghe. Prima di ogni uso QUESITA verifica che il servizio risponda; se è spento si passa al
  servizio successivo o ai controlli locali. Se l'AI cloud è momentaneamente non disponibile (per esempio errore
  503), la verifica passa subito all'AI locale.
- I modelli locali possono essere lenti senza scheda grafica: ogni verifica ha fino a 3 minuti. La qualità
  dipende dal modello scelto; gli esiti seguono le stesse regole del cloud (mai "verificata" senza fonti).

### Modalità offline

Con **Modalità offline** attiva QUESITA non fa richieste verso Internet, anche se l'AI cloud è configurata: le
domande usano l'AI locale o i controlli locali e la prova di connessione verso servizi cloud viene bloccata.
Importazione, verifica manuale, copie di sicurezza e tutte le altre funzioni restano disponibili.

### AI cloud

In **Impostazioni › Intelligenza artificiale** puoi collegare uno o più servizi AI con la tua chiave. Nessun
marchio o modello è fisso: scegli il tipo di API, l'indirizzo e il nome del modello.

- **Tipi di API supportati**: API Messages (Anthropic, tramite l'SDK ufficiale) e API compatibile "Chat
  Completions" (`/chat/completions`, offerta da molti servizi). L'indirizzo deve essere `https`; `http` è
  ammesso solo verso questo computer (`localhost`, `127.0.0.1`).
- **Chiavi**: cifrate con il gestore credenziali del sistema operativo (DPAPI su Windows) e salvate nel file
  `credenziali.json` della cartella dati, **mai** nel database, nei backup, nei log o nel codice. L'interfaccia
  mostra solo gli ultimi 4 caratteri; puoi sostituire o eliminare la chiave in ogni momento. Se la cifratura
  del sistema non è disponibile, la chiave non viene salvata. Una cartella dati copiata su un altro computer o
  utente Windows non può decifrare le chiavi: vanno reinserite.
- **Consenso per provider**: prima del primo invio QUESITA mostra cosa parte (testo della domanda, opzioni,
  risposta indicata, codici delle segnalazioni dell'importazione) e cosa no (file importati, note, nomi di
  corsi e panieri). Cambiando indirizzo del servizio il consenso va ridato e, se cambia il dominio, anche la
  chiave.
- **Contenuti trattati come dati**: la domanda viene inviata separata dalle istruzioni, delimitata e codificata;
  il modello è istruito a ignorare istruzioni contenute nel testo e a non inventare fonti o riferimenti. La
  risposta del modello viene validata: se non è nel formato atteso viene scartata.
- **Esiti**: "probabilmente corretta" diventa *verifica parziale*; "probabilmente errata" e "ambigua"
  diventano *da rivedere*; il modello non può dare "confermata". Ogni esito AI riporta che è basato sulle
  conoscenze del modello, senza fonti consultate.
- **Costi sotto controllo**: limite giornaliero di richieste (predefinito 100, prove di connessione incluse);
  contatori di richieste, errori e token per giorno e provider (solo numeri, nessun contenuto); stima indicativa
  dei costi se inserisci i prezzi per milione di token. Se la coda supera la soglia di conferma (predefinita 20
  domande) mentre l'AI cloud è attiva, la coda **va in pausa** e mostra la stima prima di ripartire. Il pulsante
  **Verifica con AI (N)** nella pagina Verifiche, dopo una conferma con stima, accoda le domande non ancora
  valutate dall'AI o da te, entro il limite del giorno.
- **Disponibilità e ripiego**: l'AI cloud si usa solo se è attiva, la modalità offline è spenta, almeno un
  provider ha chiave e consenso, il computer è online e il limite non è raggiunto. Si usa il primo provider pronto; se non risponde si passa al
  successivo. Se nessuno è disponibile si usano i controlli locali (oppure, se lo disattivi, le domande restano
  in attesa). Chiave rifiutata: il lavoro si ferma subito senza ripetere richieste; limiti del servizio, errori
  di rete o del server: nuovo tentativo con attese crescenti.
- **Log**: registrano solo eventi (provider aggiunto, chiave salvata, consenso), mai chiavi, prompt o risposte.
- **Servizi con piano gratuito**: un clic aggiunge un provider già compilato per Google Gemini (piano gratuito di
  AI Studio), Groq od OpenRouter (modelli gratuiti), tutti tramite API compatibile Chat Completions. Servono
  comunque la tua chiave e il consenso. Limiti, modelli e condizioni li decide il fornitore e possono cambiare; nei
  piani gratuiti alcuni fornitori possono usare i dati inviati per migliorare i propri servizi.

### Ricerca fonti (servizi gratuiti)

In **Impostazioni › Ricerca fonti** puoi attivare servizi di ricerca da usare nella **revisione manuale** di una
domanda (pulsante "Cerca fonti sul web"). Tutti sono disattivati per impostazione predefinita.

- **Wikipedia**: gratuito e senza chiave, nella lingua che scegli.
- **Brave Search**: ricerca su tutto il web con la tua chiave (piano gratuito con crediti mensili), cifrata come
  le chiavi AI.
- Viene inviato solo il testo della domanda (accorciato), e solo quando premi il pulsante. Niente in modalità
  offline. Limite giornaliero di ricerche (predefinito 50).
- I risultati sono quelli restituiti dal servizio (titolo, indirizzo https, anteprima): QUESITA non li genera e
  non li considera una verifica. "Usa come fonte" li aggiunge alle fonti della revisione, che salvi tu.

## Quiz e ripasso

La pagina **Quiz** usa solo le domande che hanno una **risposta indicata dalla fonte** (quella importata o
inserita): la correzione non si basa mai su un esito dell'AI. Funziona completamente offline.

- **Esercitazione**: scegli panieri, tipi di domanda (scelta multipla, aperte), numero di domande e se vedere
  la correzione subito o alla fine.
- **Simulazione d'esame**: la correzione arriva solo alla fine.
- **Simulazione personalizzata**: tempo massimo in minuti (allo scadere la sessione si chiude e le risposte
  oltre il tempo non vengono accettate) e punteggio facoltativo con punti per risposta giusta, sbagliata (anche
  negativi, es. -0,25) e non data.
- **Ripasso di oggi (ripetizione spaziata)**: tornano le domande sbagliate e quelle giuste il cui intervallo è
  scaduto; l'intervallo cresce con le risposte giuste consecutive (1, 3, 7, 14, 30, 60 giorni). Calcolato dalle
  risposte realmente registrate.
- **Ripasso**: pulsanti rapidi per le domande sbagliate l'ultima volta, le **preferite**, quelle segnalate "da
  rivedere" dalla verifica e quelle mai affrontate.
- **Piano di studio** in dashboard: per ogni esame in programma, domande giuste su quelle della materia e quante
  farne al giorno per finire in tempo, con un pulsante per iniziare.
- **Attività** in dashboard: risposte giuste e sbagliate degli ultimi 14 giorni, giorni di studio consecutivi e
  panieri da rinforzare.
- **Parole chiave**: quiz e lettura possono limitarsi alle domande che contengono tutte le parole indicate.
- **Preferite**: pulsante "Segna" durante il quiz e segnalibro nella lettura.
- **Lettura** (menu Studio › Lettura): tutte le domande con la risposta esatta della fonte evidenziata, filtrabili
  per paniere, parole chiave, sbagliate, mai affrontate o preferite. Si possono nascondere le risposte e scoprirle
  una alla volta, **ascoltare** domanda e risposta con la sintesi vocale di Windows (lingua e voce a scelta tra quelle
  installate, velocità da 0,75× a 2×) e **stampare o salvare in PDF**. Un pulsante avvia un quiz sulle stesse domande.
- **Azzera progressi**: per tutti i panieri o per uno solo, le domande tornano "mai affrontate" e spariscono da
  "sbagliate"; facoltativamente si tolgono anche le preferite. Lo storico delle sessioni resta (si cancella da
  Impostazioni › Cancella dati).
- Domande e opzioni sono mescolate. Nella scelta multipla si possono selezionare più opzioni (anche con le
  lettere della tastiera); la risposta è giusta solo se coincide esattamente con quella indicata dalla fonte.
- Le domande aperte si **autovalutano**: scrivi la risposta (facoltativo), mostra quella della fonte e indica
  se era giusta.
- Se la verifica segnala una domanda come "da rivedere", il quiz lo dice accanto alla correzione.
- Ogni sessione salva una copia del testo delle domande: modificare o eliminare una domanda non altera le
  sessioni già fatte.
- **Progressi**: domande affrontate, giuste e sbagliate all'ultima risposta, per paniere. Derivano solo dalle
  risposte date nei quiz; le domande saltate non contano.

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
| `npm test` | Esegue i test (dominio, migrazioni, persistenza, copie di sicurezza, confini tra i livelli) |
| `npm run typecheck` | Controllo dei tipi TypeScript |
| `npm run build` | Compila l'app in `out/` |
| `npm run e2e` | Compila e apre la vera app su una cartella dati temporanea per i test end-to-end (Playwright) |
| `npm run dist:win` | Crea installatore, exe portable e versione zip in `release/` (da eseguire su Windows) |

## Versione portable per Windows

`npm run dist:win` produce tre versioni, nessuna richiede diritti di amministratore:

- `release\QUESITA-0.18.1-setup.exe`: **installatore** (consigliato). Crea i collegamenti sul Desktop e nel menu
  Start, si avvia in fretta e si disinstalla da Impostazioni di Windows › App. La disinstallazione non cancella i dati.
- `release\QUESITA-0.18.1-portable.exe`: un solo file. Si estrae in una cartella temporanea a ogni avvio,
  quindi l'apertura richiede qualche secondo in più.
- `release\QUESITA-0.18.1-win.zip`: da estrarre in una cartella (ad esempio `D:\QUESITA-app`) e avviare con
  `QUESITA.exe`. **Si apre più in fretta** perché non deve estrarsi ogni volta.

L'installatore e la versione zip usano la cartella del profilo utente; la versione portatile crea la cartella
`QUESITA-data` accanto all'exe (vedi sotto). Al primo avvio Windows SmartScreen può mostrare un
avviso perché l'exe non è firmato digitalmente: scegli "Ulteriori informazioni" e poi "Esegui comunque".

### Dove sono salvati i dati

I dati sono **separati dall'exe**, quindi sostituirlo o aggiornarlo non li cancella. La cartella viene
scelta in quest'ordine:

1. variabile d'ambiente `QUESITA_DATA_DIR`, se impostata;
2. cartella `QUESITA-data` **accanto all'exe**: la versione portatile la crea da sola al primo avvio, copiandoci i dati
   già presenti in `%APPDATA%\QUESITA` (l'originale resta; i modelli AI si copiano a parte dalle impostazioni). Se la
   cartella non si può creare (disco protetto) si usa il profilo utente. Per la versione zip crea tu la cartella vuota
   vicino a `QUESITA.exe` per attivarla;
3. altrimenti `%APPDATA%\QUESITA` (ad esempio `C:\Users\<nome>\AppData\Roaming\QUESITA`).

La cartella in uso è indicata in **Impostazioni › Dati e backup**, con un pulsante per aprirla.

I modelli dell'AI integrata stanno nella sottocartella `modelli-ai`, visibile in **Impostazioni › Intelligenza
artificiale › Cartella dei modelli**: per aggiungere un modello basta copiarci un file `.gguf` e premere «Aggiorna
l'elenco». Il file `catalogo-modelli.json` nella stessa cartella elenca i modelli proposti per il download e si può
modificare con il modulo «Aggiungi un modello» o con il Blocco note (nome, file `.gguf`, indirizzo `https`); le voci non valide vengono ignorate e segnalate.

```
QUESITA\
  quesita.sqlite        database (domande, panieri, verifiche, quiz, impostazioni)
  credenziali.json      chiavi API cifrate con il sistema (solo se ne salvi una)
  backup\               copie di sicurezza
  archivio\             copie dei file importati (solo se lo scegli durante l'importazione)
  lezioni\              file allegati alle lezioni (una cartella per lezione)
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
- **Copia in un'altra cartella** (es. OneDrive, chiavetta): scelta in Impostazioni › Copie di sicurezza, riceve una
  copia automatica al giorno (stesso numero di copie conservate) e permette di ripristinare da lì.
- **Pre-migrazione**: creata prima di ogni aggiornamento dello schema. Non viene mai eliminata automaticamente.
- **Di sicurezza** (`sicurezza-…`): creata in automatico prima di un ripristino o di una cancellazione completa.

Le copie contengono il database (domande, lezioni, quiz, impostazioni), **non** i file allegati alle lezioni:
per salvarli copia anche la cartella `lezioni\` della cartella dati.

### Ripristino

Da **Impostazioni › Copie di sicurezza**:

- **Ripristina** accanto a una copia dell'elenco, oppure **Ripristina da file…** per una copia esterna (viene
  prima copiata nella cartella dei backup come `importata-…`).
- QUESITA controlla la copia (integrità, che sia un database QUESITA, versione non più recente dell'app) e
  mostra quante domande e panieri contiene. Dopo la conferma si riavvia, salva una copia dello stato attuale e
  sostituisce i dati. Al riavvio un avviso conferma l'operazione e indica dove è la copia dello stato precedente.
- Una copia di uno schema più vecchio viene aggiornata automaticamente, come in un normale aggiornamento.

### Cancellazione dei dati

Da **Impostazioni › Cancella dati**, sempre con conferma:

- cronologia delle verifiche (le domande tornano "da verificare");
- sessioni e progressi dei quiz;
- statistiche d'uso dell'AI;
- file importati archiviati;
- **Elimina tutti i dati**: database, chiavi salvate e file archiviati. Le copie di sicurezza restano e prima
  viene creata una copia dello stato attuale. L'app si riavvia vuota.

La cache dell'interfaccia (`electron\`) non contiene dati personali e si ricrea da sola; i log contengono solo
eventi tecnici e si possono eliminare a mano ad app chiusa.

### Ripristino manuale

Se l'app non si apre, la procedura manuale resta possibile:

1. Chiudi QUESITA.
2. Apri la cartella dati (Impostazioni › "Apri la cartella dati", oppure `%APPDATA%\QUESITA`).
3. Rinomina `quesita.sqlite` in `quesita-vecchio.sqlite` ed elimina, se presenti, `quesita.sqlite-wal` e
   `quesita.sqlite-shm`.
4. Copia il file di backup scelto nella cartella dati e rinominalo `quesita.sqlite`.
5. Avvia QUESITA.

### Limiti della versione portable

- L'exe portable si estrae in una cartella temporanea a ogni avvio: l'apertura richiede qualche secondo.
  Per un avvio più rapido usa la versione zip.
- Non si integra con il menu Start e non si aggiorna da solo.
- Si può aprire una sola finestra di QUESITA alla volta, per non usare lo stesso database due volte.
- In modalità chiavetta USB non rimuovere la chiavetta con l'app aperta.

## Architettura

```
src/
  core/      dominio: modelli, validazione (zod), casi d'uso, verifica e adattatori AI. Nessuna dipendenza da
             Electron o database.
  db/        persistenza SQLite: migrazioni versionate, adattatore del repository, impostazioni, backup.
  main/      processo principale Electron: cartella dati, finestra, IPC, log, chiavi cifrate (safeStorage).
  preload/   ponte sicuro tra interfaccia e processo principale (un solo canale IPC).
  shared/    contratto IPC tipizzato tra interfaccia e processo principale.
  renderer/  interfaccia React in italiano.
tests/       test automatici (Vitest).
```

I confini tra i livelli sono controllati da un test (`tests/architecture.test.ts`): il dominio non può importare
Electron, il database o il file system, e l'interfaccia non può usare Node.js. Come questa struttura può
evolvere verso un servizio online è descritto in [docs/EVOLUZIONE-SAAS.md](docs/EVOLUZIONE-SAAS.md).

Scelte principali:

- **Electron + TypeScript + React**: un solo linguaggio in tutto il progetto ed exe portable nativo.
  Il dominio in `src/core` potrà essere riusato da un futuro backend SaaS (vedi
  [Evoluzione verso il SaaS](docs/EVOLUZIONE-SAAS.md)).
- **SQLite (`node:sqlite`)**: database locale in un unico file, senza moduli nativi da compilare.
  Il dominio dipende solo dalle interfacce di persistenza (`QuesitaRepository` e gli store di import, verifica e
  quiz). Oggi sono sincrone come `node:sqlite`; un database remoto richiederà di renderle asincrone e poi un
  nuovo adattatore.
- **Identificativi UUID** e date ISO 8601: stabili e pronti per una futura sincronizzazione.
- **Sicurezza**: `contextIsolation`, `sandbox`, niente Node.js nell'interfaccia, Content Security Policy,
  navigazione esterna bloccata, IPC con elenco chiuso di operazioni e input validati nel processo principale.

### Modello dati (schema v8)

```
courses 1─* subjects 1─* panieri 1─* questions 1─* question_options
                     1─* exams       panieri 1─* import_batches 1─* questions (provenienza)
questions 1─* verification_jobs (coda)     questions 1─* verifications 1─* verification_sources
app_settings (chiave/valore)   ai_usage (giorno, provider: richieste, token, errori)   schema_migrations
quiz_sessions 1─* quiz_items ─? questions (copia del testo e della risposta al momento della sessione)
subjects 1─* lessons 1─* lesson_files      questions 1─? question_marks (preferite)   questions 1─? question_progress_resets
agenda_events (ripetizione, promemoria) ─? subjects   questions 1─? question_notes (nota personale)
study_sessions (timer di studio) ─? subjects
```

`import_batches` conserva le bozze di importazione e il riepilogo di quelle completate. Le domande importate
hanno `source_batch_id`, `source_ref` (posizione nel file), `import_confidence` ed `extracted_answer`
(risposta come trovata nel documento). L'aggiornamento da v1 a v2 è automatico, preceduto da una copia di
sicurezza.

`verification_jobs` è la coda (con impronta del contenuto, tentativi e prossimo tentativo), `verifications` lo
storico degli esiti e `verification_sources` le fonti di ciascun esito. `questions.verification_status` è lo
stato mostrato, `questions.import_flags` le segnalazioni dell'importazione. L'aggiornamento a v3 è automatico.

`ai_usage` (v4) contiene solo contatori giornalieri per provider. Provider e opzioni AI sono in `app_settings`;
le chiavi no (sono nel file cifrato `credenziali.json`).

`quiz_sessions` e `quiz_items` (v5) salvano le sessioni di quiz: ogni elemento conserva una copia di testo,
opzioni e risposta della fonte, oltre alla risposta data e all'esito. Se la domanda viene eliminata la sessione
resta (il collegamento diventa vuoto). I progressi si calcolano da queste tabelle.

`lessons` e `lesson_files` (v6) descrivono lezioni e file allegati (nome, dimensione, data); i file sono nella
cartella `lezioni\`. `question_marks` contiene le preferite; `question_progress_resets` la data dell'ultimo
azzeramento per domanda: le risposte precedenti restano nello storico ma non contano più nei progressi.

Le cancellazioni sono a cascata, sempre precedute da una conferma con il riepilogo degli elementi coinvolti.
`questions.original_answer_text` e `question_options.is_original_correct` contengono **solo** la risposta
della fonte: gli esiti di verifica sono nelle tabelle `verifications` e `verification_sources`.

## Roadmap

| Milestone | Contenuto | Stato |
| --- | --- | --- |
| 1 | App desktop, navigazione, impostazioni, persistenza, gestione manuale di corsi, materie, esami, panieri e domande | **Completata** |
| 2 | Importazione CSV e PDF con anteprima, revisione e risposte già presenti, file delle soluzioni | **Completata** |
| 3 | Verifica automatica: coda, stati, fonti, revisione manuale | **Completata** |
| 4 | Provider AI cloud e gestione sicura delle chiavi | **Completata** (da provare con una chiave reale) |
| 5 | Provider AI locale opzionale e modalità offline completa | **Completata** (da provare con Ollama o LM Studio reali) |
| 6 | Quiz, ripasso, progressi, ripristino backup, cancellazione dati, versione zip | **Completata** |
| 7 | Preparazione architetturale e documentazione per il SaaS (confini verificati da test, percorso documentato; nessuna funzione SaaS implementata) | **Completata** |

## Licenza

Apache License 2.0. Vedi [LICENSE](LICENSE).
