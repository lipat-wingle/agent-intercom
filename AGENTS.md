# AGENTS.md

## Language

- Write all text produced in this repository in English unless another language is specified. This includes documents, code comments, commit messages, pull request descriptions, and issues.
- Where a language is specified, follow it.
- Replies in conversation with the user are out of scope.

## AI-facing documents

Applies to `AGENTS.md`, `CLAUDE.md`, `skills/**/*.md`, and other files written for AI agents.

- Write only rules and instructions. Exclude background, rationale, and decoration.
- Do not duplicate information that exists elsewhere (code, configuration, other documents). Reference the source instead of restating it.
- State each rule in exactly one place. Do not restate a rule across multiple documents or sections.

## Verification

- Before committing, run only checks that the pre-commit hook does not run: `npm run typecheck`, and `npm test` after changing `src/`.
