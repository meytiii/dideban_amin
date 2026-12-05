# 05 — Cryptography

## Algorithms

| Purpose | Algorithm | Parameters | Location |
|---|---|---|---|
| Field encryption | AES-256-GCM | 96-bit random nonce per message, 128-bit tag | `crypto.go:261-301` |
| Field binding | AAD = `table:column:rowid` | prevents ciphertext relocation between rows | `crypto.go:303-356` |
| File encryption | AES-256-GCM blob, header `HENC` | random nonce, versioned header | `crypto.go:565-620` |
| Backup encryption | AES-256-GCM, per-chunk AAD `CHUNK:n` | manifest + chunked stream | `backup.go:401-580` |
| Key derivation | HKDF-SHA256 (extract with zero salt, expand with domain label) | one subkey per purpose | `crypto.go:81-91` |
| Password hashing | Argon2id | m=64 MiB, t=3, p=4, 32-byte key, 16-byte salt | `crypto.go:608-693` |
| Token/code hashing | SHA-256 (session tokens), HMAC-SHA256 (tracking codes, captcha, audit chain) | constant-time comparisons | `security.go:142-145`, `crypto.go:254-259` |
| TOTP | HMAC-SHA1, 6 digits, 30 s step, ±1 step | replay store keyed per user+step | `mfa.go:104-174` |
| Randomness | `crypto/rand` only | no `math/rand` on any security path | grep |

## Key hierarchy

```
HERASAT_AES_KEY (32 bytes / 64 hex)
  ├─ aesKey              direct AES key for the active key id
  ├─ keyFields   = HKDF(aesKey, "HERASAT_REPORT_FIELDS_V2")
  ├─ keyFilePath = HKDF(aesKey, "HERASAT_FILE_PATH_V2")
  ├─ keyFileBlob = HKDF(aesKey, "HERASAT_FILE_BLOB_V2")
  ├─ keyCaptcha  = HKDF(aesKey, "HERASAT_CAPTCHA_ENC_V2")
  └─ keyBackup   = HKDF(aesKey, "HERASAT_BACKUP_ENCRYPTION_V1")

HERASAT_HMAC_KEY (must differ from the AES key)
  ├─ hmacKey        = HKDF(hmac, "HERASAT_CAPTCHA_HMAC_V2")
  ├─ keyAudit       = HKDF(hmac, "HERASAT_AUDIT_LOG_CHAIN_HMAC_V1")
  ├─ keyTracking    = HKDF(hmac, "HERASAT_TRACKING_CODE_HMAC_V1")
  ├─ keyMFAPending  = HKDF(hmac, "HERASAT_MFA_PENDING_HMAC_V1")
  └─ legacyHmacKey  = SHA256(hmac || "HERASAT_CAPTCHA_HMAC_V1")   (compatibility only)
```

## Rotation

- `HERASAT_KEY_ID` names the active key; ciphertext carries `v3:<kid>:<kind>:` so old
  rows stay readable.
- `HERASAT_AES_KEY_PREVIOUS` accepts `kid:key` pairs (or bare keys with
  `HERASAT_KEY_ID_PREVIOUS`), registering a key ring for decryption.
- `herasat reencrypt` re-encrypts rows and file blobs with the active key and re-binds
  AAD; it now refuses paths outside `./secure_uploads` (SEC-016).
- The HMAC key is not rotated automatically; rotating it invalidates verification of the
  existing audit chain, so a rotation procedure must archive the old chain first.

## Startup enforcement

- Master key must parse as 32 bytes or 64 hex characters (`main.go:292-302`).
- Known placeholder keys abort startup outside dev mode (`crypto.go:51-79`).
- HMAC key must be present and distinct from the AES key outside dev mode
  (`crypto.go:141-161`).
- Cryptographic self-tests run at boot (`crypto.go:779+`).

## TLS

`MinVersion: TLS 1.2`, AEAD cipher suites only (AES-256-GCM, AES-128-GCM, ChaCha20),
HSTS `max-age=31536000; includeSubDomains` when cookie-secure. No
`InsecureSkipVerify` anywhere in the tree.

## Data at rest outside the database

`secure_uploads` files are encrypted blobs with 0600 permissions inside a 0700 directory
outside the served trees. Backups are encrypted archives; the manifest and every chunk
carry their own GCM tag.

## Deviations and gaps

- The key-ring decryptor tries every ring key when the kid is unknown (SEC-023, Info):
  each attempt still needs a valid GCM tag and the correct AAD, so a retired key cannot
  forge data.
- The application database role can read every encrypted column, because the keys are in
  its environment (SEC-017).
- If AFTA mandates national algorithms or an approved cryptographic module, this stack is
  not compliant today; no such requirement has been supplied, and no deviation is
  concealed here.
