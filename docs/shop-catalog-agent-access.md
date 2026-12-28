# Shop catalog agent access

An agent client (Claude Code, Codex or another client that can send a Bearer header) works on Shop catalog jobs over Remote MCP at `https://shop.hskai.app/api/v1/agent/mcp`. The client keeps its random bearer. The owner approves only the named client and its fingerprint with a Shop Passkey, chooses 1, 30 or 90 days, and can switch it off in the same settings row at any moment.

The approval gives three scopes: `catalog.prepare` (products, intake, offers, photos, supplier sources), `jobs.run` (take, continue and finish the jobs that carry this work) and `routine.work` (finish a LakLak product by itself, take one off sale when the owner asks, and prepare an order from China without learning who the buyer is, `docs/shop-mcp-owner-oauth.md`). It gives no finance, customer or agent-administration rights, and in an order it cannot send a price, confirm money, buy or refund. A client approved before a scope was added keeps what it had and needs a new pairing link for the rest.

## Connect

1. On the trusted client host, choose a private location outside Git and run `node backend/scripts/catalog-agent.mjs prepare <private-state-file> <agent-name>`. Never share the owner-only state file. Send only the printed pairing link to the verified Shop owner.
2. The owner opens that link in Settings, checks the client name, chooses the number of days, presses «Рухсат бериш» and confirms with the Shop Passkey. Approve only a client the owner commissioned.
3. On the same host run `node backend/scripts/catalog-agent.mjs check <private-state-file>`. It opens a real MCP session, checks the tools and lists the ready jobs. It writes nothing.
4. Add the server to the client. Claude Code reads the bearer through a command, so it is never in a config file:

   ```sh
   claude mcp add-json hsk-shop '{"type":"http","url":"https://shop.hskai.app/api/v1/agent/mcp","headersHelper":"node /abs/path/backend/scripts/catalog-agent.mjs headers /abs/path/private-state-file"}'
   ```

   Web connectors on claude.ai use OAuth instead: `docs/shop-mcp-owner-oauth.md`.
5. «Узиш» in the same row revokes only that client, at once.

## Work

The server sends these steps to the client on connection.

- `job_list` (`ready`, `open`, `mine`, `finished`) and `job_claim`, with or without `job_id`. One job has one holder; the lease is 10 minutes and `job_renew` extends it.
- An intake (`catalog.intake`) moves only through `intake_get` and `intake_resume`, also when the owner began it. It ends by itself when its SKU, DRAFT offer and source exist.
- A price check (`catalog.source_check`): `source_get`, a new screenshot, `source_observe`, `job_complete`. `source_schedule_checks` queues the ones that are due.
- `job_checkpoint`, `job_release`, `job_block`, `job_unblock`, `job_retry`, `job_fail`, `job_complete` for everything else.
- Upload a photo with `node backend/scripts/catalog-agent.mjs upload <private-state-file> <file>`; it prints the evidence id. `evidence_view` shows a linked photo in the client.
- Every write carries its own `operation_key`. After a lost answer repeat the same call with the same key.

A job whose runner went silent returns to the queue on the next claim and on the scheduled turn. If its external effect may have happened, it is held until the owner settles it.

## Owner

Товарлар → «Агент вазифалари»: «Ўзим бажараман» takes a job over at any point (a late write of the agent is refused), «Агентга қайтариш» returns it with its saved work, «Навбатга қайтариш» releases a blocked one, «Бажарилди» and «Бекор қилиш» close it. When an outside action was interrupted, the owner first says whether it happened.

Social posting jobs are not in these scopes. Public listings, checkout, payments and customer access are unchanged.
