# Tool contract

All tools require `mail.read` and reject additional input fields. Query INBOX only. IDs are opaque to callers and combine UIDVALIDITY with UID. Never repair a stale ID manually. Search again.

| Tool | Inputs | Behavior |
| --- | --- | --- |
| list_emails | Optional limit, cursor, unread | Descending UID. Default 10, maximum 25. True selects unread, false selects read, omitted selects both. Metadata includes sender, subject, UTC date, Seen, attachment hint and ID. |
| search_emails | Same pagination plus sender, subject, since, before | Requires a filter. Combines filters with AND. Sender and subject are NFC-normalized substrings up to 180 characters. Verify exact subjects before reading. |
| read_email | id, optional offset | Returns up to 16,000 Unicode code points, truncated flag, nextOffset and attachment metadata. Follow only returned offsets up to 48,000. Null continuation with truncation means the limit was reached. |
| get_attachment | id, attachmentId, format, maxBytes | Select a numbered part from that message. Use text for UTF-8 TXT or resource for TXT and restricted PDF. Set maxBytes to client capacity in original bytes, 1–1,048,576. Returns MIME, name, size and SHA-256. |

Use ISO calendar dates YYYY-MM-DD. Since is inclusive and before is exclusive. IMAP matches the date portion of INTERNALDATE on the provider, ignoring time and zone. Returned timestamps are UTC. Search adjacent dates and inspect timestamps around a timezone boundary. Non-ASCII matching and case folding depend on the provider.

Keep filters unchanged while following a cursor. Each call checks up to sixteen windows of 8,192 UIDs. Sparse inboxes may return an empty page with a continuation. A missing cursor ends pagination. A deep or unsupported structure can yield a conservative attachment hint. See [content restrictions](SECURITY.md).
