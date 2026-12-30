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

The panel opens by itself once per session. If you close it, `/thinking-panel` brings it back.

## If the panel says thinking text is off

The panel can only show what Claude Code receives.

- **Desktop app:** open **Settings**, then **Claude Code**, and under **Appearance** set **Default transcript view** to **Thinking**. It starts with your next message. The app only sends the text to chats in Thinking or Verbose view, whatever `showThinkingSummaries` says, and threads in a project always follow this default.
  - Other chats then show the thinking in the conversation too. A chat you switched yourself keeps its own view, under **Transcript view** in its ··· menu.
  - A thread that runs before you have opened it in the app may still come without text.
- **Elsewhere:** set `"showThinkingSummaries": true` in your Claude Code settings.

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
