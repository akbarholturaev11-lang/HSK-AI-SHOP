## 1. Scoped design
- [ ] Validate host callbacks and selected security contract against official documentation.
- [ ] Implement additive D1 grant and refresh lifecycle and exact passkey scope.
- [ ] Implement metadata, stateless restricted registration, PKCE and owner approval/revocation UI.
- [ ] Confine OAuth credentials to MCP and no external publication; legacy behavior preserved.

## 2. Verification
- [ ] Local migration, type/lint, positive and hostile-flow tests.
- [ ] Independent review and exact-head CI.
- [ ] Separately approved production migration review and activation after gates.
- [ ] Real-host owner-assisted tests for ChatGPT, Claude and Antigravity local/Remote; no commerce mutation.
