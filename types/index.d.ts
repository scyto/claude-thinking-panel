export type Block = {
  id: string
  text: string
  /** Milliseconds since the epoch; 0 for a block read back from the transcript. */
  at: number
  model: string
  isSubagent: boolean
  /** The actions Claude took straight after this thinking, as shown. */
  actions: string[]
  /** The person's turn it belongs to, a subagent's thinking included. */
  turn: string
  /** The message that began that turn, on one line; '' when unknown. */
  prompt: string
}

/** Whether the app sends thinking text: `next` when it should from the next turn on. */
export type Source = 'on' | 'off' | 'next'

/** The desktop app's addresses for a project thread: as an ordinary chat, and in its project. */
export type Thread = { chat: string; page: string }

declare module 'claude-code' {
  interface PluginState {
    'thinking-panel': {
      blocks: Shaped<Block[]>
      live: Shaped<Block[]>
      source: Shaped<Source>
      thread: Shaped<Thread | null>
      turnedOnAt: Shaped<number>
      shown: Shaped<number>
      wasOpened: Shaped<boolean>
    }
  }
}
