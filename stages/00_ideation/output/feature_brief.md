# 1. Feature Definition and Core Value

Source: issue #973, reduced and decided with the owner on 2026-12-25.

An agent can already build the dashboard home from a script, but it cannot tell whether what it built is right. The server stores any widget type and any widget option and answers success. The home then hides the mistake: a badly configured number widget silently shows a default number. The agent also has no way to learn which widgets exist and what options they take. A wrong home therefore looks like a finished one, to the agent and to the person who asked for it.

The feature makes the home reliable to build: the available widgets can be discovered, a mistake is refused at save time with its exact position and reason, and a broken widget is shown as broken. It also adds filters to the table and number widgets, because the case that opened the issue ("products under minimum stock") cannot be expressed today by a person or by an agent.

# 2. Domain Boundaries and Business Rules

Entities:

- **Widget contract**: the list of built-in widget types and the valid options of each one. Today it lives only in the dashboard. It moves to the shared core and becomes the single source of truth.
- **Dashboard layout**: the saved home, made of pages, sections and widget instances. The server owns saving and validation.
- **Widget catalog**: the readable form of the widget contract, offered to agents.
- **Widget filter**: a condition on the entries of the content type a widget reads.
- **Custom widget**: a widget added by the project. Its type is not in the contract and the server does not know its options.

Rules:

1. There is one definition of each built-in widget. The home, the layout editor, the save validation and the catalog all read it. No second copy is kept in step by hand.
2. A save that contains a built-in widget with invalid options, or a type that claims to be built-in and does not exist, is refused as a whole. Nothing is stored. The answer names every offending widget, the option and the reason. A mistyped built-in type gets a suggestion when a close one exists.
3. A custom widget is never refused for its type or options. The save succeeds and the answer carries a warning that the server could not check it.
4. An invalid widget is never replaced by a default. If a stored widget is invalid, the home shows an error in its place and the other widgets keep working.
5. A filter is applied or refused, never ignored. This covers an unknown operator, an unknown field, a field the caller may not filter on, and a value that does not fit the field.
6. Filters follow the permissions that already protect a widget's data. A field-to-field comparison needs permission on both fields.
7. The six disabled widget types (activity feed, AI insights, media gallery, system health, site status, storage) stay disabled. The catalog does not offer them.
8. Feature slices do not import from each other. Whatever the filter interface of the content lists shares with the widgets moves to a shared place.
9. Fields are identified in storage the way the rest of the product does it, so renaming a field does not break a saved widget where that already holds today.

# 3. Primary Requirements (User Stories)

* AS AN agent building a home I WANT to list the available widgets with their options SO THAT I configure them correctly without reading the source code
* AS AN agent building a home I WANT a wrong widget to be refused with its position, option and reason SO THAT I can correct it at once instead of reporting a broken home as done
* AS AN agent building a home I WANT to know before the first call that saving needs the current version of the layout SO THAT I do not discover it from a failure
* AS A dashboard user I WANT a badly configured widget to say so in its place SO THAT I never read an invented number as a real one
* AS A dashboard editor I WANT to filter the entries of a table widget SO THAT the home shows the entries that need attention, such as products under minimum stock
* AS A dashboard editor I WANT to apply the same filters to a number widget SO THAT the home can say "12 products under minimum stock" above the table that lists them
* AS A dashboard editor I WANT to compare a date with a day relative to today SO THAT "expires within 7 days" stays true every day without editing the widget
* AS A dashboard editor I WANT to compare a field with another field of the same entry SO THAT each product is checked against its own minimum

# 4. Secondary Requirements and Logical Constraints

Filters:

- A filter compares a field with one of three things: a fixed value, a date relative to today, or another field of the same entry.
- "Less than or equal" and "greater than or equal" are required. They do not exist for widgets today, and the minimum-stock case needs them.
- Several filters on one widget must all hold.
- Relative dates reuse the date expressions that entry templates already have, with the same meaning of "today". They are resolved when the widget reads its data, never when the layout is saved.
- A relative date is accepted only on a date field. A field-to-field comparison is accepted only between fields of comparable kinds.
- An entry in which either compared field is empty does not match.
- The table and the number, given the same filters, must agree on the count.
- In a number widget the filters apply to every calculation it offers. The existing "count where" and "percentage of" calculations keep working. With filters, a percentage is computed within the filtered entries.
- The filter interface looks and behaves like the filters of the content lists. The two new kinds of comparison must be understandable without documentation. This is the part of the interface the owner wants to follow through screenshots.
- A filter on a field that was later deleted makes the widget invalid: it shows the error, it does not show unfiltered data.

Saving and existing homes:

- All problems of a layout are reported in one answer, not one at a time.
- A stored home that already contains an invalid built-in widget still opens. It cannot be saved again until that widget is corrected or removed, and the message says which one it is.
- A stored home that contains a disabled widget type can still be saved.
- The layouts the product creates by itself (the default home, the setup presets) must pass the new validation.
- There is no compatibility layer for old invalid options: the product is before 1.0.

Agents:

- The catalog is generated from the widget contract, so it cannot drift from it.
- The operation search used by agents shows that an operation needs the current version of the layout.
- The agent instructions get a section on building a home: read the catalog, read the current layout, save with its version, correct what is refused.

Interface: every new text exists in the five languages, and the interface follows the design system contract.

# 5. Out of Scope (Discarded during sparring)

- Filters in charts and in any widget other than table and number.
- A home for each user. There is still one shared home, with pages visible by role.
- A call that validates a layout without saving it. A refused save that explains itself makes it unnecessary.
- Changing who may save the first layout. It still needs role management permission.
- An optional date field for the time window of number widgets. A relative date filter covers the need.
- Enabling, repairing or redesigning the six disabled widgets.
- Filters joined by "or", and nested groups of filters.
- Comparison with a field of a related entry, and arithmetic between fields.
- Letting a project declare the options of its custom widgets to the server.
- New filter kinds in the content lists. They keep their present behaviour.
