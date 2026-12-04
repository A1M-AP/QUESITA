/**
 * Guida integrata: spiega i flussi principali in modo semplice. Funziona offline e descrive solo
 * funzioni realmente presenti nell'app.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { VERIFICATION_STATES } from '../../../core/verification/types'
import { Icon, IconBadge, type IconName, type Tone } from '../components/icons'
import { PageHeader } from '../components/ui'
import { useNav, type Route } from '../nav'
import { StateTag } from './verification'

interface GuideSection {
  id: string
  title: string
  icon: IconName
  tone: Tone
  body: ReactNode
}

function Tip({ children, warn }: { children: ReactNode; warn?: boolean }) {
  return (
    <p className={`guide-tip${warn ? ' guide-tip-warn' : ''}`}>
      <Icon name={warn ? 'warn' : 'idea'} />
      <span>{children}</span>
    </p>
  )
}

function Go({ to, children }: { to: Route; children: ReactNode }) {
  const nav = useNav()
  return (
    <button className="link" onClick={() => nav(to)}>
      {children}
      <Icon name="next" size={14} />
    </button>
  )
}

const SECTIONS: GuideSection[] = [
  {
    id: 'primi-passi',
    title: 'Primi passi',
    icon: 'rocket',
    tone: 'accent',
    body: (
      <>
        <p>QUESITA organizza lo studio in quattro livelli: corso, materia, paniere e domande.</p>
        <ol className="guide-steps">
          <li>
            <div>
              <strong>Crea un corso</strong> (ad esempio “Informatica”). <Go to={{ page: 'courses' }}>Vai ai corsi</Go>
            </div>
          </li>
          <li>
            <div>
              <strong>Aggiungi una materia</strong> dentro il corso. Nella materia trovi le <strong>lezioni</strong> (con i file che
              vuoi) e le date degli esami.
            </div>
          </li>
          <li>
            <div>
              <strong>Crea un paniere</strong>: è la raccolta di domande su cui ti eserciterai. I panieri hanno una sezione tutta loro
              nel menu. <Go to={{ page: 'panieri' }}>Vai ai panieri</Go>
            </div>
          </li>
          <li>
            <div>
              <strong>Inserisci le domande</strong> a mano oppure importale da un file CSV o PDF.{' '}
              <Go to={{ page: 'import' }}>Importa</Go>
            </div>
          </li>
          <li>
            <div>
              <strong>Esercitati</strong> con quiz e ripasso. <Go to={{ page: 'quiz' }}>Quiz e ripasso</Go>
            </div>
          </li>
        </ol>
        <Tip>Tutti i dati restano su questo computer. Internet serve solo se attivi un’AI cloud o la ricerca fonti.</Tip>
        <h3>Muoversi e personalizzare</h3>
        <ul>
          <li>
            <strong>Indietro</strong>, in alto a sinistra, torna alla pagina precedente (anche con Alt+← o il tasto “indietro” del mouse).
          </li>
          <li>
            <strong>Cerca (Ctrl+K)</strong>, in alto: una sola casella per trovare domande, panieri, corsi, materie, lezioni, esami e
            impegni, o per aprire qualsiasi pagina. Frecce per scegliere, Invio per aprire.
          </li>
          <li>
            Il menu è diviso in gruppi (Studio, Agenda, Contenuti, Controllo): un clic sul nome del gruppo lo chiude o lo riapre. Guida e
            Impostazioni sono le icone in fondo, accanto all’interruttore del tema.
          </li>
          <li>
            L’interruttore <strong>sole/luna</strong> in fondo al menu passa dal tema chiaro a quello scuro. In Impostazioni › Aspetto
            scegli tra come il sistema, chiaro, scuro e <strong>alto contrasto</strong>.
          </li>
          <li>
            Il pulsante in alto a sinistra, accanto a Indietro, <strong>riduce il menu</strong> a sole icone e lo riapre (anche con
            Ctrl+B). La scelta resta salvata. Il <strong>logo QUESITA</strong> riporta sempre alla dashboard.
          </li>
          <li>
            <strong>Calendario</strong> è la tua agenda: oltre agli esami puoi aggiungere <strong>webinar, lezioni, sessioni di studio,
            scadenze e appuntamenti</strong>, con orario e luogo o link. Un impegno può <strong>ripetersi</strong> (ogni giorno, settimana,
            due settimane o mese, fino a una data) e avere un <strong>promemoria</strong> con l’anticipo che vuoi. Con{' '}
            <strong>Importa .ics</strong> ed <strong>Esporta .ics</strong> scambi l’agenda con Google Calendar, Outlook o il calendario del
            telefono. Scegli un giorno per vedere, aggiungere o togliere; doppio clic
            (o il tasto N) per un nuovo impegno; frecce per spostarti. Un trattino verde segna i giorni in cui hai studiato. Gli impegni
            dei prossimi giorni compaiono anche nella dashboard.
          </li>
          <li>
            <strong>Esami</strong> raccoglie tutti gli appelli con il conto alla rovescia. Per ogni esame la dashboard calcola un
            <strong> piano di studio</strong>: quante domande fare al giorno per arrivare pronti.
          </li>
          <li>
            <strong>Promemoria</strong>: QUESITA mostra una notifica di Windows qualche giorno prima di ogni esame, con l’anticipo
            scelto per gli impegni che hanno un promemoria e la mattina per gli altri impegni del giorno. Si attivano in Impostazioni ›
            Promemoria.
          </li>
          <li>
            Puoi <strong>trascinare i file</strong>: un PDF o CSV nella pagina Importa, qualsiasi file su una lezione. Trascinando un file
            di una lezione fuori dalla finestra lo copi in una cartella o in un’altra app.
          </li>
        </ul>
      </>
    )
  },
  {
    id: 'importazione',
    title: 'Importare domande da file',
    icon: 'upload',
    tone: 'teal',
    body: (
      <>
        <p>
          Da <strong>Importa</strong> scegli il file: di base nasce un <strong>nuovo paniere</strong> con il nome del file, senza bisogno
          di creare corsi o materie (puoi collegarlo a un corso o a una materia subito o più tardi, da “Modifica” nel paniere). In
          alternativa scegli un paniere esistente. Niente viene salvato finché non confermi.
        </p>
        <h3>Formati</h3>
        <ul>
          <li>
            <strong>CSV</strong> (anche salvato da Excel): colonne come Domanda, A, B, C…, Risposta, Note. Puoi cambiare
            l’assegnazione delle colonne nell’anteprima.
          </li>
          <li>
            <strong>PDF con testo selezionabile</strong>: domande numerate, opzioni con lettera, risposte marcate (✓, *) o
            indicate come “Risposta: B”, chiavi delle risposte a fine documento.
          </li>
          <li>
            <strong>File delle soluzioni</strong> (PDF o .txt): dopo aver letto un paniere puoi aggiungerlo nella stessa
            anteprima. Le risposte vengono associate solo se lezione, numero e testo coincidono.
          </li>
        </ul>
        <h3>L’anteprima</h3>
        <ul>
          <li>In rosso i problemi che bloccano l’importazione, in giallo gli avvisi da controllare.</li>
          <li>Puoi correggere testo, opzioni e risposta, o escludere una domanda.</li>
          <li>Le domande già presenti nel paniere sono escluse in automatico. Nulla viene sovrascritto.</li>
          <li>Se chiudi l’app, l’anteprima resta in “Importazioni da completare”.</li>
        </ul>
        <Tip warn>
          I PDF scansionati (solo immagini) vengono letti con il riconoscimento del testo (OCR), sul computer: ci vuole qualche
          secondo a pagina e il testo può contenere errori, quindi controlla bene l’anteprima.
        </Tip>
      </>
    )
  },
  {
    id: 'domande',
    title: 'Domande e risposte',
    icon: 'question',
    tone: 'accent',
    body: (
      <>
        <p>Ogni domanda ha una <strong>risposta originale</strong>: quella indicata dalla fonte (il paniere, il PDF, il file).</p>
        <ul>
          <li>
            <strong>Scelta multipla</strong>: da 2 a 26 opzioni, anche più di una corretta.
          </li>
          <li>
            <strong>Aperta</strong>: con il testo della risposta indicata dalla fonte.
          </li>
        </ul>
        <p>
          La risposta originale non viene mai modificata dalla verifica: gli esiti, le spiegazioni e le fonti sono salvati a
          parte, così distingui sempre cosa dice il documento da cosa dice la verifica.
        </p>
        <p>
          In <Go to={{ page: 'questions' }}>Domande</Go> puoi cercare nel testo, nelle opzioni e nelle risposte e filtrare per
          corso, materia, paniere, tipo e stato di verifica.
        </p>
      </>
    )
  },
  {
    id: 'verifica',
    title: 'Verifica delle risposte',
    icon: 'verify',
    tone: 'success',
    body: (
      <>
        <p>
          Ogni domanda nuova, importata o modificata entra da sola nella coda di verifica, che lavora in sottofondo. Dalla
          pagina <Go to={{ page: 'verification' }}>Verifiche</Go> puoi metterla in pausa, svuotarla o riprovare gli errori.
        </p>
        <p>
          La pagina <Go to={{ page: 'review' }}>Revisione</Go> ti fa sistemare le domande una alla volta: in “Da rivedere” confermi o
          correggi quelle segnalate dalla verifica; in “Senza risposta” completi quelle importate senza risposta, a mano (con le lettere
          da tastiera), usando la proposta dell’AI se c’è, oppure abbinando al paniere un <strong>file delle soluzioni</strong> (PDF o
          testo). Le proposte dell’AI vanno sempre controllate.
        </p>
        <h3>Cosa significano gli stati</h3>
        <div className="guide-legend">
          {VERIFICATION_STATES.filter((s) => s !== 'none').map((s) => (
            <StateLegend key={s} state={s} />
          ))}
        </div>
        <Tip>
          Senza AI i controlli locali non confrontano la risposta con fonti: non dichiarano mai una domanda “verificata”, ma
          segnalano quelle da rivedere. Puoi sempre registrare una <strong>revisione manuale</strong> dal dettaglio della domanda.
        </Tip>
        <h3>Cercare fonti sul web</h3>
        <p>
          Nella revisione manuale il pulsante <strong>Cerca fonti sul web</strong> cerca il testo della domanda con i servizi gratuiti che
          hai attivato in <Go to={{ page: 'settings' }}>Impostazioni › Ricerca fonti</Go> (Wikipedia senza chiave, Brave Search con la tua
          chiave). Con “Usa come fonte” il risultato (titolo, indirizzo e anteprima reali) entra tra le fonti della revisione. Apri
          sempre la pagina e controlla che confermi la risposta.
        </p>
        <p>
          Per un paniere <strong>senza risposte</strong>, nella pagina del paniere c’è <strong>Trova le risposte con l’AI</strong>: per ogni
          domanda senza risposta (fino a 50 per volta) QUESITA cerca il testo con gli stessi servizi e chiede all’AI (prima il cloud, se
          attivo, poi l’AI locale) di scegliere la risposta esatta in base ai risultati. Le risposte trovate sono segnate come «trovate
          dall’AI, da controllare», con la fiducia e i link reali della ricerca; quelle incerte restano senza risposta. Puoi fermare la
          ricerca in qualsiasi momento.
        </p>
      </>
    )
  },
  {
    id: 'ai',
    title: 'Intelligenza artificiale',
    icon: 'ai',
    tone: 'violet',
    body: (
      <>
        <p>L’AI è facoltativa e disattivata all’inizio. Si configura in Impostazioni › Intelligenza artificiale.</p>
        <ul>
          <li>
            <strong>AI locale</strong> (Ollama, LM Studio): gira sul tuo computer, non invia dati in rete e non ha costi per
            richiesta. “Cerca AI locale” la trova da sola se è avviata.
          </li>
          <li>
            <strong>AI cloud</strong>: richiede una chiave del fornitore e il tuo consenso. Prima del primo invio vedi quali dati
            partono. Le chiavi sono cifrate dal sistema e non sono mai mostrate per intero.
          </li>
          <li>
            <strong>Costi</strong>: imposti un limite di richieste al giorno; oltre una soglia la coda si ferma e mostra una stima
            prima di inviare.
          </li>
          <li>
            <strong>Modalità offline</strong>: blocca ogni richiesta verso Internet; tutto il resto funziona.
          </li>
        </ul>
        <Tip warn>Un esito dell’AI senza fonti è al massimo “verifica parziale”: controlla sempre le risposte importanti.</Tip>
        <p>
          <Go to={{ page: 'guide', section: 'ai-cloud' }}>Come impostare l’AI cloud</Go> ·{' '}
          <Go to={{ page: 'guide', section: 'ai-locale' }}>Come impostare l’AI locale</Go> ·{' '}
          <Go to={{ page: 'settings' }}>Apri le impostazioni AI</Go>
        </p>
      </>
    )
  },
  {
    id: 'ai-cloud',
    title: 'Impostare l’AI cloud passo per passo',
    icon: 'key',
    tone: 'accent',
    body: (
      <>
        <p>
          L’AI cloud usa un servizio su Internet con una <strong>chiave API</strong>: una “password” personale che il servizio ti dà e
          che QUESITA usa per chiamarlo a tuo nome. La chiave si crea sul sito del servizio; i servizi con piano gratuito hanno limiti
          di richieste, quelli a pagamento chiedono di caricare un credito.
        </p>
        <h3>1. Crea la chiave sul sito del servizio</h3>
        <ul>
          <li>
            <strong>Google Gemini</strong> (piano gratuito): accedi con un account Google ad AI Studio (aistudio.google.com), apri “Get
            API key” e crea una chiave. Nel piano gratuito Google può usare i contenuti inviati per migliorare i propri servizi.
          </li>
          <li>
            <strong>Groq</strong> (piano gratuito): registrati su console.groq.com, apri “API Keys” e crea una chiave.
          </li>
          <li>
            <strong>OpenRouter</strong> (molti modelli, alcuni gratuiti): registrati su openrouter.ai, apri “Keys” e crea una chiave.
            I modelli gratuiti hanno il nome che termina con “:free”.
          </li>
          <li>
            <strong>Anthropic (Claude)</strong> (a pagamento): registrati su console.anthropic.com, carica un credito in “Billing” e
            crea una chiave in “API Keys”.
          </li>
          <li>
            <strong>Altri servizi compatibili</strong> (ad esempio OpenAI o Mistral): crea la chiave nel loro pannello e usa il tipo
            “API compatibile Chat Completions” con l’indirizzo indicato dal servizio (per OpenAI <code>https://api.openai.com/v1</code>,
            per Mistral <code>https://api.mistral.ai/v1</code>).
          </li>
        </ul>
        <Tip>
          Copia la chiave appena creata: molti servizi la mostrano una volta sola. Non condividerla e non incollarla in documenti o
          chat.
        </Tip>
        <h3>2. Aggiungi il servizio in QUESITA</h3>
        <ol>
          <li>
            Apri <Go to={{ page: 'settings' }}>Impostazioni</Go> › Intelligenza artificiale.
          </li>
          <li>
            Per Gemini, Groq e OpenRouter premi <strong>Aggiungi</strong> nel riquadro “Servizi AI cloud con piano gratuito”: indirizzo
            e tipo sono già compilati (per OpenRouter scrivi il nome del modello). Per gli altri usa <strong>Aggiungi provider</strong>.
          </li>
          <li>
            Sulla scheda del provider premi <strong>Inserisci la chiave</strong> e incollala. Viene cifrata da Windows; poi vedrai solo
            gli ultimi caratteri.
          </li>
          <li>
            Premi <strong>Leggi cosa viene inviato e acconsenti</strong>: senza consenso non parte nulla.
          </li>
          <li>
            Premi <strong>Prova la connessione</strong>. Se fallisce, il messaggio dice il motivo (chiave rifiutata, modello non
            trovato, limite raggiunto…).
          </li>
          <li>
            In alto scegli la modalità <strong>AI cloud</strong> (oppure <strong>AI locale, poi cloud</strong>).
          </li>
          <li>
            Nella pagina <Go to={{ page: 'verification' }}>Verifiche</Go> usa <strong>Verifica con AI</strong>: prima di partire vedi
            quante richieste servono e, se hai indicato i prezzi, la stima dei costi.
          </li>
        </ol>
        <Tip warn>
          Limiti, modelli e condizioni li decide il fornitore e possono cambiare. Se un modello non esiste più, cambia il nome del
          modello con “Modifica” e prova di nuovo. Imposta un limite di richieste al giorno basso finché non conosci i costi.
        </Tip>
      </>
    )
  },
  {
    id: 'ai-locale',
    title: 'Impostare l’AI locale (senza Internet)',
    icon: 'cpu',
    tone: 'teal',
    body: (
      <>
        <p>
          L’AI locale gira sul tuo computer: i dati non escono dal PC, non servono chiavi e non ci sono costi. Serve un programma
          gratuito che esegue i modelli; è più lenta del cloud, soprattutto senza una scheda grafica dedicata, e i modelli occupano
          diversi GB su disco.
        </p>
        <h3>Con Ollama</h3>
        <ol>
          <li>Scarica e installa Ollama dal sito ufficiale (ollama.com). Si avvia da solo e resta nell’area di notifica.</li>
          <li>
            Apri il Prompt dei comandi e scarica un modello, ad esempio uno piccolo: <code>ollama pull llama3.2</code>. Con più memoria
            puoi scegliere modelli più grandi e più precisi dall’elenco sul sito.
          </li>
          <li>Lascia Ollama avviato.</li>
        </ol>
        <h3>Con LM Studio</h3>
        <ol>
          <li>Scarica e installa LM Studio (lmstudio.ai).</li>
          <li>Cerca e scarica un modello dalla sezione di ricerca dei modelli.</li>
          <li>Nella sezione per sviluppatori avvia il server locale (porta 1234) con il modello caricato.</li>
        </ol>
        <h3>Collegalo a QUESITA</h3>
        <ol>
          <li>
            In <Go to={{ page: 'settings' }}>Impostazioni</Go> › Intelligenza artificiale premi <strong>Cerca AI locale</strong>.
          </li>
          <li>
            Accanto al servizio trovato premi <strong>Aggiungi</strong> e scegli il modello. Non servono chiave né consenso: i dati restano
            sul computer.
          </li>
          <li>
            Premi <strong>Prova la connessione</strong>, poi scegli la modalità <strong>AI locale</strong> (oppure <strong>AI locale, poi
            cloud</strong>).
          </li>
        </ol>
        <Tip>
          Con la <strong>Modalità offline</strong> attiva QUESITA non fa richieste verso Internet, ma l’AI locale continua a funzionare.
        </Tip>
      </>
    )
  },
  {
    id: 'quiz',
    title: 'Quiz, ripasso e progressi',
    icon: 'quiz',
    tone: 'violet',
    body: (
      <>
        <p>
          I quiz usano solo le domande con una risposta indicata dalla fonte. La correzione non dipende mai dall’AI.
        </p>
        <ul>
          <li>
            <strong>Esercitazione</strong>: scegli panieri, tipi di domanda, quante domande e se vedere la correzione subito o
            alla fine.
          </li>
          <li>
            <strong>Simulazione d’esame</strong>: la correzione arriva solo alla fine. Puoi impostare un <strong>tempo</strong> (allo
            scadere la simulazione si chiude da sola) e un <strong>punteggio</strong> con i punti per risposta giusta, sbagliata (anche
            negativi) e non data.
          </li>
          <li>
            <strong>Simulazione realistica</strong>: domande e opzioni in ordine casuale, nessun aiuto (niente preferite, note o avvisi
            fino alla fine) e, se vuoi, <strong>schermo intero</strong> come in aula. F11 o Esc per uscire dallo schermo intero.
          </li>
          <li>
            <strong>Flashcard</strong>: leggi la domanda, pensa alla risposta, gira la carta (clic o Spazio) e indica se la sapevi (1) o
            no (2). Le carte che non sai tornano presto nel ripasso di oggi.
          </li>
          <li>
            <strong>Ripasso di oggi</strong> (ripetizione spaziata): le domande sbagliate tornano subito, quelle giuste dopo 1, 3, 7, 14,
            30 e 60 giorni.
          </li>
          <li>
            <strong>Note personali</strong>: sotto ogni domanda puoi scrivere “La tua nota”, una spiegazione con parole tue. La rivedi in
            Lettura, nelle flashcard e dopo un errore nei quiz. Modificarla non cambia la domanda.
          </li>
          <li>
            <strong>Timer di studio</strong> (in alto a destra): blocchi di concentrazione (25 minuti, o quanto vuoi) e pause. Il tempo
            viene registrato, anche per materia, nelle statistiche.
          </li>
          <li>
            <strong>Statistiche</strong>: giorni di fila, andamento settimanale per materia, domande sbagliate più spesso, tempo di studio
            e quanto sei pronto per ogni esame (in base alle tue ultime risposte, non è una previsione del voto).
          </li>
          <li>
            <strong>Esporta</strong>: dalla pagina di un paniere (o da Panieri per tutte) salvi le domande in <strong>PDF</strong> da
            stampare, con le risposte evidenziate, in fondo o senza, oppure in un file per <strong>Excel</strong>. Lo storico dei quiz si
            esporta da Quiz e ripasso.
          </li>
          <li>
            <strong>Ripasso</strong>: un clic per le domande sbagliate l’ultima volta, le <strong>preferite</strong>, quelle da rivedere
            o mai affrontate.
          </li>
          <li>
            <strong>Parole chiave</strong>: limita quiz e lettura alle domande che contengono certe parole.
          </li>
          <li>
            <strong>Preferite</strong>: segna una domanda con il pulsante “Segna” nel quiz o con il segnalibro nella lettura.
          </li>
          <li>
            <strong>Lettura</strong>: tutte le domande con la risposta esatta evidenziata, filtrabili per paniere, parole chiave,
            sbagliate o preferite. Puoi nascondere le risposte e scoprirle una alla volta, <strong>ascoltarle</strong> ad alta voce
            (velocità da 1× a 2×) e <strong>stamparle o salvarle in PDF</strong>.
          </li>
          <li>
            <strong>Azzera progressi</strong>: per tutti i panieri o per uno solo, le domande tornano “mai affrontate” (e, se vuoi,
            togli le preferite). Lo storico delle sessioni resta.
          </li>
          <li>
            <strong>Domande aperte</strong>: scrivi la tua risposta, guarda quella della fonte e indica tu se era giusta.
          </li>
        </ul>
        <p>
          Nella scelta multipla la risposta è giusta solo se selezioni esattamente le opzioni indicate dalla fonte. I progressi
          per paniere contano solo le risposte che hai dato davvero.
        </p>
        <p>
          <Go to={{ page: 'quiz' }}>Inizia un quiz</Go> · <Go to={{ page: 'study' }}>Apri la lettura</Go>
        </p>
      </>
    )
  },
  {
    id: 'dati',
    title: 'Copie di sicurezza e dati',
    icon: 'backup',
    tone: 'teal',
    body: (
      <>
        <ul>
          <li>
            <strong>Copia automatica</strong> al primo avvio di ogni giorno e prima di ogni aggiornamento dei dati.
          </li>
          <li>
            <strong>Crea copia ora</strong> ed <strong>Esporta copia…</strong> per salvarne una dove vuoi (es. chiavetta).
          </li>
          <li>
            <strong>Copia anche in un’altra cartella</strong>: scegli una cartella di OneDrive (o una chiavetta, un disco esterno) e
            QUESITA ci salva una copia ogni giorno. Da lì puoi anche ripristinare.
          </li>
          <li>
            <strong>Ripristina</strong>: scegli una copia dall’elenco o da un file. QUESITA la controlla, ti mostra cosa contiene
            e, prima di sostituire i dati, salva sempre una copia dello stato attuale.
          </li>
          <li>
            <strong>Cancella dati</strong>: cronologia delle verifiche, quiz, statistiche AI, file archiviati, oppure tutto.
          </li>
        </ul>
        <Tip>
          Aggiornare l’app non cancella i dati: sono in una cartella separata, indicata in Impostazioni › Dati locali.
        </Tip>
        <p>
          <Go to={{ page: 'settings' }}>Apri le impostazioni</Go>
        </p>
      </>
    )
  },
  {
    id: 'scorciatoie',
    title: 'Scorciatoie da tastiera',
    icon: 'keyboard',
    tone: 'muted',
    body: (
      <div className="guide-legend">
        <kbd>F1</kbd>
        <span>Apre questa guida da qualunque pagina</span>
        <kbd>Alt+←</kbd>
        <span>Torna alla pagina precedente</span>
        <kbd>Tab</kbd>
        <span>Passa al controllo successivo (Maiusc+Tab per tornare indietro)</span>
        <kbd>A</kbd>
        <span>Nel quiz, le lettere selezionano o deselezionano l’opzione corrispondente</span>
        <kbd>Invio</kbd>
        <span>Nel quiz, conferma la risposta scelta</span>
        <kbd>Esc</kbd>
        <span>Chiude una finestra di dialogo senza salvare</span>
        <kbd>Ctrl+B</kbd>
        <span>Riduce o riapre il menu</span>
        <kbd>Ctrl+K</kbd>
        <span>Cerca in tutta l’app e apre qualsiasi pagina</span>
        <kbd>Spazio, 1, 2</kbd>
        <span>Nelle flashcard: gira la carta, la so, non la so</span>
        <kbd>F11</kbd>
        <span>Schermo intero (Esc per uscire)</span>
        <kbd>Ctrl+Invio</kbd>
        <span>Salva la nota personale che stai scrivendo</span>
        <kbd>N</kbd>
        <span>Nel calendario, nuovo impegno nel giorno scelto (frecce e PagSu/PagGiù per spostarsi)</span>
        <kbd>A…F, Invio, →, Canc</kbd>
        <span>In Revisione: segna le opzioni giuste, conferma o salva, salta, elimina</span>
      </div>
    )
  },
  {
    id: 'faq',
    title: 'Domande frequenti',
    icon: 'help',
    tone: 'accent',
    body: (
      <div className="faq">
        {(
          [
            [
              'Perché quasi tutte le domande sono “Non verificabile”?',
              'Senza un’AI configurata i controlli locali non possono confrontare la risposta con fonti. Non è un errore: puoi attivare un’AI locale o cloud, oppure fare una revisione manuale.'
            ],
            [
              'Una domanda importata non ha la risposta. Posso usarla nei quiz?',
              'No: i quiz usano solo domande con risposta indicata dalla fonte. Apri la domanda, aggiungi la risposta e salvala.'
            ],
            [
              'Ho sbagliato a importare un file. Come rimedio?',
              'Elimina il paniere (o le singole domande) e importa di nuovo. Se preferisci, ripristina la copia di sicurezza del giorno da Impostazioni.'
            ],
            [
              'L’app si apre lentamente.',
              'L’exe portable si estrae a ogni avvio. La versione zip, estratta in una cartella, si apre in circa un secondo e usa gli stessi dati.'
            ],
            [
              'Windows dice “PC protetto da Windows” quando avvio l’installazione. È pericoloso?',
              'È l’avviso di Windows SmartScreen per i programmi senza firma digitale a pagamento: compare perché QUESITA non è firmato, non perché contiene qualcosa di dannoso. Se il file viene da una fonte di cui ti fidi, fai clic su “Ulteriori informazioni” e poi su “Esegui comunque”. L’avviso può comparire alla prima apertura di ogni nuova versione.'
            ],
            [
              'La lettura ad alta voce ha l’accento inglese.',
              'Su questo computer manca la voce italiana di Windows. In Impostazioni › Lettura ad alta voce trovi il pulsante per aprire le impostazioni Voce di Windows e i passaggi per aggiungere “Italiano (Italia)”.'
            ],
            [
              'Come porto QUESITA su una chiavetta USB?',
              'Copia l’exe sulla chiavetta e crea accanto una cartella vuota chiamata QUESITA-data: i dati verranno salvati lì.'
            ]
          ] as const
        ).map(([q, a]) => (
          <details key={q}>
            <summary>
              <Icon name="next" size={15} />
              {q}
            </summary>
            <p>{a}</p>
          </details>
        ))}
      </div>
    )
  }
]

function StateLegend({ state }: { state: (typeof VERIFICATION_STATES)[number] }) {
  const text: Record<string, string> = {
    pending: 'In coda, verrà controllata appena possibile.',
    processing: 'Controllo in corso.',
    verified: 'Esito motivato da evidenze o fonti.',
    partial: 'Esito incerto: le evidenze non bastano.',
    review: 'C’è qualcosa da controllare a mano (es. risposta mancante o incerta).',
    unverifiable: 'Non è stato possibile confrontare la risposta con fonti.',
    temp_error: 'Problema temporaneo (es. rete): verrà ritentata.'
  }
  return (
    <>
      <StateTag state={state} />
      <span>{text[state]}</span>
    </>
  )
}

export function GuidePage({ section }: { section?: string }) {
  const [active, setActive] = useState(section ?? SECTIONS[0]!.id)
  const scrollTo = (id: string) => {
    setActive(id)
    document.getElementById(`guida-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  useEffect(() => {
    if (section) requestAnimationFrame(() => document.getElementById(`guida-${section}`)?.scrollIntoView({ block: 'start' }))
  }, [section])

  return (
    <>
      <PageHeader
        title="Guida"
        subtitle="Come usare QUESITA, passo per passo. Premi F1 per aprirla da qualunque pagina."
        icon="help"
      />
      <div className="guide-layout">
        <nav className="guide-toc" aria-label="Argomenti della guida">
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              className={active === s.id ? 'guide-toc-active' : undefined}
              aria-current={active === s.id ? 'true' : undefined}
              onClick={() => scrollTo(s.id)}
            >
              <Icon name={s.icon} />
              {s.title}
            </button>
          ))}
        </nav>
        <div>
          {SECTIONS.map((s) => (
            <section key={s.id} id={`guida-${s.id}`} className="guide-section" aria-labelledby={`guida-${s.id}-t`}>
              <header>
                <IconBadge name={s.icon} tone={s.tone} />
                <h2 id={`guida-${s.id}-t`}>{s.title}</h2>
              </header>
              {s.body}
            </section>
          ))}
        </div>
      </div>
    </>
  )
}
