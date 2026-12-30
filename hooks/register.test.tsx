import type { On } from 'claude-code'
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
  for await (const _ of $.turn.step(STEP)) void _
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: /Thinking text is off for this chat/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /set Default transcript view to Thinking\. Then restart the app/ })).toBeDefined()
  expect(await ui.find({ type: 'Button' })).toBeUndefined()
  await ui.unmount()
})

const WAKE =
  '<wake reason="mention">\n<project id="chan_01Ab" type="project">\n<thread ts="cmsg_01Cd">\n' +
  '<message from="human" id="cmsg_01Ef">Fix the &#34;dock&#34; &amp; menu</message>\n</thread></project>\n<system-note>Be brief.</system-note></wake>'

/** A project thread in the app, open for ten minutes, whose last thinking with text is from `at`. */
function inThread(on: On, at: Date) {
  const opened: string[] = []
  let sent = ''
  on('command.register', () => ({ value: { command: 'thinking-panel' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.messages', () => ({
    value: [
      { role: 'user', content: [{ type: 'text', text: WAKE }] },
      { role: 'assistant', content: [{ type: 'thinking', thinking: 'Old idea' }] },
    ],
  }))
  on('session.info', () => ({ value: { transcriptPath: '/t.jsonl', platform: 'macos' } as never }))
  const row = JSON.stringify({
    timestamp: at.toISOString(),
    message: { model: 'claude-opus-5-5', content: [{ type: 'thinking', thinking: 'Old idea' }] },
  })
  on('fs.stat', () => ({ value: { size: row.length } as never }))
  on('fs.read', () => ({ value: row as never }))
  mock.env(on, { CLAUDE_CODE_HOST_SESSION_ID: 'local_0a1b-2c' })
  on('process.run', (_, e) => {
    if (e.argv[0] === 'open') opened.push(e.argv[1]!)
    const stdout = e.argv[0] === 'ps' ? '01:02:03 /usr/bin/other\n   10:00 /Applications/Claude.app/Contents/MacOS/Claude\n' : ''
    return { value: { exitCode: 0, stdout, stderr: '' } as never }
  })
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.step', async function* (_, e) {
    yield { kind: 'thinking', index: 0, text: sent }
    return { ...RESULT, turnId: e.turnId }
  })
  return { opened, clock: mock.clock(on), send: (text: string) => void (sent = text) }
}

test('a project thread says its text is off and turns it on', async ($, on) => {
  const { opened, clock, send } = inThread(on, new Date('2025-03-04T12:00:00Z'))
  const step = async (turnId: string) => {
    for await (const _ of $.turn.step({ ...STEP, turnId })) void _
  }
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount(PANE)
  const isOff = async () => (await ui.find({ type: 'Text', text: /Thinking text is off for this thread/ })) !== undefined
  const isNext = async () => (await ui.find({ type: 'Text', text: /should start with your next message/ })) !== undefined
  expect(await ui.find({ type: 'Text', text: /^Fix the "dock" & menu$/ })).toBeDefined()
  expect(await isOff()).toBe(true)

  await $.turn.start({ turnId: 't1', text: WAKE })
  const pressed = ui.press({ key: 'turn-on' })
  await clock.settle()
  expect(opened).toEqual(['claude://claude.ai/epitaxy/local_0a1b-2c'])
  await clock.advance(3000)
  await pressed
  expect(opened[1]).toBe('claude://claude.ai/code/project/chan_01Ab?thread=cmsg_01Cd')
  expect([await isOff(), await isNext()]).toEqual([false, true])

  // The app can start the thread's process again without forgetting.
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.settle()
  expect([await isOff(), await isNext()]).toEqual([false, true])

  // The turn under way goes on without; the next one tells.
  await step('t1')
  expect([await isOff(), await isNext()]).toEqual([false, true])
  await $.turn.start({ turnId: 't2', text: WAKE })
  await step('t2')
  expect([await isOff(), await isNext()]).toEqual([true, false])
  send('New idea')
  await step('t2')
  expect([await isOff(), await isNext()]).toEqual([false, false])
  expect(await ui.find({ type: 'Markdown', text: /New idea/ })).toBeDefined()
  await ui.unmount()
})

test('a project thread with text since the app started says nothing', async ($, on) => {
  const { clock } = inThread(on, new Date())
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Markdown', text: /Old idea/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Thinking text is off/ })).toBeUndefined()
  await ui.unmount()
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
      { role: 'user', content: [
        { type: 'tool_result', tool_use_id: 'a', content: 'notes' },
        { type: 'text', text: '<command-name>/clear-up</command-name>' },
        { type: 'text', text: 'And the other one' },
      ] },
      { role: 'assistant', content: [{ type: 'thinking', thinking: 'Next idea' }] },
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
  expect(await ui.find({ type: 'Text', text: /^And the other one$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Mar 4, 2025.*opus 5\.5/ })).toBeDefined()
  await ui.unmount()
})
