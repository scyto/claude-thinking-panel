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

declare module 'claude-code' {
  interface PluginState {
    'thinking-panel': {
      blocks: Shaped<Block[]>
      live: Shaped<Block[]>
      withheld: Shaped<number>
      shown: Shaped<number>
      wasOpened: Shaped<boolean>
    }
  }
}
