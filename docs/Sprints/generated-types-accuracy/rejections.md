# Rejections

## 2026-12-28 — generated-types-accuracy.md

**The plan states that public edit ignores `null`. It does not: `null` clears the field.**

- Section 2 and T2 ("No `null` in any top-level input type: add refuses it and edit ignores it") rest on `removeNullishFields` in `apps/api/src/public/handlers/public-edit.ts`, which removes only `undefined`. The handler validates with `allowNull: true`.
- Runtime, real D1: `PUT /api/v1/public/blog/edit/:id` with `{ "data": { "body": null } }` answered `200`, and the row holds `body = NULL`.
- `docs/reference/public-api.md` ("Edit an entry") already says `null` clears.
- As built, a generated `_Update` type refuses this call, and `generated-types.test.ts` pins the refusal with a comment that is false.

**To re-plan:** say which `_Update` properties accept `null` (top-level fields, and each locale of a localized value: `docs/reference/client-sdk.md` documents `{ fr: null }`), check what the API does with `null` on a `requiredOnCreate` or `requiredOnUpdate` field (not verified in review), and correct the test case and its comment. Out of scope stays as is: `public-edit.ts` needs no change.

Also worth amending: the `client-sdk.md` sentence on hand-written row types (finding 3 of the review report).
