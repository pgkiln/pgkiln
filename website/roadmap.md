---
title: Possible upcoming features
---

# Possible upcoming features

Ideas under consideration for later releases. They are not planned yet: scope and timing can change, and
some may never ship. What is planned is in the [roadmap on GitHub](https://github.com/pgkiln/pgkiln/blob/main/ROADMAP.md);
open an [issue](https://github.com/pgkiln/pgkiln/issues) to tell us what you need.

## An MCP server per application, for its users

Today pgkiln's [MCP server](/docs/ai-agents) is for developers: an AI coding agent reads and changes an
application's definition. An application's own users have no MCP access; they reach its data through the
[REST API](/docs/rest-api). Oracle APEX has nothing like this either: ORDS's MCP endpoint runs SQL for developers
and DBAs, and APEX's AI agents only serve the AI assistant region.

The idea: each application can publish some of its **AI tools** at `/a/<alias>/mcp`, so a user can ask their own
AI assistant (Claude, ChatGPT, Cursor, …) about their data in that application, with exactly their rights.

- **Opt-in, per tool.** Nothing is published by default. Read tools (a query, a search, a REST data source, a link
  to a page) as they are; a tool that changes data only with a second opt-in, marked as such for the AI client.
- **As the user.** Each call runs as the signed-in user: the application's database role, row level security, the
  tool's authorization scheme, and every call in the activity log.
- **First with a token, later with sign-in.** A first version works with a personal token (Claude Code, Cursor,
  VS Code); a later one adds OAuth sign-in through the application's own authentication, single sign-on and second
  step included, for Claude.ai and ChatGPT connectors.
- **Safe by default.** Data written by others can try to steer the AI (prompt injection), so tools are read-only
  unless a developer decides otherwise, calls are rate limited, and an application must allow its data to go to the
  user's AI provider at all.
