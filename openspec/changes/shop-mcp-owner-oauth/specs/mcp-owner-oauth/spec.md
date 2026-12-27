## ADDED Requirements

### Requirement: Owner-approved bounded OAuth
The Shop SHALL expose optional remote OAuth discovery and authorization for the exact MCP resource only after a dedicated release switch is enabled.

#### Scenario: Recognized public host obtains access
- **WHEN** an exact registered client and redirect supply the canonical resource, S256 challenge and allowed scopes
- **THEN** consent displays the client and scope, and only the owner's exact direct Passkey approval issues one short-lived code.

#### Scenario: Owner chooses the term
- **WHEN** the owner approves with the 90-day term, or with the 15-minute term
- **THEN** a rotating refresh token is issued only for the first, whichever the host asked for.

#### Scenario: Loopback callback
- **WHEN** Claude Code asks with a loopback callback on any port
- **THEN** consent names that address with a warning, and no other client may use a loopback callback.

#### Scenario: Unknown or hostile registration and request
- **WHEN** a callback is unregistered, a scope is excessive, a parameter duplicates, PKCE is missing, or a different resource is named
- **THEN** no grant or token is issued and invalid callbacks do not receive a redirect.

### Requirement: Atomic expiring credentials
The Shop SHALL issue opaque resource-bound access credentials with short expiry and store digests only, and rotate bounded family refresh tokens in one guarded D1 batch.

#### Scenario: Concurrent or replayed code
- **WHEN** a code is exchanged twice or its verifier/client/redirect/resource does not match
- **THEN** at most one matching exchange issues credentials and invalid requests fail closed.

#### Scenario: Code presented again
- **WHEN** a used code is presented again together with its verifier
- **THEN** the grant and every token issued from it are revoked.

#### Scenario: Reused refresh
- **WHEN** a consumed refresh token for the same client/resource is reused more than 60 seconds after its rotation
- **THEN** the family and all its access tokens are revoked and its future writes fail.

#### Scenario: Parallel refresh by one host
- **WHEN** a consumed refresh token is presented within 60 seconds of its rotation
- **THEN** it is refused as temporarily unavailable, no token is issued for it, and the family stays usable.

#### Scenario: Owner revocation or disabled owner
- **WHEN** the owner revokes the family or is disabled
- **THEN** all access and refresh use fails, including guarded writes not yet committed.

### Requirement: Preserve existing isolated agent contract
OAuth credentials SHALL reuse the existing preparation and jobs APIs only through the exact MCP resource and SHALL NOT publish website offers, authorize finance, expose unrelated REST, or grant credentials.

#### Scenario: Two connected hosts
- **WHEN** one connected host names another's job lease, refresh token or access token
- **THEN** it can neither continue the job nor refresh or revoke the other connection.

#### Scenario: Legacy clients and OAuth separation
- **WHEN** a direct legacy agent token is used
- **THEN** its existing authorization is unchanged, while OAuth credentials cannot be accepted on any non-MCP path.

#### Scenario: One file per permit
- **WHEN** a connected agent asks to upload and sends a file with the permit it got
- **THEN** one private evidence object of that agent is stored, the same file again answers the same object, and a second file, another path, another kind of evidence, an ended connection or a permit older than 10 minutes is refused.

#### Scenario: File from a ChatGPT conversation
- **WHEN** the tool names a file address
- **THEN** it is fetched only from OpenAI's file domain over HTTPS, without redirects and within the size limit, and the address is not stored.

#### Scenario: Source check needs a file
- **WHEN** a connected agent that never uploaded a file claims a `catalog.source_check` job, by id or not
- **THEN** it does not get the job and no attempt is used.

#### Scenario: Preparing is not publishing
- **WHEN** an agent prepares a new variant or a draft offer for a product that is already public
- **THEN** the public product page, lists and snapshot stay as they were.

#### Scenario: Feature remains disabled
- **WHEN** the OAuth release switch is disabled
- **THEN** discovery, consent, exchange and OAuth access fail while existing Bearer clients remain unaffected and owner revocation remains available.
