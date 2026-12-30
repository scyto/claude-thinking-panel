import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Block } from '../types'

const PANE = 'thinking-panel'
const TITLE = 'Thinking'
const PAGE = 40
const MAX_BLOCKS = 500
const MAX_STORED_CHARS = 400_000
// A drawn tree may hold 100,000 characters; leave room for the labels.
const MAX_DRAWN_CHARS = 80_000
const FLUSH_MS = 200
const MAX_ACTIONS = 6
// How much of the transcript's end is searched for times, one read at a time.
const READ_BYTES = 4 * 1024 * 1024
const MAX_READS = 3
const PAST = 'past-'

const blocks = atom({ plugin: 'thinking-panel', key: 'blocks' } as const, [], { shape: 'blocks-2' })
const live = atom({ plugin: 'thinking-panel', key: 'live' } as const, [], { shape: 'live-2' })
// Thinking blocks in a row that came without text.
const withheld = atom({ plugin: 'thinking-panel', key: 'withheld' } as const, 0, { shape: 'withheld-1' })
const shown = atom({ plugin: 'thinking-panel', key: 'shown' } as const, PAGE, { shape: 'shown-1' })
const wasOpened = atom({ plugin: 'thinking-panel', key: 'wasOpened' } as const, false, { shape: 'opened-1' })

/** Keeps the newest blocks that fit both limits. */
function trim(list: readonly Block[]): Block[] {
  let chars = 0
  let from = list.length
  while (from > 0 && list.length - from < MAX_BLOCKS) {
    chars += list[from - 1]!.text.length
    if (chars > MAX_STORED_CHARS && from < list.length) break
    from--
  }
  return list.slice(from)
}

const oneLine = (text: string, max: number) => {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > max ? `${line.slice(0, max - 1)}…` : line
}

/** The person's words on one line, without what the app adds around them. */
function promptLine(text: string): string {
  const typed = text.replace(/<system-reminder[^>]*>[\s\S]*?<\/system-reminder[^>]*>/g, '').trim()
  return typed.startsWith('<') ? 'Automatic message' : oneLine(typed, 160)
}

/** What an action did: its own description, or the thing it acted on. */
function describe(name: string, input: unknown): string {
  const short = name.replace(/^mcp__.*__/, '')
  if (typeof input !== 'object' || input === null) return short
  const fields = input as Record<string, unknown>
  const path = fields.file_path ?? fields.notebook_path
  const detail =
    typeof path === 'string'
      ? path.split('/').pop()
      : [fields.description, fields.pattern, fields.query, fields.url, fields.skill].find(
          one => typeof one === 'string' && one.trim() !== '',
        )
  return typeof detail === 'string' && detail ? `${short}: ${oneLine(detail, 120)}` : short
}

/** The session's earlier thinking, for a panel that starts mid-session. */
async function backfill($: EngineInterface): Promise<void> {
  if ((await read($, blocks)).length > 0) return
  const past: Block[] = []
  const messages = await $.session.messages({ as: 'api' })
  let turn = 'past'
  let prompt = ''
  messages.forEach((message, m) => {
    if (message.role === 'user') {
      if (message.content.some(part => part.type === 'tool_result')) return
      const line = message.content
        .map(part => (part.type === 'text' && typeof part.text === 'string' ? promptLine(part.text) : ''))
        .filter(Boolean)
        .pop()
      if (line) {
        turn = `past-${m}`
        prompt = line
      }
      return
    }
    let last: Block | undefined
    message.content.forEach((part, p) => {
      if (part.type === 'thinking' && typeof part.thinking === 'string' && part.thinking.trim()) {
        last = {
          id: `${PAST}${m}-${p}`,
          text: part.thinking,
          at: 0,
          model: '',
          isSubagent: false,
          actions: [],
          turn,
          prompt,
        }
        past.push(last)
      } else if (part.type === 'tool_use' && typeof part.name === 'string') {
        last?.actions.push(describe(part.name, part.input))
      }
    })
  })
  // Blocks that streamed in while the transcript was read stay last.
  if (past.length > 0) await update($, blocks, now => trim([...past, ...now]))
}

type Stamp = { at: number; model: string }

/** When each thinking block of a transcript was written, by its text. */
function stampsOf(transcript: string): Map<string, Stamp> {
  const stamps = new Map<string, Stamp>()
  for (const line of transcript.split('\n')) {
    if (!line.includes('"thinking"')) continue
    try {
      const row = JSON.parse(line)
      const at = Date.parse(row.timestamp)
      if (Number.isNaN(at) || !Array.isArray(row.message?.content)) continue
      for (const part of row.message.content) {
        if (part?.type === 'thinking' && typeof part.thinking === 'string' && part.thinking) {
          stamps.set(part.thinking, { at, model: String(row.message.model ?? '') })
        }
      }
    } catch {
      // The first line read can be cut short.
    }
  }
  return stamps
}

