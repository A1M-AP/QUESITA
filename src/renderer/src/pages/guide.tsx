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
              <strong>Aggiungi una materia</strong> dentro il corso. Nella materia puoi segnare anche le date degli esami.
            </div>
          </li>
          <li>
            <div>
              <strong>Crea un paniere</strong>: è la raccolta di domande su cui ti eserciterai.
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
        <Tip>Tutti i dati restano su questo computer. Internet serve solo se attivi un’AI cloud.</Tip>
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
          Da <strong>Importa</strong> scegli il paniere di destinazione e il file. Niente viene salvato finché non confermi.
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
          I PDF scansionati (solo immagini) non si possono leggere: il riconoscimento del testo (OCR) non è ancora disponibile.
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
          <Go to={{ page: 'settings' }}>Apri le impostazioni AI</Go>
        </p>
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
        <kbd>Tab</kbd>
        <span>Passa al controllo successivo (Maiusc+Tab per tornare indietro)</span>
        <kbd>A</kbd>
        <span>Nel quiz, le lettere selezionano o deselezionano l’opzione corrispondente</span>
        <kbd>Invio</kbd>
        <span>Nel quiz, conferma la risposta scelta</span>
        <kbd>Esc</kbd>
        <span>Chiude una finestra di dialogo senza salvare</span>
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
