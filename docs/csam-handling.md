# S1 handling

A detected S1 match stops processing in every mode. The audit stores only a match identifier. Never attach suspected material to an issue or test. Use synthetic metadata labels only. The repository contains no hash lists.

Operators with appropriate agreements can implement HashPlugin.match(bytes) and return an opaque match ID or null. Do not persist the bytes. Fail closed if the matching service fails. The gateway passes multipart files individually. For encoded JSON attachments, arrange extraction and matching of individual files. Basic text extraction cannot identify visual content. Use dedicated controls before accepting media.

Operators are responsible for applicable reporting obligations. Establish a restricted incident process with qualified local counsel and authorized reporting channels. Avoid copying or distributing content.

## Restricted feeds

CSAM hash lists contain sensitive identifiers and have access and redistribution limits. Keep them outside source control. Request access through the relevant organization and follow its handling agreement. Vetted operators can use an authorized export from NCMEC, Thorn Safer, Microsoft PhotoDNA or Meta HMA. Where permitted, use a trusted local adapter to convert the export into the signed format below. If the agreement only allows service queries, use a separate approved HashPlugin. Remote queries require connectivity.

The Node gateway checks SHA-256 locally. For perceptual matching, pass approved local extractors as the second argument of `new LocalHashIndex(verifiedPayload, {pdq, photodna})` and supply the index as `createApp({hash: index})`. Each callback receives bytes and returns digest bytes or a digest string, synchronously or asynchronously. Alternatively call `index.match(bytes, {pdq, photodna})` with trusted precomputed digests. Never trust a client-supplied digest. Without either input the algorithm is skipped. The stock CLI includes no perceptual extractor. Confirm coverage before enabling uploads. No raw inputs are stored by the index.

## Signed JSON

Send an object with exactly `payload` and `signature`. Sign the UTF-8 bytes of JavaScript `JSON.stringify(payload)` with Ed25519. Preserve property order and encode the signature as unpadded base64url. Use a separate trusted public key for bundles. Every payload includes `kind`, a string `version`, `issued_at` and optionally `expires_at`. Use UTC ISO timestamps ending in Z with seconds and optional three-digit milliseconds. Use short opaque labels for versions and match IDs, starting with a letter or digit and using ASCII letters, digits, dots, underscores, colons or hyphens (96 characters maximum).

* `hash-index` requires `provider` (`hma`, `ncmec`, `thorn`, `photodna` or `custom`) and a nonempty `entries` array. Each entry has `algorithm`, `digest` and opaque `match_id`. Use 64 hex characters for exact `sha256` or `pdq`, and 144 bytes encoded as hex or standard base64 for `photodna`. Only perceptual entries accept an integer `threshold`, the inclusive Hamming distance in bits from zero to one less than the digest width. Defaults are 31 for PDQ and zero for PhotoDNA. Validate thresholds with your provider.
* `rulepack` requires `rules` and `helplines`. Supply up to 256 rules with `category` S1 through S7 and `pattern` up to 192 characters. Patterns run case-insensitively on normalized text. Use letters, digits, spaces, underscores, hyphens, anchors, dots, alternatives and the escapes `\b`, `\s`, `\w`, `\d`, `\.`. Include a letter, digit or consuming character class in each branch. Groups and repetition are rejected. Built-in rules stay active. Map uppercase locale or region codes to complete S4 support messages of up to 2048 characters. For `CORE_SAFETY_LOCALE=es-ES`, lookup tries `ES-ES`, `ES`, `DEFAULT`, then the built-in message.

See [local installation](deployment-local.md) for updates.
