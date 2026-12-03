# Contributing

Adding a new check?

1. Read [`AGENTS.md`](./AGENTS.md) for the check contract.
2. Create `packages/checks/src/your-check.ts` exporting a `Check`, with fixture tests.
3. Register it in `packages/checks/src/index.ts`.
4. Add it to `docs/CHECKS.md` and to the website's `/methodology` page with its source.
5. Open a PR with a sample passing + failing response in the description.