/** Gives the blocks read back from the conversation their times and models. */
async function addTimes($: EngineInterface): Promise<void> {
  if (!(await read($, blocks)).some(one => one.at === 0)) return
  const { transcriptPath } = await $.session.info()
  if (!transcriptPath) return
  const { size } = await $.fs.stat(transcriptPath)
  let text = ''
  let offset = Math.max(0, size - READ_BYTES * MAX_READS)
  while (offset < size) {
    text += await $.fs.read(transcriptPath, { offset, length: Math.min(READ_BYTES, size - offset) })
    offset += READ_BYTES
  }
  const stamps = stampsOf(text)
  await update($, blocks, list =>
    list.map(one => (one.at === 0 ? { ...one, ...stamps.get(one.text) } : one)),
  )
}

/** The date and time in the person's own format, the year only when it isn't this one. */
const when = (at: number) => {
  const date = new Date(at)
  return date.toLocaleString(undefined, {
    ...(date.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }),
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  })
}

/**
 * The app's own address for this chat, or undefined off a Mac.
 *
 * The app sends a project thread's thinking text only once the thread has been
 * open as an ordinary chat, which this address does.
 */
async function chatAddress($: EngineInterface): Promise<string | undefined> {
  if ((await $.session.info()).platform !== 'macos') return undefined
  const id = await $.env.get('CLAUDE_CODE_HOST_SESSION_ID')
  return id !== undefined && /^local_[\w-]+$/.test(id) ? `claude://claude.ai/epitaxy/${id}` : undefined
}

async function openAsChat($: EngineInterface, address: string): Promise<void> {
  const opened = await $.process.run(['open', address]).then(
    ({ exitCode }) => exitCode === 0,
    () => false,
  )
  if (!opened) $.ui.toast("This thread couldn't be opened as a chat.")
}

const modelName = (id: string) => id.replace(/^claude-/, '').replace(/-(\d+)-(\d+).*$/, ' $1.$2')

const heading = (block: Block, isLive: boolean) =>
  [
    isLive && 'Thinking now',
    block.at > 0 && when(block.at),
    block.model && modelName(block.model),
    block.isSubagent && 'subagent',
  ]
    .filter(Boolean)
    .join(' · ')

