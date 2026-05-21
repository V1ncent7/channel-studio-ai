# Contributing to channel-studio-ai

Thank you for your interest in contributing. This document covers how to add a new content domain, code style requirements, the commit convention, and the PR checklist.

---

## Development Setup

```bash
git clone https://github.com/V1ncent7/channel-studio-ai.git
cd channel-studio-ai
./setup.sh          # installs deps, copies .env.example
# edit .env with your API keys
npm run ui          # launch the web studio at localhost:3210
npx tsc --noEmit    # verify types — must pass before any PR
npm test            # run the test suite
```

FFmpeg is required for rendering. `edge-tts` (`pip install edge-tts`) provides a free TTS fallback during development.

---

## Adding a New Domain (Content Vertical)

New verticals are the most common contribution. Each domain is a self-contained module under `src/domains/<id>/`.

**Step 1.** Create `src/domains/<new-id>/` with these 7 files (copy an existing domain as a template):

| File | Purpose |
|------|---------|
| `audience-signal.ts` | Speech pace, max subtitle chars, font size, pause duration |
| `hook-dictionary.ts` | Time / object / subject vocabulary + hook skeletons |
| `content-presets.ts` | `AudienceContentPreset` list |
| `topic-templates.ts` | Risk-labelled topic templates (safe / medium / blocked) |
| `cta-palette.ts` | CTA strategies keyed on cohort |
| `compliance-profile.ts` | Platform content rules for this vertical |
| `asset-style.ts` | Color palette, visual subjects, forbidden visuals |

Plus `index.ts` that calls `registerDomain()` with the assembled `DomainProfile`.

**Step 2.** Register it in the bootstrap file:

```typescript
// src/domains/bootstrap.ts
import "./<new-id>";
```

**Step 3.** Add a regression entry to the cross-domain smoke test:

```typescript
// src/domains/__tests__/cross-domain.test.ts
// Add your domain ID to the parameterised test cases.
```

**Step 4.** Run `npx vitest run src/domains/__tests__` — all tests must pass.

**Important rules:**
- Do NOT hardcode domain-specific vocabulary into `lib/hook-variants.ts`, `lib/cta-strategies.ts`, or `lib/compliance/engine.ts`. All domain logic flows through the `DomainProfile` interface.
- Compliance profile keys are kebab-case strings. Use the same casing convention as existing profiles.
- All user-facing strings in your domain (topic labels, hook text, CTA copy) must be in Simplified Chinese (简体中文).

---

## Code Style

- **TypeScript strict mode.** All source files live under `src/`. `npx tsc --noEmit` must pass.
- **Straight ASCII quotes only** — `'` and `"` in all `.ts`, `.tsx`, `.js`, `.html`, and config files. Never curly/smart quotes. HTML files are especially prone to this — check after editing.
- **Simplified Chinese (简体中文)** for all user-facing strings: topic labels, CTA copy, error messages shown in the UI.
- **kebab-case IDs** for domain IDs, template slugs, voice preset IDs, and enum values (e.g., `"family-cooking"`, `"health_habit_explainer"`).
- **Provider strategy pattern** — add new LLM / TTS / image / video providers without modifying callers. Follow the existing abstraction in `lib/tts-engine.ts` and `lib/assets.ts`.
- Functions under 50 lines; files under 800 lines. Extract to helpers when approaching the limit.
- No mutation of shared state — return new objects.

---

## Commit Message Convention

This project uses [Conventional Commits](https://www.conventionalcommits.org/):

```
<type>(<scope>): <short description>

<optional body>
```

**Types:** `feat`, `fix`, `refactor`, `docs`, `test`, `chore`, `perf`, `ci`

**Scope examples:** `domain/anti-scam`, `lib/tts-engine`, `web/ui`, `scripts/produce`

Examples:

```
feat(domain/family-cooking): add seasonal-menu topic template
fix(lib/tts-engine): use space after Bearer in Volcengine auth header
docs(README): add bilingual quickstart section
test(domains): add cross-domain smoke test for new mobile-tutor templates
```

---

## Pull Request Checklist

Before opening a PR:

- [ ] `npx tsc --noEmit` passes with zero errors
- [ ] `npm test` passes (all vitest tests green)
- [ ] No `.env` file committed (only `.env.example` belongs in the repo)
- [ ] No real personal data, WeChat IDs, or private API keys in any file
- [ ] New domain: `src/domains/__tests__/cross-domain.test.ts` has a regression entry
- [ ] No curly/smart quotes introduced in any file
- [ ] User-facing strings are in Simplified Chinese
- [ ] PR description explains the motivation and any API-level changes

---

## Reporting Issues

Please use the GitHub Issue templates:

- **Bug report** — include your Node version, OS, FFmpeg version, domain ID, providers configured, and full error output
- **Feature request** — include motivation, proposed API sketch, and alternatives considered

---

## Using Claude Code

This project includes a `CLAUDE.md` with full architecture context. Running `claude` in the project root gives you an AI assistant that already understands the domain system, provider abstractions, API quirks, and code conventions.
