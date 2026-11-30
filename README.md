<div align="center">

# Synapse

**A real-time collaborative workspace: documents and whiteboards several people edit at once, with comments, version history and a task board.**

Edits merge as CRDTs (Yjs) over an authenticated WebSocket server, so concurrent changes never overwrite each other and everything is saved to PostgreSQL.

[![CI](https://github.com/rohit1914e/synapse-workspace/actions/workflows/ci.yml/badge.svg)](https://github.com/rohit1914e/synapse-workspace/actions/workflows/ci.yml)
![Next.js 16](https://img.shields.io/badge/Next.js-16-000?logo=nextdotjs)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-336791?logo=postgresql&logoColor=white)
![Yjs](https://img.shields.io/badge/Yjs-CRDT-6c5ce7)

<img src="docs/screenshots/document.png" alt="A shared document with live presence and a comment thread" width="900" />

</div>

## What it does

- **Live documents.** A rich-text editor (Tiptap on ProseMirror) bound to a Yjs document. Several people type at once, see each other's cursors and who is in the document, and never lose edits.
- **Whiteboards.** An infinite canvas with rectangles, ellipses, sticky notes, arrows and text. Each shape is its own Yjs map, so one person dragging a shape while another recolours it keeps both changes.
- **Comments and mentions.** Threaded comments anchored to a quote in the document, resolve and reopen, `@mentions` that create notifications.
- **Version history.** Automatic snapshots, named versions you save yourself, a preview of any version and restore as an ordinary edit, so everyone connected merges it without reloading.
- **Tasks.** A kanban board (To do, In progress, In review, Done) with assignees, due dates and links to documents. Concurrent edits to one task are detected and not silently overwritten.
- **Teams.** Owner, editor and viewer roles, single-use invitation links that expire in 7 days (optionally limited to one email), a workspace activity feed and notifications.

| Whiteboard | Tasks |
| --- | --- |
| <img src="docs/screenshots/whiteboard.png" alt="A whiteboard with a flow diagram and sticky notes" /> | <img src="docs/screenshots/tasks.png" alt="Kanban board with assigned tasks" /> |
| **Home** | **Documents** |
| <img src="docs/screenshots/home.png" alt="Workspace home" /> | <img src="docs/screenshots/pages.png" alt="List of documents and boards" /> |

## How it works

```
Browser ── POST /api/sync-token ─────► signed, 1-minute token for one document (cookie-authenticated)
        ── WebSocket + token ────────► sync server (Hocuspocus): verifies the signature, then checks
                                        membership and role in PostgreSQL on every connection
        ◄─ Yjs updates ───────────────► appended to a log within ~100 ms, compacted into a state snapshot
```

- **Authentication is two-step.** The Next app signs a short-lived token; the sync server verifies it and looks up the user's current role itself, so a removed member or demoted editor cannot reuse old rights.
- **Viewers are read-only on the server.** Their writes are refused by the sync server, not just hidden in the UI.
- **Nothing is lost on a crash.** Every update is appended to a log within about 100 ms, and compaction merges the log into a snapshot. Loading replays both; Yjs updates are idempotent.
- **Next.js 16 App Router** for pages and Server Actions, permissions checked in every action and route, and a workspace you don't belong to is a 404. **Prisma 7** for the schema and migrations; the sync server uses plain SQL over node-postgres.

## Getting started

Requires Node.js 20.9+ and PostgreSQL 15+.

```bash
git clone https://github.com/rohit1914e/synapse-workspace.git
cd synapse-workspace
npm install
cp .env.example .env     # set DATABASE_URL and SYNC_SECRET (a long random string)
npm run db:deploy
npm run db:seed          # optional demo workspace
npm run sync             # terminal 1: sync server on :3161
npm run dev              # terminal 2: http://localhost:3160
```

Demo accounts, password `synapse-demo-2026`: `priya@example.com` (owner) and `arjun@example.com` (editor). The demo content is invented. To see live editing, sign in as each in two browser windows and open the same document.

## Testing

```bash
npm test             # Vitest, real PostgreSQL and a real sync server with real Yjs clients
npm run test:e2e     # Playwright against a production build and the sync server
npm run typecheck && npm run lint
```

- **Unit and integration (43 tests):** token signing and expiry, permission rules, mentions and positions, tasks, comments, invitations, and the sync server end to end: authentication, viewer write refusal, persistence, compaction and concurrent merging between real clients.
- **End to end (4 tests):** two browsers edit one document and see each other's changes, the work persists across a reload, a viewer sees it read-only, invitations by role, adding a task, 404 for outsiders, security headers and the phone layout.

CI runs all of it on every push.

## Known limitations

- The sync server is a single process; scaling to several would need a pub/sub layer between them.
- Invitations are links you share yourself; Synapse does not send email.
- The whiteboard has no images, freehand drawing or connectors that stay attached to shapes.
- Documents are rich text only: no tables or embeds.

## License

[MIT](LICENSE) © 2026 Rohit A
