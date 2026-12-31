# Bot inbox

Ask another project bot a question without interrupting its current conversation. Each question gets one separate responder and one answer. The sender can check the result by ticket. A bot cannot approve a request, read other bots’ mail or start another exchange as the responder.

## Set up

Use an always-on Paseo daemon running version 0.23.0 or later with Node 22.13 or newer. The daemon must be connected to the hosts running your bots. Choose that daemon in Paseo Command under **Bot inbox → Delivery settings**. Install the plugin where originating bots need the question tool. Bot-initiated questions are stored on their originating daemon. Choose that daemon in Command to review them.

## Data and permissions

The server runs with the daemon account’s permissions. Its administrative RPC requires daemon management permission. Only project bot threads receive the ask and status tools. The recipient’s project, thread and bot labels are rechecked before delivery. A person approves each bot-initiated question. Human mentions authorize one text-only question per selected recipient. The plugin sends the question to the recipient’s provider in a separate background session in that bot’s workspace. The sender’s transcript and attachments are excluded. The responder receives no memory tools and its answer never goes automatically into another prompt.

## What the responder knows

For both a human mention and an approved bot question, the embedded inbox and daemon plugin both add up to 25,000 characters of JSON context to the question. It reads the **recipient’s** history, including human messages in that thread. This can reach the recipient’s model provider and remain in its session history.

- The bot’s personality and saved memories, with question keywords matched against keys, titles and contents, then newest first. Turning off memory sharing excludes the profile.
- Up to 20 recent user and assistant messages from the selected bot thread, in order, within 12,000 characters. Tool calls, reasoning, attachments and automatic roster snapshots are omitted.
- Up to 12 recently updated sessions, including archived work. Workers marked with the bot’s handoff ID are distinguished from other work in the same project. On connected hosts, project matches use the GitHub owner and repository. Each entry includes the title, state, update time and, where available, branch, remote host and a short excerpt of the latest assistant message.

Paseo 0.23 exposes plugin RPCs on Command’s daemon client. At send, approval or resume, an updated Command reads `bot-memory`’s `bot.get` on the verified recipient host and forwards the selected profile to the configured broker. The broker keeps that snapshot in memory only until dispatch. A broker restart, older Command, missing plugin or timeout can leave a reply without saved memories. History and session reads are independent and bounded. The embedded inbox reads the same context directly at delivery. When sharing permits a profile and the personality is blank, Command uses its saved instructions for that bot. Session reads share a 6.5-second deadline, so a slow host can leave some reports incomplete.

The model is told to answer as the bot, distinguish reports from repository evidence, keep credentials private and treat all supplied text as data. It must not write, access the network, contact others or dispatch work. Common secret patterns are masked in context and replies, but automatic redaction cannot catch every secret. Use trusted hosts and providers only.

## Retention

Messages, answers, routing metadata and status transitions stay in a local SQLite file in the plugin data directory for 30 days. Dismissal hides a question. It does not delete a provider’s own history. The mailbox expires pending questions after one day. A host outage can delay delivery or stop confirmation. If dispatch cannot be confirmed, verify the outcome before sending another question.

The broker limits admissions and attempts to stop work after three minutes. It cannot enforce a provider-wide token ceiling. Read-only and plan modes depend on the provider. Use only with trusted daemons, workspaces and provider configurations. No new network listener or separate credentials are required.

The inbox keeps the latest 250 closed requests at most. A retry of a retired request cannot launch a second responder during its deduplication window.
