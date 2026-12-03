/**
 * Migrazioni versionate dello schema SQLite.
 *
 * Regole:
 * - non modificare mai una migrazione già rilasciata: aggiungerne una nuova;
 * - ogni migrazione gira in una transazione;
 * - prima di migrare un database esistente ne viene salvata una copia (vedi database.ts).
 */
export interface Migration {
  version: number
  name: string
  sql: string
  /**
   * La migrazione ricostruisce una tabella referenziata da altre: i vincoli esterni vanno sospesi
   * (fuori dalla transazione) e ricontrollati subito dopo, come indica la documentazione di SQLite.
   */
  rebuildsTables?: boolean
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'schema iniziale: corsi, materie, esami, panieri, domande, opzioni, impostazioni',
    sql: `
      CREATE TABLE courses (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE subjects (
        id TEXT PRIMARY KEY,
        course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX idx_subjects_course ON subjects(course_id);

      CREATE TABLE exams (
        id TEXT PRIMARY KEY,
        subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        exam_date TEXT,
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX idx_exams_subject ON exams(subject_id);

      CREATE TABLE panieri (
        id TEXT PRIMARY KEY,
        subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX idx_panieri_subject ON panieri(subject_id);

      CREATE TABLE questions (
        id TEXT PRIMARY KEY,
        paniere_id TEXT NOT NULL REFERENCES panieri(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK (kind IN ('multiple_choice', 'open')),
        text TEXT NOT NULL,
        -- Risposta originale fornita dalla fonte (domande aperte). Mai sovrascritta dalle verifiche.
        original_answer_text TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        origin TEXT NOT NULL DEFAULT 'manual',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX idx_questions_paniere ON questions(paniere_id);

      CREATE TABLE question_options (
        id TEXT PRIMARY KEY,
        question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        text TEXT NOT NULL,
        -- Opzione indicata come corretta dalla fonte originale (non è un esito di verifica).
        is_original_correct INTEGER NOT NULL DEFAULT 0 CHECK (is_original_correct IN (0, 1)),
        UNIQUE (question_id, position)
      );
      CREATE INDEX idx_options_question ON question_options(question_id);

      -- Impostazioni dell'app (chiave/valore JSON). Mai segreti: le chiavi API useranno il
      -- gestore credenziali del sistema operativo (Milestone 5).
      CREATE TABLE app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `
  },
  {
    version: 2,
    name: 'importazione da file: lotti, provenienza e risposta trovata nel documento',
    sql: `
      CREATE TABLE import_batches (
        id TEXT PRIMARY KEY,
        paniere_id TEXT NOT NULL REFERENCES panieri(id) ON DELETE CASCADE,
        file_name TEXT NOT NULL,
        file_kind TEXT NOT NULL CHECK (file_kind IN ('csv', 'pdf')),
        file_sha256 TEXT NOT NULL,
        file_size INTEGER NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('draft', 'committed', 'cancelled')),
        -- Bozza in revisione (domande estratte, rapporto, stato CSV): permette di riprendere dopo un'interruzione.
        draft_json TEXT,
        summary_json TEXT,
        -- Copia del file originale nella cartella dati, solo se l'utente ha scelto di archiviarla.
        stored_file TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        committed_at TEXT
      );
      CREATE INDEX idx_import_batches_status ON import_batches(status);

      ALTER TABLE questions ADD COLUMN source_batch_id TEXT REFERENCES import_batches(id) ON DELETE SET NULL;
      -- Posizione nel file di origine, leggibile (es. "pag. 3, domanda 12" oppure "riga 14").
      ALTER TABLE questions ADD COLUMN source_ref TEXT NOT NULL DEFAULT '';
      -- Affidabilità dell'estrazione (0..1). Non è una verifica della risposta.
      ALTER TABLE questions ADD COLUMN import_confidence REAL;
      -- Risposta così come trovata nel documento al momento dell'importazione (mai modificata).
      ALTER TABLE questions ADD COLUMN extracted_answer TEXT;
      CREATE INDEX idx_questions_batch ON questions(source_batch_id);
    `
  },
  {
    version: 3,
    name: 'verifica: coda di lavoro, storico delle verifiche e fonti',
    sql: `
      -- Segnalazioni dell'importazione ancora valide al momento della conferma (JSON), es. risposta incerta.
      ALTER TABLE questions ADD COLUMN import_flags TEXT NOT NULL DEFAULT '[]';
      -- Stato di verifica mostrato all'utente, aggiornato dalla coda (copia denormalizzata per filtri veloci).
      ALTER TABLE questions ADD COLUMN verification_status TEXT NOT NULL DEFAULT 'none';
      CREATE INDEX idx_questions_verification ON questions(verification_status);

      CREATE TABLE verification_jobs (
        id TEXT PRIMARY KEY,
        question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
        -- Impronta del contenuto da verificare: evita di ripetere verifiche su domande invariate.
        input_hash TEXT NOT NULL,
        reason TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'done', 'failed', 'cancelled')),
        attempts INTEGER NOT NULL DEFAULT 0,
        next_attempt_at TEXT NOT NULL,
        last_error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        finished_at TEXT
      );
      -- Al massimo un lavoro attivo per domanda (deduplicazione delle richieste).
      CREATE UNIQUE INDEX idx_verification_jobs_active ON verification_jobs(question_id)
        WHERE status IN ('queued', 'running');
      CREATE INDEX idx_verification_jobs_status ON verification_jobs(status, next_attempt_at);

      -- Storico: ogni verifica resta salvata, la più recente è quella mostrata.
      CREATE TABLE verifications (
        id TEXT PRIMARY KEY,
        question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
        input_hash TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('verified', 'partial', 'review', 'unverifiable')),
        outcome TEXT NOT NULL CHECK (outcome IN ('confirmed', 'likely_correct', 'likely_wrong', 'ambiguous', 'unverifiable')),
        -- Modalità usata: nessuna AI, locale, cloud, combinata o revisione manuale.
        mode TEXT NOT NULL CHECK (mode IN ('none', 'local', 'cloud', 'combined', 'manual')),
        provider TEXT NOT NULL,
        model TEXT NOT NULL DEFAULT '',
        confidence REAL,
        explanation TEXT NOT NULL DEFAULT '',
        -- Risposta suggerita dalla verifica: separata dalla risposta originale, mai sostituita in automatico.
        suggested_answer TEXT NOT NULL DEFAULT '',
        findings_json TEXT NOT NULL DEFAULT '[]',
        -- 1 se l'esito dipende da contenuti che possono cambiare nel tempo (es. normative).
        time_sensitive INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE INDEX idx_verifications_question ON verifications(question_id, created_at);

      CREATE TABLE verification_sources (
        id TEXT PRIMARY KEY,
        verification_id TEXT NOT NULL REFERENCES verifications(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('document', 'book', 'web', 'law', 'notes', 'other')),
        title TEXT NOT NULL,
        reference TEXT NOT NULL DEFAULT '',
        excerpt TEXT NOT NULL DEFAULT ''
      );
      CREATE INDEX idx_verification_sources_verification ON verification_sources(verification_id);
    `
  },
  {
    version: 4,
    name: 'utilizzo dei provider AI: richieste e token per giorno (nessun contenuto)',
    sql: `
      CREATE TABLE ai_usage (
        day TEXT NOT NULL,
        provider_id TEXT NOT NULL,
        requests INTEGER NOT NULL DEFAULT 0,
        input_tokens INTEGER NOT NULL DEFAULT 0,
        output_tokens INTEGER NOT NULL DEFAULT 0,
        errors INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (day, provider_id)
      );
    `
  },
  {
    version: 5,
    name: 'sessioni quiz e risposte date (con copia della domanda al momento della sessione)',
    sql: `
      CREATE TABLE quiz_sessions (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('practice', 'review', 'exam')),
        -- Correzione subito dopo ogni risposta o solo alla fine.
        feedback TEXT NOT NULL CHECK (feedback IN ('immediate', 'end')),
        title TEXT NOT NULL DEFAULT '',
        settings_json TEXT NOT NULL DEFAULT '{}',
        total INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        finished_at TEXT
      );
      CREATE INDEX idx_quiz_sessions_created ON quiz_sessions(created_at);

      -- La domanda è copiata nella sessione: modificarla o eliminarla non altera i risultati già registrati.
      CREATE TABLE quiz_items (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES quiz_sessions(id) ON DELETE CASCADE,
        question_id TEXT REFERENCES questions(id) ON DELETE SET NULL,
        paniere_id TEXT REFERENCES panieri(id) ON DELETE SET NULL,
        position INTEGER NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('multiple_choice', 'open')),
        question_text TEXT NOT NULL,
        options_json TEXT NOT NULL DEFAULT '[]',
        -- Risposta di riferimento: la risposta originale della fonte al momento della sessione.
        expected_json TEXT NOT NULL DEFAULT '[]',
        reference_answer TEXT NOT NULL DEFAULT '',
        selected_json TEXT,
        open_answer TEXT,
        outcome TEXT CHECK (outcome IN ('correct', 'wrong', 'skipped')),
        answered_at TEXT
      );
      CREATE INDEX idx_quiz_items_session ON quiz_items(session_id, position);
      CREATE INDEX idx_quiz_items_question ON quiz_items(question_id, answered_at);
    `
  },
  {
    version: 6,
    name: 'lezioni delle materie con file allegati; domande preferite e azzeramento dei progressi',
    sql: `
      CREATE TABLE lessons (
        id TEXT PRIMARY KEY,
        subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        position INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX idx_lessons_subject ON lessons(subject_id, position);

      -- I file sono nella cartella dati (lezioni/<id lezione>/); qui solo nome, dimensione e data.
      CREATE TABLE lesson_files (
        id TEXT PRIMARY KEY,
        lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        stored_name TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        added_at TEXT NOT NULL
      );
      CREATE INDEX idx_lesson_files_lesson ON lesson_files(lesson_id, added_at);

      -- Domande segnate dall'utente per ripassarle (segnalibro).
      CREATE TABLE question_marks (
        question_id TEXT PRIMARY KEY REFERENCES questions(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL
      );

      -- Azzeramento dei progressi: le risposte date prima di reset_at non contano più per "affrontate" e "sbagliate".
      -- Lo storico delle sessioni resta com'è.
      CREATE TABLE question_progress_resets (
        question_id TEXT PRIMARY KEY REFERENCES questions(id) ON DELETE CASCADE,
        reset_at TEXT NOT NULL
      );
    `
  }
