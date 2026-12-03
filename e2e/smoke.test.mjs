/**
 * Test end-to-end: apre la vera app (build di produzione) su una cartella dati temporanea
 * e controlla le pagine principali. Avvio: npm run e2e (prima esegue la build).
 * Non tocca mai i dati reali: QUESITA_DATA_DIR punta a una cartella creata apposta.
 */
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'

const require = createRequire(import.meta.url)
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dataDir = mkdtempSync(join(tmpdir(), 'quesita-e2e-'))
// I file esportati finiscono qui, senza aprire le finestre di salvataggio.
const saveDir = join(dataDir, 'esportati')
mkdirSync(saveDir)
let app
let w

before(async () => {
  app = await _electron.launch({
    executablePath: require('electron'),
    args: [root, '--no-sandbox', '--password-store=basic'],
    env: { ...process.env, QUESITA_DATA_DIR: dataDir, QUESITA_TEST_SAVE_DIR: saveDir }
  })
  w = await app.firstWindow()
  await w.setViewportSize({ width: 1280, height: 800 })
  await w.waitForSelector('.nav-item')
})

after(async () => {
  await app?.close()
  rmSync(dataDir, { recursive: true, force: true })
})

const errors = []
const nav = (label) => w.locator('.sidebar .nav-item', { hasText: label }).first().click()

test('si apre sulla dashboard senza errori', async () => {
  w.on('pageerror', (e) => errors.push(e.message))
  await w.getByText('Benvenuto in QUESITA').waitFor()
})

test('il menu si riduce e si riapre (pulsante e Ctrl+B)', async () => {
  await w.getByRole('button', { name: 'Riduci il menu' }).click()
  await w.locator('.layout-collapsed').waitFor()
  await w.keyboard.press('Control+b')
  await w.locator('.layout:not(.layout-collapsed)').waitFor()
})

test('crea un paniere libero, senza corso né materia', async () => {
  await nav('Panieri')
  await w.getByRole('button', { name: 'Crea un paniere vuoto' }).click()
  await w.locator('dialog[open] input').first().fill('Paniere di prova')
  await w.locator('dialog[open]').getByRole('button', { name: 'Crea paniere' }).click()
  await w.getByRole('heading', { name: 'Paniere di prova' }).waitFor()
  await w.getByText('Paniere libero').waitFor()
})

test('il logo riporta alla dashboard', async () => {
  await w.getByRole('button', { name: 'QUESITA: vai alla dashboard' }).click()
  await w.locator('.hero-v2, .hero').first().waitFor()
})

test('aggiunge un webinar nel calendario e lo mostra nella dashboard', async () => {
  await nav('Calendario')
  await w.getByRole('heading', { name: 'Calendario' }).waitFor()
  await w.getByRole('button', { name: 'Nuovo impegno' }).first().click()
  const dlg = w.locator('dialog[open]')
  await dlg.getByLabel('Titolo').fill('Webinar di prova')
  await dlg.getByRole('button', { name: 'Salva' }).click()
  await w.locator('.day-event', { hasText: 'Webinar di prova' }).waitFor()
  await nav('Dashboard')
  await w.locator('.agenda-mini', { hasText: 'Webinar di prova' }).waitFor()
})

test('la revisione si apre anche senza domande', async () => {
  await nav('Revisione')
  await w.getByText('Nessuna domanda da rivedere').waitFor()
})

test('la pagina del corso mostra materie e panieri', async () => {
  await nav('Corsi e materie')
  await w.getByRole('button', { name: /Nuovo corso/ }).first().click()
  await w.locator('dialog[open] input').first().fill('Corso di prova')
  await w.locator('dialog[open]').getByRole('button', { name: /Salva|Crea/ }).click()
  await w.getByRole('heading', { name: 'Corso di prova' }).waitFor()
  await w.getByRole('heading', { name: 'Materie' }).waitFor()
  await w.getByRole('heading', { name: 'Panieri' }).waitFor()
})

test('Ctrl+K cerca e apre una pagina', async () => {
  await w.keyboard.press('Control+k')
  const box = w.getByRole('combobox', { name: 'Cerca' })
  await box.fill('webinar di')
  await w.locator('.palette-item', { hasText: 'Webinar di prova' }).waitFor()
  await box.fill('statistiche')
  await w.keyboard.press('Enter')
  await w.getByRole('heading', { name: 'Statistiche' }).waitFor()
})

test('il timer di studio parte e si ferma', async () => {
  await w.getByRole('button', { name: 'Timer' }).click()
  await w.getByRole('button', { name: /Avvia \d+ minuti/ }).click()
  await w.locator('.timer-btn .timer-time').waitFor()
  await w.locator('.timer-btn').click()
  await w.getByRole('button', { name: 'Ferma e registra' }).click()
  await w.locator('.timer-btn .timer-time').waitFor({ state: 'detached' })
})

test('un impegno settimanale compare in più giorni', async () => {
  await nav('Calendario')
  await w.getByRole('button', { name: 'Nuovo impegno' }).first().click()
  const dlg = w.locator('dialog[open]')
  await dlg.getByLabel('Titolo').fill('Lezione ricorrente')
  await dlg.getByLabel('Ripetizione').selectOption('weekly')
  await dlg.getByRole('button', { name: 'Salva' }).click()
  await w.locator('.ios-chip', { hasText: 'Lezione ricorrente' }).nth(1).waitFor()
})

test('l’agenda si esporta in .ics', async () => {
  const res = await w.evaluate(() => window.quesita.call('agendaExportIcs', [true]))
  assert.equal(res.ok, true)
  assert.equal(dirname(res.value), saveDir)
  const ics = readFileSync(res.value, 'utf8')
  assert.match(ics, /BEGIN:VCALENDAR/)
  assert.match(ics, /Lezione ricorrente/)
  assert.match(ics, /RRULE:FREQ=WEEKLY/)
})

test('nessun errore nella pagina', () => {
  assert.deepEqual(errors, [])
})
