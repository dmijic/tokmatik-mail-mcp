# Provider compatibility

Provider login and the OAuth grant to an MCP client are separate. The IMAP connection uses a password over verified implicit TLS.

| Provider or capability | Status | Evidence or condition |
| --- | --- | --- |
| GMX | Tested | Real INBOX search, read, unchanged Seen and comparison of two attachment hashes on a private instance |
| Loopback IMAP fixture | Partially tested | Only the subset used by the demo, no provider TLS or real login |
| Private standards-based IMAP server | Expected to work | Requires compatible password login, EXAMINE, UID, BODYSTRUCTURE, search and BODY.PEEK. No other live provider verified |
| OAuth-only mailbox | Requires additional implementation | No provider token acquisition, XOAUTH2 or refresh adapter |
| POP3, STARTTLS-only or plaintext endpoint | Unsupported | No protocol fallback |

## GMX

1. In GMX webmail go to Email → Settings → POP3 & IMAP. Enable access and save. See [GMX access settings](https://support.gmx.com/pop-imap/toggle.html).
2. Open the profile menu → Security Options → Manage application-specific passwords. Create a separate password for this instance. Follow [GMX application passwords](https://support.gmx.com/security/2fa/application-specific-passwords.html). If unavailable, stop and check account requirements. Do not substitute your main password.
3. Put your full account address in IMAP_USER. Set IMAP_HOST to `imap.gmx.com` and IMAP_PORT to `993` for [implicit TLS](https://support.gmx.com/pop-imap/imap/server.html). The owner key is unrelated to these credentials.
4. Check outbound TLS and OAuth first using the [deployment guide](DEPLOYMENT.md). Enter the generated value only in IMAP_PASSWORD in private runtime settings. Restart and use the [controlled test](TESTING.md#live-check).
5. If login fails, check IMAP activation, address, password and account restrictions. An authentication failure blocks further mailbox attempts in that process. Correct the settings before restarting. Avoid retry loops.

For rotation, create a replacement in GMX, update the private variable, restart, verify one controlled message and revoke the old application password in the same GMX menu. In an incident revoke the exposed password immediately and follow the [runbook](OPERATIONS_RUNBOOK.md).

## Other IMAP providers

Confirm the provider explicitly supports password-based access for your account and allows a separate revocable credential. Use its documented TLS hostname, port and login format. Test a dedicated empty account first. Verify dates, accented subjects, attachment handling, UID stability and flags. Do not relax certificate validation or provider security policies. No compatibility claim is made for other brands.
