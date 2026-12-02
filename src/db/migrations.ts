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
  }
]

export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1]!.version
