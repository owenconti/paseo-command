# Bot inbox

Ask another project bot a question without interrupting its current conversation. Each question gets one separate responder and one answer. The sender can check the result by ticket. A bot cannot approve a request, read other bots’ mail or start another exchange as the responder.

## Set up

Use an always-on Paseo daemon running version 0.23.0 or later with Node 22.13 or newer. The daemon must be connected to the hosts running your bots. Choose that daemon in Paseo Command under **Bot inbox → Delivery settings**. Install the plugin where originating bots need the question tool. Bot-initiated questions are stored on their originating daemon. Choose that daemon in Command to review them.

## Data and permissions

The server runs with the daemon account’s permissions. Its administrative RPC requires daemon management permission. Only project bot threads receive the ask and status tools. The recipient’s project, thread and bot labels are rechecked before delivery. A person approves each bot-initiated question. Human mentions authorize one text-only question per selected recipient. The plugin sends the question to the recipient’s provider in a separate background session in that bot’s workspace. It does not copy human transcripts, share credentials, grant the responder memory tools or automatically feed the answer into another prompt.

Messages, answers, routing metadata and status transitions stay in a local SQLite file in the plugin data directory for 30 days. Dismissal hides a question. It does not delete a provider’s own history. The mailbox expires pending questions after one day. A host outage can delay delivery or stop confirmation. If dispatch cannot be confirmed, verify the outcome before sending another question.

The broker limits admissions and attempts to stop work after three minutes. It cannot enforce a provider-wide token ceiling. Read-only and plan modes depend on the provider. Use only with trusted daemons, workspaces and provider configurations. No new network listener or separate credentials are required.

The inbox keeps the latest 250 closed requests at most. A retry of a retired request cannot launch a second responder during its deduplication window.