,
  {
    version: 7,
    name: 'panieri anche senza materia o con il solo corso; agenda personale (webinar e impegni)',
    rebuildsTables: true,
    sql: `
      CREATE TABLE panieri_new (
        id TEXT PRIMARY KEY,
        -- Entrambi facoltativi: un paniere può stare in una materia, direttamente in un corso o da solo.
        course_id TEXT REFERENCES courses(id) ON DELETE CASCADE,
        subject_id TEXT REFERENCES subjects(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      INSERT INTO panieri_new (id, course_id, subject_id, name, description, created_at, updated_at)
        SELECT p.id, s.course_id, p.subject_id, p.name, p.description, p.created_at, p.updated_at
        FROM panieri p LEFT JOIN subjects s ON s.id = p.subject_id;
      DROP TABLE panieri;
      ALTER TABLE panieri_new RENAME TO panieri;
      CREATE INDEX idx_panieri_subject ON panieri(subject_id);
      CREATE INDEX idx_panieri_course ON panieri(course_id);

      CREATE TABLE agenda_events (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('webinar', 'lezione', 'studio', 'scadenza', 'appuntamento', 'altro')),
        event_date TEXT NOT NULL,
        start_time TEXT,
        end_time TEXT,
        location TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        subject_id TEXT REFERENCES subjects(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX idx_agenda_events_date ON agenda_events(event_date, start_time);
    `
  },
  {
    version: 8,
    name: 'impegni ricorrenti e con promemoria; note personali sulle domande; sessioni del timer di studio',
    sql: `
      ALTER TABLE agenda_events ADD COLUMN recurrence TEXT NOT NULL DEFAULT 'none'
        CHECK (recurrence IN ('none', 'daily', 'weekly', 'biweekly', 'monthly'));
      -- Ultimo giorno della serie (compreso); NULL = senza fine.
      ALTER TABLE agenda_events ADD COLUMN recurrence_until TEXT;
      -- Minuti di anticipo del promemoria; NULL = nessun promemoria.
      ALTER TABLE agenda_events ADD COLUMN reminder_minutes INTEGER;

      -- Nota personale dell'utente su una domanda (distinta dalle note della fonte).
      CREATE TABLE question_notes (
        question_id TEXT PRIMARY KEY REFERENCES questions(id) ON DELETE CASCADE,
        text TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      -- Tempo di studio registrato con il timer.
      CREATE TABLE study_sessions (
        id TEXT PRIMARY KEY,
        subject_id TEXT REFERENCES subjects(id) ON DELETE SET NULL,
        label TEXT NOT NULL DEFAULT '',
        started_at TEXT NOT NULL,
        minutes INTEGER NOT NULL CHECK (minutes BETWEEN 1 AND 600)
      );
      CREATE INDEX idx_study_sessions_started ON study_sessions(started_at);
    `
  }
]

export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1]!.version
