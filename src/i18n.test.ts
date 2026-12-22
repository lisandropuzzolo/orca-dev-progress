import { assert, test } from 'orca/testing'
import { langOf, TEXTS } from './i18n'

test('picks Spanish for es and es-*, English otherwise', () => {
  for (const l of ['es', 'es-AR', 'es-419', 'ES-es', 'es_MX']) assert.equal(langOf(l), 'es')
  for (const l of ['en', 'en-US', 'fr', 'pt-BR', 'est', '']) assert.equal(langOf(l), 'en')
})

test('both languages carry the required status labels', () => {
  assert.deepEqual(TEXTS.en.status, { working: 'Working', 'needs-decision': 'Needs you', blocked: 'Blocked', waiting: 'Waiting', done: 'Done' })
  assert.deepEqual(TEXTS.es.status, { working: 'Trabajando', 'needs-decision': 'Te necesita', blocked: 'Bloqueado', waiting: 'En espera', done: 'Listo' })
})
