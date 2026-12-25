# 1. Feature Definition and Core Value

Creating entries in BeechCMS always starts from a blank form. Content types that are used in recurring shapes (an article of a given kind that always carries the same tags, category and a publication date, a weekly report whose title always contains the current date) force the editor to retype the same values every time, and an AI agent working through MCP has to rediscover them on every call. The "New" button of every content view already has a dropdown with a "New template" item, but it is a placeholder that only shows a notification.

**Entry templates** are named sets of pre-filled values, owned by one content type (seed), shared by everyone who works on that seed. Choosing one from the dropdown next to "New" opens the standard entry dialog already filled in, and the editor adjusts and saves as for any entry. Values may be dynamic (today's date, the current moment, a date at an offset in days), so a template stays correct over time. Users with edit authority on the seed create and maintain templates through the same entry dialog; MCP agents can do everything a user can do with templates.

The value is editorial speed and consistency on large or multi-purpose content types. Entry templates are a working tool for the people who run BeechCMS. They are not something BeechCMS delivers to the websites it feeds.

Naming note: the Seed Builder already offers "seed templates" (person, event, article, contact), which are starting field lists for a new content type. They are a different, existing feature. This brief concerns entry templates only, and the two names must never be conflated in code, UI copy or documentation.

# 2. Domain Boundaries and Business Rules

**Entities involved**
- **Seed (content type):** owns its templates. Defines the fields, their types, classification (public, internal, confidential, restricted) and localization.
- **Entry:** the record created from a template. A template is never an entry and never appears in content listings, search, public reads or exports of entries.
- **Entry template:** a name, the owning seed, and a set of values keyed by field identity. Hard-deleted, no trash.
- **Dynamic expression:** a value written in the template grammar already used by automations, extended with the current date, the current moment and a day offset.
- **Entry dialog:** the existing entry editing surface, reused for filling a template and for authoring it (template mode).
- **Actor:** a dashboard user, or an MCP agent acting under the OAuth grant of a user. Both are subject to the same RBAC.
- **Privacy service:** the existing application-level encryption used for confidential fields.
- **Media and relation references:** values pointing to files or to other entries.

**Ironclad rules**
1. A template belongs to exactly one seed and is shared by everyone with access to that seed. There are no personal templates.
2. Template name: 1 to 80 characters, unique within the seed. At most 20 templates per seed. Templates are listed in creation order; no manual ordering, description or icon.
3. Using a template requires both read and create authority on the seed. Creating, editing, renaming and deleting templates requires update authority on the seed. No new RBAC permission is introduced. A role with create but without read cannot use templates; this is intentional.
4. Templates are runtime data stored in the database. They are not part of the seed definition and are not carried by schema export, plan or apply, so they do not travel between environments. They can be created on any seed, including seeds defined in code; the protection of code-owned seeds applies to schema mutation and must not block templates.
5. Values are bound to a field by its stable identity, not by its alias. Renaming a field never breaks a template. A value whose field no longer exists is discarded on read without error. A value that no longer fits the field's current type is not applied and is reported like any other invalid pre-filled value, without blocking the rest of the template.
6. A template may be partial. Required fields are not enforced when saving a template; they are enforced when the entry is actually created.
7. Field-type support: every type is allowed except fields classified as restricted (one-way hashed; a hash cannot be pre-filled). Confidential values are encrypted at rest with the same privacy service used for entries and are decrypted only when applied for an actor who holds read and create on the seed.
8. Media and relation values are accepted as typed. If the target is wrong or has disappeared, the error is raised at the moment of use by the normal validation, not when the template is saved.
9. Dynamic expressions: only the grammar already used by automations, extended with three things: the current date, the current moment and a date offset by a number of days. They are allowed in date fields (as the whole value) and in text fields (embedded in a string, including each locale of a localized text field). They are not allowed in rich text, JSON or repeater fields. The expression is checked when the template is saved, and resolved on the server at the moment of use, never at save time. The resolved value must be coerced to the field's type; an expression that cannot fit the field is refused at save time.
10. Surfaces: the dashboard and MCP only. There is no public API, no client SDK exposure and no public "create from template", now or later. Agent operations use the existing OAuth scopes for content, with no new scope, and RBAC remains the runtime authority.
11. Applying a template in the dashboard only pre-fills the dialog; an entry exists only after the user saves. Through MCP, using a template is an entry creation with optional overriding values and is fully validated, so required fields not covered by the template and the overrides make the request fail.
12. One place resolves dynamic values and applies permission filtering: the server. Dashboard and MCP receive already resolved values.
13. Deleting a template is permanent. Purging or removing a seed removes its templates.

# 3. Primary Requirements (User Stories)

* AS AN editor I WANT to choose a template from the dropdown next to "New" SO THAT the entry dialog opens already filled with the values that recur for that kind of content
* AS AN editor I WANT the "New" button itself to keep opening an empty entry SO THAT my current way of working does not change
* AS AN editor I WANT dynamic values such as today's date, the current moment or a date a number of days away SO THAT dates and titles produced from a template are always current
* AS A content manager (a user with update authority on the seed) I WANT to create a template through the entry dialog in template mode, with no required fields and a template name SO THAT I can define it without a separate tool
* AS A content manager I WANT to rename, edit and delete the templates of a seed from the same dropdown SO THAT templates stay accurate as the content type evolves
* AS A content manager I WANT to type an expression directly into a date field as well as use the date picker, and have it checked when I save the template SO THAT I can express relative dates and learn immediately when an expression is invalid
* AS A content manager I WANT expressions inside text values, such as a title that contains the current date, SO THAT recurring entries are named consistently
* AS AN AI agent working through MCP I WANT to list, create, edit and delete the templates of a seed SO THAT I can set up recurring content shapes on behalf of a user as part of my work
* AS AN AI agent working through MCP I WANT to create an entry from a template, optionally overriding some values, SO THAT I produce consistent entries without rediscovering the values
* AS A security-conscious administrator I WANT confidential values in templates to be encrypted at rest and usable only by people who can both read and create on the seed SO THAT templates never become a way around field protection
* AS A site developer I WANT templates to stay outside the seed definition, the schema export and every public API SO THAT what BeechCMS delivers to my website is unchanged

# 4. Secondary Requirements and Logical Constraints

**Error and edge cases**
- Saving a template with a name already used on the same seed is refused with a clear message; the same for the 21st template of a seed.
- A template whose values are all discarded (all fields removed or incompatible) is still valid and opens an empty dialog with a notice.
- A seed with no templates: the dropdown shows only the "New template" item for those who can create templates, and an explanatory empty state for those who cannot.
- A user who can create but not read does not see templates at all, and the MCP answers as if the feature were not available to them, consistently with the RBAC denial used elsewhere.
- A dynamic expression in an unsupported field type is refused at save time. An expression whose result does not fit the field (for example a day offset in a numeric field) is refused at save time. A syntax error is reported on the field that holds it, and nothing is saved.
- A literal "{{" that must appear in a text value needs an escape mechanism, which must be defined and documented together with the grammar extension.
- Date versus date-and-time fields: the current date and the current moment must resolve to the right precision for the field, and the rule must be explicit.
- Localized text fields: values and expressions are kept per locale; a locale no longer configured in the project is discarded on read.
- A media value pointing to a file that was deleted, or a relation pointing to a deleted entry, shows the normal field error in the dialog on use, and via MCP fails the creation with the usual validation error.
- Files referenced by a template count as references in the media usage view of the Media Library (#1108, #1109) and in the media purge of a seed, so a file used only by a template is not treated as orphaned.
- Concurrent edits of the same template by two users: last write wins, with the writer recorded; templates are small and rarely edited, so no merge is required.
- A template cannot be applied to a different seed; renaming or deleting the seed's fields never needs a template migration.
- Creating, updating and deleting a template must follow the project's activity logging convention (to confirm at architecture stage).

**Constraints to verify at architecture stage**
- Whether any encryption key rotation process exists for entries; if so it must cover templates, since confidential values are stored encrypted.
- The automations grammar currently reads data only (trigger entry fields, other seeds' rows) and always yields strings; the extension must reuse the same parser, keep the reserved words stable and add the type coercion layer without altering automation behavior.
- The dynamic-value resolver lives in the API application, not in the shared core; the placement of the template storage contract (repository interface in core, implementation in the API) must follow the pattern already used for saved views.
- Every new route must be registered as an agent operation and satisfy the existing parity test between routes and operations; MCP tool definitions and the integration prompt must describe templates.
- Existing view preferences are shared per seed and stored in the database, never in object storage; templates follow the same convention.
- The entry dialog already accepts initial values for creation (used by the Kanban view); the template mode must reuse it and must not fork it. The legacy full-page entry editor is being removed and must not be extended.
- Dashboard work must follow the design system contract and the existing dropdown, whose "New template" placeholder is replaced.
- The same-named existing "seed templates" feature must not be touched by this work, and the two must be clearly distinguished in names, translations and documentation.

# 5. Out of Scope (Discarded during sparring)

- Seed templates (field-list starters for new content types): they already exist; the earlier issues that proposed a registry, a CLI creation command, starter templates and a picker for them are replaced.
- Personal (per-user) templates.
- A default template per view or per seed, and templates applied automatically.
- Repeating templates that create entries on a schedule.
- Nested templates.
- A dedicated RBAC permission for templates (update authority is reused).
- "Save this entry as a template" from an existing entry.
- The "current user" dynamic value: there is no user field type and entries carry no author column; it would only fill a text field with a name or email.
- Dynamic expressions in rich text, JSON and repeater fields.
- Template description, icon, manual ordering, tags or categories.
- A trash or versioning for templates.
- Including templates in schema export, plan or apply, or in the seed definition.
- Any public API, client SDK method or public "create from template".
- Dynamic references to other entries (the data-reading part of the automations grammar), beyond what falls out of reusing the parser.
- Template storage in object storage (R2) or in the view preferences of a seed.
