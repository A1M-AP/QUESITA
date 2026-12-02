import { randomUUID } from 'node:crypto'
import type { ExistingQuestion } from '../core/import/analyze'
import type { ImportBatch, ImportDraft, ImportStore, ImportSummary } from '../core/import/service'
import type { Id } from '../core/model'
import { transaction, type Db } from './database'

type Row = Record<string, unknown>

const toBatch = (r: Row): ImportBatch => ({
  id: String(r.id),
  paniereId: String(r.paniere_id),
  fileName: String(r.file_name),
  fileKind: String(r.file_kind) as ImportBatch['fileKind'],
  fileSha256: String(r.file_sha256),
  fileSize: Number(r.file_size),
  status: String(r.status) as ImportBatch['status'],
  storedFile: r.stored_file ? String(r.stored_file) : null,
  createdAt: String(r.created_at),
  updatedAt: String(r.updated_at),
  committedAt: r.committed_at ? String(r.committed_at) : null
})

export class SqliteImportStore implements ImportStore {
  constructor(
    private readonly db: Db,
    private readonly now: () => string = () => new Date().toISOString()
  ) {}

  createBatch(
    b: Omit<ImportBatch, 'id' | 'createdAt' | 'updatedAt' | 'committedAt' | 'status'>,
    draft: ImportDraft
  ): ImportBatch {
    const id = randomUUID()
    const now = this.now()
    this.db
      .prepare(
        `INSERT INTO import_batches (id, paniere_id, file_name, file_kind, file_sha256, file_size, status,
           draft_json, stored_file, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?)`
      )
      .run(id, b.paniereId, b.fileName, b.fileKind, b.fileSha256, b.fileSize, JSON.stringify(draft), b.storedFile, now, now)
    return this.getBatch(id)!
  }

  getBatch(id: Id): ImportBatch | null {
    const r = this.db.prepare('SELECT * FROM import_batches WHERE id = ?').get(id) as Row | undefined
    return r ? toBatch(r) : null
  }

  getDraft(id: Id): ImportDraft | null {
    const r = this.db.prepare('SELECT draft_json FROM import_batches WHERE id = ?').get(id) as
      | { draft_json: string | null }
      | undefined
    if (!r?.draft_json) return null
    try {
      return JSON.parse(r.draft_json) as ImportDraft
    } catch {
      return null
    }
  }

  saveDraft(id: Id, draft: ImportDraft): void {
    this.db
      .prepare("UPDATE import_batches SET draft_json = ?, updated_at = ? WHERE id = ? AND status = 'draft'")
      .run(JSON.stringify(draft), this.now(), id)
  }

  listBatches(status: ImportBatch['status']): ImportBatch[] {
    return (
      this.db
        .prepare('SELECT * FROM import_batches WHERE status = ? ORDER BY updated_at DESC')
        .all(status) as Row[]
    ).map(toBatch)
  }

  setStoredFile(id: Id, path: string | null): void {
    this.db.prepare('UPDATE import_batches SET stored_file = ? WHERE id = ?').run(path, id)
  }

  commit(id: Id, summary: ImportSummary, fn: () => void): void {
    transaction(this.db, () => {
      fn()
      const now = this.now()
      const changed = this.db
        .prepare(
          `UPDATE import_batches SET status = 'committed', draft_json = NULL, summary_json = ?,
             committed_at = ?, updated_at = ? WHERE id = ? AND status = 'draft'`
        )
        .run(JSON.stringify(summary), now, now, id).changes
      if (Number(changed) !== 1) throw new Error('Importazione già completata')
    })
  }

  cancel(id: Id): void {
    this.db
      .prepare("UPDATE import_batches SET status = 'cancelled', draft_json = NULL, updated_at = ? WHERE id = ?")
      .run(this.now(), id)
  }

  findBySha(paniereId: Id, sha256: string): ImportBatch | null {
    const r = this.db
      .prepare(
        `SELECT * FROM import_batches WHERE paniere_id = ? AND file_sha256 = ? AND status = 'committed'
         ORDER BY committed_at DESC LIMIT 1`
      )
      .get(paniereId, sha256) as Row | undefined
    return r ? toBatch(r) : null
  }

  existingQuestions(paniereId: Id): ExistingQuestion[] {
    const rows = this.db
      .prepare(
        `SELECT q.id, q.text, q.kind, q.original_answer_text,
                (SELECT GROUP_CONCAT(CHAR(65 + o.position), ', ') FROM
                   (SELECT position FROM question_options WHERE question_id = q.id AND is_original_correct = 1
                    ORDER BY position) o) AS letters
         FROM questions q WHERE q.paniere_id = ?`
      )
      .all(paniereId) as Row[]
    return rows.map((r) => ({
      id: String(r.id),
      text: String(r.text),
      answer: r.kind === 'open' ? String(r.original_answer_text ?? '') : String(r.letters ?? '')
    }))
  }
}
