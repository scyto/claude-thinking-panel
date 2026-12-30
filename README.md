# Thinking panel for Claude Code

A Claude Code mod that shows Claude's thinking summaries in a side panel. The text stays there after each action finishes, for the whole session.

- Newest thinking first, updating as Claude works
- Grouped under the message that started it, with the actions Claude took next
- Each card shows its date, time and model
- Subagent thinking is labelled
- Opened partway through a session, it fills in the earlier thinking still in the conversation

## Install

At the prompt of a terminal session:

```
/plugin install thinking-panel --marketplace scyto/claude-thinking-panel
```

Answer `y` to add the marketplace, then choose a scope. Or from a shell:

```
claude plugin install thinking-panel --marketplace scyto/claude-thinking-panel
```

In the desktop app: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `scyto/claude-thinking-panel`, then **Add plugin**.

## Set up

**Desktop app.** The app only sends thinking text to chats in Thinking or Verbose view, whatever `showThinkingSummaries` says.

1. Open **Settings**, then **Claude Code**. Under **Appearance**, set **Default transcript view** to **Thinking**.
2. Quit the app and open it again.
3. In a chat, run `/thinking-panel` to open the panel.

The thinking then shows in the chat as well as in the panel. A chat you switched yourself keeps its own view: change it under **Transcript view** in its ··· menu.

**Threads in a project** need one more step. They start with thinking text off, and the project page never asks for it. After each app restart, press **Turn on thinking text** in the thread's panel. It opens the thread as an ordinary chat for a few seconds, then brings you back, and the text starts with your next message. The button is only there on a Mac. On other systems, ask Claude in another chat to open the thread in split view.

**Elsewhere.** Set `"showThinkingSummaries": true` in your Claude Code settings, then run `/thinking-panel`.

The panel may also open by itself when a chat starts. If it says thinking text is off, go through these steps again.

## Good to know

- These are summaries of Claude's thinking, not the raw text, and they can be wrong. Go by the replies and command output for facts.
- Some models send each summary in one piece, so the panel may update in blocks.
- It keeps up to 500 blocks for a session. The mod makes no network requests and writes no files of its own. It reads the end of the session's own transcript file to date earlier thinking; blocks older than the last 12 MB stay undated.
- Written and tested on Claude Code 2.1.355, in the macOS desktop app. Other surfaces are untested.

## Develop

```
claude plugin validate .
claude plugin test .
```

## License

[MIT](LICENSE)