export const register: Register = on => {
  // The person's turn under way: a subagent's thinking is listed under it.
  let turn = ''
  let prompt = ''

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      turn = e.turnId
      prompt = promptLine(e.text)
    }
    return next(e)
  })

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'thinking-panel',
      description: "Show Claude's thinking for this session in a side panel",
    })
    // A step the last load was reading is gone.
    await update($, live, () => [])
    void backfill($)
      .then(() => addTimes($))
      .catch(() => {})
    // Once per session, so a panel the person closed stays closed.
    if (!(await read($, wasOpened))) {
      await update($, wasOpened, () => true)
      void $.ui.open({ id: PANE, title: TITLE })
    }
    return next(e)
  })

  on('command.run', { command: 'thinking-panel' }, async $ => {
    await $.ui.open({ id: PANE, title: TITLE })
    return { text: 'Thinking panel opened.' }
  })

  on('turn.step', async function* ($, e, next) {
    let current: Block | undefined
    let currentIndex = -1
    let lastId: string | undefined
    // For each action of this response, the thinking it followed.
    const owners: (string | undefined)[] = []
    let flushedAt = 0

    const flush = async () => {
      const block = current
      if (!block || !block.text) return
      flushedAt = performance.now()
      const copy = { ...block }
      await update($, live, list => [...list.filter(one => one.id !== copy.id), copy])
    }
    const finish = async () => {
      const block = current
      if (!block) return
      current = undefined
      if (!block.text.trim()) {
        await update($, withheld, n => n + 1)
        return
      }
      lastId = block.id
      await update($, blocks, list => trim([...list.filter(one => one.id !== block.id), block]))
      await update($, live, list => list.filter(one => one.id !== block.id))
      await update($, withheld, () => 0)
    }
    // The panel must never cost the person a reply.
    const safely = async (work: () => Promise<unknown>) => {
      try {
        await work()
      } catch {
        // The next write draws what this one missed.
      }
    }

    const stream = next(e)
    try {
      let step = await stream.next()
      while (!step.done) {
        const chunk = step.value
        yield chunk
        if (chunk.kind === 'thinking') {
          if (current && currentIndex !== chunk.index) await safely(finish)
          if (!current) {
            currentIndex = chunk.index
            current = {
              id: `${e.turnId}-${e.agentId ?? 'main'}-${e.index}-${chunk.index}`,
              text: '',
              at: Date.now(),
              model: e.model,
              isSubagent: e.agentId !== undefined,
              actions: [],
              turn: turn || e.turnId,
              prompt,
            }
          }
          current.text += chunk.text
          if (performance.now() - flushedAt >= FLUSH_MS) await safely(flush)
        } else if (chunk.kind !== 'engine') {
          if (current) await safely(finish)
          if (chunk.kind === 'tool') owners.push(lastId)
        }
        step = await stream.next()
      }
      const { toolUses } = step.value
      if (owners.some(Boolean)) {
        await safely(() =>
          update($, blocks, list =>
            list.map(one => {
              const mine = toolUses.filter((_, i) => owners[i] === one.id)
              return mine.length > 0 ? { ...one, actions: mine.map(use => describe(use.name, use.input)) } : one
            }),
          ),
        )
      }
      return step.value
    } finally {
      // Reached on an interrupted reply too, which keeps what had arrived.
      await safely(finish)
    }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Markdown } = $.ui.resolve(e)
    const done = await read($, blocks)
    const running = await read($, live)
    const missing = await read($, withheld)
    const limit = await read($, shown)
    const isDesktop = e.surface === 'desktop'
    const address = missing > 0 && isDesktop ? await chatAddress($) : undefined

    const newestFirst = [...done].reverse()
    let room = MAX_DRAWN_CHARS - running.reduce((sum, one) => sum + one.text.length, 0)
    const visible: Block[] = []
    for (const block of newestFirst.slice(0, limit)) {
      room -= block.text.length
      if (room < 0) break
      visible.push(block)
    }
    const hidden = done.length - visible.length
    const canShowMore = hidden > 0 && visible.length === limit

    const card = (block: Block, isLive: boolean) => {
      const label = heading(block, isLive)
      const more = block.actions.length - MAX_ACTIONS
      return (
        <Box
          key={block.id}
          flexDirection="column"
          borderStyle="round"
          borderColor={isLive ? 'claude' : 'promptBorder'}
          paddingX={1}
        >
          {label !== '' && (
            <Text size="caption" dimColor>
              {label}
            </Text>
          )}
          <Markdown text={block.text} />
          {block.actions.slice(0, MAX_ACTIONS).map(action => (
            <Text size="caption" dimColor>{`→ ${action}`}</Text>
          ))}
          {more > 0 && <Text size="caption" dimColor>{`→ ${more} more`}</Text>}
        </Box>
      )
    }

    const liveIds = new Set(running.map(one => one.id))
    const rows = [...[...running].reverse(), ...visible.filter(one => !liveIds.has(one.id))]
    const drawn = rows.map((block, i) => {
      const above = rows[i - 1]
      return (
        <Box key={`row-${block.id}`} flexDirection="column" gap={1}>
          {block.id.startsWith(PAST) && above !== undefined && !above.id.startsWith(PAST) && (
            <Text size="caption" dimColor>
              Before the panel opened
            </Text>
          )}
          {block.prompt !== '' && block.turn !== above?.turn && (
            <Text weight="semibold" maxLines={2}>
              {block.prompt}
            </Text>
          )}
          {card(block, liveIds.has(block.id))}
        </Box>
      )
    })

    return (
      <Box flexDirection="column" gap={1}>
        {missing > 0 && (
          <Box key="missing" flexDirection="column" gap={1}>
            <Text weight="semibold">Thinking text is off for this chat</Text>
            <Text dimColor>
              {isDesktop
                ? 'Claude is still thinking, but the app only sends the text to chats in Thinking view.'
                : "Claude is still thinking, but the text isn't being sent."}
            </Text>
            <Text dimColor>
              {isDesktop
                ? "To turn it on, open the app's Settings, then Claude Code, and set Default transcript view to Thinking. Then restart the app and run /thinking-panel."
                : 'To turn it on, set showThinkingSummaries to true in your Claude Code settings.'}
            </Text>
            {isDesktop && (
              <Text dimColor>
                {address === undefined
                  ? 'A thread in a project needs one more step after each restart: have Claude open it in split view from another chat.'
                  : 'A thread in a project needs one more step after each restart: open it as a chat, then go back to the project. The text starts with your next message.'}
              </Text>
            )}
            {address !== undefined && (
              <Button key="open-as-chat" onPress={() => openAsChat($, address)}>
                Open this thread as a chat
              </Button>
            )}
          </Box>
        )}
        {rows.length === 0 && missing === 0 && (
          <Text dimColor>No thinking yet. It appears here as Claude works, newest first.</Text>
        )}
        {drawn}
        {canShowMore && (
          <Button key="older" onPress={() => update($, shown, n => n + PAGE)}>
            {`Show older (${hidden})`}
          </Button>
        )}
        {hidden > 0 && !canShowMore && (
          <Text size="caption" dimColor>{`${hidden} older blocks don't fit in the panel.`}</Text>
        )}
      </Box>
    )
  })
}
