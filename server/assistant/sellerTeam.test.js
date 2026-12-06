import assert from 'node:assert/strict'
import { test } from 'node:test'
import { once } from 'node:events'
import express from 'express'
import { runSellerAssistantTeam } from './sellerTeam.js'
import { registerSellerAssistantTeamRoutes } from './sellerTeamRoutes.js'

const input = { locale: 'en', messages: [{ sender: 'user', text: 'How do I list my apartment? Use the attached notes.' }] }
const assignment = (scope, model) => ({ scope, model, brief: `Check ${scope}` })

function toolReply(name, args) {
  return { choices: [{ message: {
    content: null,
    tool_calls: [{ id: `call_${name}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }],
  } }] }
}

test('lead chooses worker models, delegates concurrently, and publishes only a reviewed answer', async () => {
  const progress = []
  const calls = []
  let reviews = 0
  let drafts = 0
  const result = await runSellerAssistantTeam(input, {
    onProgress: (event) => progress.push(event),
    prepareFiles: async () => [{ name: 'notes.txt', text: 'The apartment is 80 m².' }],
    complete: async (request) => {
      const name = request.tool_choice.function.name
      calls.push({ model: request.model, name })
      assert.equal(request.provider.require_parameters, true)
      assert.ok(request.tools.some((tool) => tool.function.name === name))
      if (name === 'assign_team') return toolReply(name, { tasks: [
        assignment('platform', 'openai/gpt-4.1-mini'),
        assignment('materials', 'google/gemini-3.1-flash-lite'),
      ] })
      if (name === 'read_evidence') return toolReply(name, { query: 'List a property' })
      if (name === 'submit_findings') {
        const evidence = request.messages.find(({ role }) => role === 'tool')
        assert.ok(evidence?.tool_call_id)
        return toolReply(name, { findings: 'Prepared notes.' })
      }
      if (name === 'submit_answer') {
        drafts += 1
        return toolReply(name, {
          text: drafts === 1 ? 'First draft' : 'Prepare your photos and the 80 m² floor area.',
          paths: ['/owner-test/add-property', '/admin', 'https://external.example'],
        })
      }
      assert.equal(name, 'review_answer')
      reviews += 1
      return toolReply(name, { approved: reviews > 1, notes: reviews === 1 ? 'Include the known floor area.' : '' })
    },
  })
  assert.equal(drafts, 2)
  assert.equal(reviews, 2)
  assert.equal(result.text, 'Prepare your photos and the 80 m² floor area.')
  assert.deepEqual(result.navigation.map(({ path }) => path), ['/owner-test/add-property'])
  assert.ok(progress.some(({ agents }) => agents.filter(({ status }) => status === 'running').length === 2))
  assert.ok(progress.some(({ phase }) => phase === 'revising'))
  assert.equal(progress.at(-1).phase, 'finished')
  assert.deepEqual(calls.filter(({ name }) => name === 'read_evidence').map(({ model }) => model), [
    'openai/gpt-4.1-mini', 'google/gemini-3.1-flash-lite',
  ])
  assert.ok(calls.filter(({ name }) => name === 'review_answer').every(({ model }) => model === 'anthropic/claude-haiku-4.5'))
})

test('a model outside the pool cannot be scheduled, and invalid tool calls never become answers', async () => {
  const states = []
  await assert.rejects(runSellerAssistantTeam(input, {
    onProgress: (event) => states.push(event),
    complete: async () => toolReply('assign_team', { tasks: [assignment('platform', 'unapproved/model')] }),
  }), { code: 'team_invalid_tool_call' })
  assert.equal(states.at(-1).phase, 'failed')
  assert.equal(states.at(-1).agents.length, 1)
})

test('a second failed review ends the run without publishing the draft', async () => {
  const phases = []
  await assert.rejects(runSellerAssistantTeam(input, {
    onProgress: ({ phase }) => phases.push(phase),
    complete: async (request) => {
      const name = request.tool_choice.function.name
      return toolReply(name, {
        assign_team: { tasks: [assignment('request', 'openai/gpt-4.1-mini')] },
        read_evidence: { query: 'listing' },
        submit_findings: { findings: 'No valuation evidence.' },
        submit_answer: { text: 'Unsupported first draft.', paths: [] },
        review_answer: { approved: false, notes: 'Unsupported claims.' },
      }[name])
    },
  }), { code: 'team_review_failed' })
  assert.equal(phases.at(-1), 'failed')
  assert.equal(phases.includes('finished'), false)
})

test('the team endpoint streams progress and requires a seller session', async (t) => {
  const app = express()
  let runs = 0
  registerSellerAssistantTeamRoutes(app, {
    resolveSession: async (req) => {
      if (req.headers.authorization === 'Bearer buyer') return { user: { id: 9, role: 'buyer' } }
      if (req.headers.authorization === 'Bearer seller') return { user: { id: 9, role: 'seller' } }
      return null
    },
    isConfigured: () => true,
    run: async (_input, { onProgress }) => {
      runs += 1
      onProgress({ phase: 'planning', agents: [] })
      onProgress({ phase: 'finished', agents: [] })
      return { text: 'Reviewed answer.', navigation: [] }
    },
  })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const request = (token) => fetch(`http://127.0.0.1:${server.address().port}/api/seller/assistant-team`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(input),
  })
  assert.equal((await request()).status, 401)
  assert.equal((await request('buyer')).status, 403)
  assert.equal(runs, 0)
  const response = await request('seller')
  assert.match(response.headers.get('content-type'), /application\/x-ndjson/)
  assert.match(response.headers.get('cache-control'), /no-transform/)
  const events = (await response.text()).trim().split('\n').map((line) => JSON.parse(line))
  assert.deepEqual(events.map(({ type }) => type), ['progress', 'progress', 'answer'])
  assert.equal(events.at(-1).answer.text, 'Reviewed answer.')
})
