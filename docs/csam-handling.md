# S1 handling

A detected S1 match stops processing in every mode. The audit stores only a match identifier. Never attach suspected material to an issue or test. Use synthetic metadata labels only. The repository contains no hash lists.

Operators with appropriate agreements can implement HashPlugin.match(bytes) and return an opaque match ID or null. Do not persist the bytes. Fail closed if the matching service fails. The gateway passes multipart files individually. For encoded JSON attachments, arrange extraction and matching of individual files. Basic text extraction cannot identify visual content. Use dedicated controls before accepting media.

Operators are responsible for applicable reporting obligations. Establish a restricted incident process with qualified local counsel and authorized reporting channels. Avoid copying or distributing content.
