import { expect, mock, test } from 'claude-code/testing'

const PANE = {
  plugin: 'thinking-panel',
  component: 'Pane',
  requestId: 'thinking-panel',
  surface: 'desktop',
  props: {
    title: 'Thinking',
    isFocused: false,
    bodyColumns: 40,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

const STEP = { turnId: 't1', index: 0, model: 'claude-opus-5-6', messageCount: 1 } as const
const RESULT = { turnId: 't1', index: 0, answer: '', toolUses: [{ name: 'Bash', input: { command: 'ls', description: 'List the files' } }], stopReason: 'end_turn', usage: null } as const

test('thinking stays in the panel after the tool call that follows it', async ($, on) => {
  on('turn.step', async function* () {
    yield { kind: 'thinking', index: 0, text: 'First ' }
    yield { kind: 'thinking', index: 0, text: 'idea' }
    yield { kind: 'tool', index: 1, id: 'x', name: 'Bash' }
    yield { kind: 'thinking', index: 2, text: 'Second idea' }
    yield { kind: 'text', index: 3, text: 'done' }
    return RESULT
  })
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  await $.turn.start({ turnId: 't1', text: 'Please tidy\nthe folder' })
  const kinds: string[] = []
  for await (const chunk of $.turn.step(STEP)) kinds.push(chunk.kind)
  expect(kinds).toEqual(['thinking', 'thinking', 'tool', 'thinking', 'text'])

  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Markdown', text: /First idea/ })).toBeDefined()
  expect(await ui.find({ type: 'Markdown', text: /Second idea/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /→ Bash: List the files/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^Please tidy the folder$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /opus 5\.6/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Thinking now/ })).toBeUndefined()
  await ui.unmount()
})

test('thinking without text says so', async ($, on) => {
  on('turn.step', async function* () {
    yield { kind: 'thinking', index: 0, text: '' }
    yield { kind: 'text', index: 1, text: 'done' }
    return RESULT
  })
  let platform = 'macos'
  on('session.info', () => ({ value: { platform } as never }))
  mock.env(on, { CLAUDE_CODE_HOST_SESSION_ID: 'local_0a1b-2c' })
  const ran: string[][] = []
  on('process.run', (_, e) => {
    ran.push([...e.argv])
    return { value: { exitCode: 0, stdout: '', stderr: '' } as never }
  })
  for await (const _ of $.turn.step(STEP)) void _
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: /Thinking text is off for this chat/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /set Default transcript view to Thinking\. Then restart the app/ })).toBeDefined()
  await ui.press({ key: 'open-as-chat' })
  expect(ran).toEqual([['open', 'claude://claude.ai/epitaxy/local_0a1b-2c']])
  await ui.unmount()

  platform = 'windows'
  const other = await $.ui.mount(PANE)
  expect(await other.find({ key: 'open-as-chat' })).toBeUndefined()
  expect(await other.find({ type: 'Text', text: /open it in split view from another chat/ })).toBeDefined()
  await other.unmount()
})

test('a session under way fills the panel from its transcript', async ($, on) => {
  on('command.register', () => ({ value: { command: 'thinking-panel' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.messages', () => ({
    value: [
      { role: 'user', content: [
        { type: 'text', text: '<system-reminder>\nnotes\n</system-reminder>' },
        { type: 'text', text: 'Look it up' },
      ] },
      { role: 'assistant', content: [
        { type: 'thinking', thinking: 'Old idea' },
        { type: 'thinking', thinking: '' },
        { type: 'tool_use', id: 'a', name: 'Read', input: { file_path: '/a/notes.md' } },
      ] },
    ],
  }))
  on('session.info', () => ({ value: { transcriptPath: '/t.jsonl' } as never }))
  const rows =
    'cut short "thinking"}\n' +
    JSON.stringify({
      timestamp: '2025-03-04T12:00:00.000Z',
      message: { model: 'claude-opus-5-5', content: [{ type: 'thinking', thinking: 'Old idea' }] },
    })
  on('fs.stat', () => ({ value: { size: rows.length } as never }))
  on('fs.read', () => ({ value: rows as never }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Markdown', text: /Old idea/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /→ Read: notes\.md/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^Look it up$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Mar 4, 2025.*opus 5\.5/ })).toBeDefined()
  await ui.unmount()
})
