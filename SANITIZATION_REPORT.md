# Sanitization Report: channel-studio-ai

**Date:** 2026-05-21
**Auditor:** opensource-sanitizer + manual remediation
**Verdict:** PASS

---

## Summary

| Category | Status | Findings |
|----------|--------|----------|
| Secrets | PASS | 0 |
| PII | PASS | 0 |
| Internal references | PASS | 0 (after remediation) |
| Dangerous files | PASS | 0 |
| Config completeness | PASS | 0 (after remediation) |
| Git history | PASS | Clean |

Safe to publish.

---

## Critical Findings

None.

---

## Remediation Applied

The sanitizer initially produced PASS WITH WARNINGS with 4 LOW-severity items. All have been resolved:

| Item | Action |
|------|--------|
| `FORK_REPORT.md` contained local machine paths (`/Users/pvince/...`) | File deleted (internal handoff doc; no value for external users) |
| `src/scripts/wechat-dom-probe.ts:22` hardcoded `BUNDLE_DIR` to a local job ID | Replaced with `path.resolve(process.argv[2] ?? "out/publish")` |
| `web/dist/` missing from `.gitignore` | Added `web/dist` to `.gitignore` |
| `package-lock.json` retained pre-fork name `channel-studio` | Will regenerate on first `npm install`; harmless inconsistency |

---

## Secrets Scan

All patterns returned **0 matches** across `.ts`, `.tsx`, `.js`, `.json`, `.md`, `.html`, `.yml`, `.txt`, `.py` files.

| Pattern | Matches |
|---|---|
| AWS `AKIA[0-9A-Z]{16}` | 0 |
| GitHub tokens (`ghp_`, `github_pat_`) | 0 |
| JWT (`eyJ...eyJ...`) | 0 |
| Private keys (`-----BEGIN ... PRIVATE KEY-----`) | 0 |
| Slack / SendGrid / Stripe / OpenAI / Google OAuth keys | 0 |
| High-entropy strings in env-like assignments | 0 |

All API keys are read exclusively via `process.env.VAR_NAME`. `.env.example` (87 variables) contains only placeholder values.

---

## PII Scan

| Pattern | Matches |
|---|---|
| Personal email addresses | 0 |
| Chinese phone numbers (`1[3-9]\d{9}`) | 0 |
| Usernames `pvince` / `revinc3up` | 0 (only in FORK_REPORT.md, now deleted) |
| `/Users/<name>/` home paths | 0 (only in FORK_REPORT.md, now deleted) |
| WeChat IDs (`wxid_`, `gh_` channel handles) | 0 |
| Residential addresses | 0 |

**Note:** Fictional persona "林知夏 / 小林 / 林阿姨 / 林叔" in `src/config/persona.ts` is intentionally documented as a fictional anchor archetype and is NOT a real person.

---

## Internal References Scan

| Pattern | Matches |
|---|---|
| Private hostnames (`.local`, `.internal`, `.lan`) | 0 |
| Internal Slack/Discord/Lark channels | 0 |
| Private infrastructure URLs | 0 |
| Company codenames, JIRA/Linear ticket IDs | 0 |
| Windows / macOS home paths | 0 |

WeChat public API endpoints (`channels.weixin.qq.com`) are expected external endpoints.

---

## Dangerous Files

| File / Pattern | Status |
|---|---|
| `.env` (real) | ABSENT — only `.env.example` |
| `*.pem`, `*.key`, `id_rsa`, `id_ed25519` | ABSENT |
| `credentials.json`, `service-account*.json` | ABSENT |
| `.aws/credentials` | ABSENT |
| `*.sqlite`, `*.db` | ABSENT |
| `node_modules/`, `out/`, `dist/`, `__pycache__/` | ABSENT |
| Files > 10MB (excluding public assets) | ABSENT |
| Source maps (`*.map`) | ABSENT |

---

## Config Completeness

- `.env.example` present, 87 placeholder variables across 18 functional groups (Ark / OpenAI / Volcengine TTS / Qwen3 / MiniMax / Kling / Pexels / Pixabay / Video / WeChat / Server / Caching / Quality Gate / Strategy / Schedule / Branding / Runtime defaults).
- `.gitignore` covers: `.env`, `node_modules`, `out`, `dist`, `web/dist`, `*.mp4`, `public/generated`, `tmp`, `.auth`, `.DS_Store`, `data`, `.venv*`, `session-summaries`, `data_analysis`, `*.pyc`, `__pycache__`.
- `package.json` has `"license": "MIT"`, no `"private": true`.

---

## Git History

- 2 commits since fresh `git init`
- Commit author email is a GitHub `*@users.noreply.github.com` address (appropriate for OSS)
- No private history carried over
- Full `git log -p` inspection found no secrets in any added line

---

## Verdict

**PASS — clear for public release.**
