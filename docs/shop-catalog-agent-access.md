# Shop catalog agent access

Reuse Shop Settings → Access and the existing catalog.prepare scope. The client keeps its random bearer. The owner approves only the named client and its fingerprint with a Shop Passkey. The first connection is time-bounded and can be switched off in the same settings row. It does not grant finance or agent-administration permissions.

1. On the trusted client host, choose a private location outside Git and run: node backend/scripts/catalog-agent.mjs prepare <private-state-file> <agent-name>. Never share the owner-only state file. Send only the printed pairing link to the verified Shop owner.
2. The owner opens that link, verifies the client name, selects Разрешить / Иҷозат додан, and confirms with the Shop Passkey. Approve only a client the owner commissioned.
3. From that same client host run: node backend/scripts/catalog-agent.mjs check <private-state-file>. This initializes real MCP and verifies catalog-tool discovery without writing a product. Rehearse draft creation using isolated fixtures; a live draft requires actual approved product data.
4. Choose Отключить / Қатъ кардан in the same row to revoke only that credential.

No changes to public listings, checkout, payments, or customer access.
