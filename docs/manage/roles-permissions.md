---
title: Give people access with roles
description: For administrators. Add people, create roles, assign them to content types, and look up what each permission allows.
type: how-to
---

# Give people access with roles

A role is a named set of permissions. A person gets access when you give them a role on a scope: one content type, or **All seeds (global)** for everything. Permissions from several roles add up.

Open **Settings**, then **Users & roles**. It has the sections **Users**, **Roles** and **Invitations**. The account created during setup has the **SuperAdmin** role, which holds every permission and cannot be changed or deleted.

<Shot name="users" alt="The Users section with each person's roles" />

## Invite someone

1. Under **Invitations**, click **Invite**.
2. Enter the email, the role and the scope, and click **Invite**.

The person receives a link that lasts 72 hours. The list shows **Pending**, **Accepted** or **Expired**. You can **Regenerate** a pending or expired invitation, or **Revoke** it. A new invitation to the same address replaces the previous one. If you are demoted or deactivated before the person accepts, the invitation no longer works.

Right after you invite or regenerate, the row offers **Copy invite link**, so you can send the link yourself. This is the only way to deliver it if email is not set up for your site, even though the Dashboard reports **Invitation emailed**.

<Shot name="invitations" alt="The Invitations section with their status" />

## Create an account yourself

Under **Users**, click **Create account** and enter the email, password and name. The new account has no role and can see nothing until you give it one.

## Give or remove a role

1. On the person's row, click **Manage roles**.
2. Choose a role and where it applies, then click **Add**. Remove a role with the button beside it.

A scope marked **Inactive scope** belongs to a deleted content type and grants nothing.

## Deactivate an account

Turn off the switch on the person's row. They are signed out and cannot sign in until you turn it on again. Accounts are not deleted, and you cannot deactivate your own.

## Create a role

1. Under **Roles**, click **Create role**.
2. Enter a name, pick the permissions and click **Save**.

Deleting a role removes it from everyone who has it.

<Shot name="roles" alt="The Roles section with their permissions" />

## Look up permissions

The permissions marked "All content" work only when the role is given on **All seeds (global)**.

| Permission | Allows | Scope |
| --- | --- | --- |
| **Read content** | See entries, export them, see the Trash. | Per content type |
| **Create content** | Create and import entries, use templates. | Per content type |
| **Update content** | Edit, publish and restore entries, change views and templates. | Per content type |
| **Delete content** | Move entries to the Trash and delete them for good. | Per content type |
| **Manage users** | Manage accounts, roles of people and invitations. On all content, also the **Site** settings and clearing shared notifications. | Per content type or all |
| **Manage roles** | Create, edit and delete roles. On all content, also manage dashboard pages and who sees them. | Per content type or all |
| **Manage dashboard layout** | Arrange the content of the home page. | All content |
| **Manage content types** | Create and change content types and entry form layouts. | All content |
| **Manage automations** | See and manage automations. | All content |
| **Read media** | Browse, download and choose library files. | All content |
| **Upload media** | Upload files, including import files. | All content |
| **Organize media** | Manage folders, move and rename files. | All content |
| **Delete own media** | Delete files you uploaded. | All content |
| **Delete any media** | Delete anyone's files. | All content |
| **View analytics** | See storage usage and system health. | All content |

Every signed-in person can manage their own account, whatever their roles.

A role given on **All seeds (global)** also covers content types created later.

## Automations

An automation runs on its own, so saving one needs more than **Manage automations**. The author also needs:

- **Read content** on its content type and on every other type it reads;
- **Update content** on its content type, for an **Edit field** action;
- **Create content** on the target type, for a **Create entry** action;
- **Manage content types**, if it reads a hidden or masked field.

See [Automations](/manage/automations).

## Understand the limits

- You can give only permissions you hold yourself, on the scope where you give them. Permissions you lack are greyed out.
- If you manage users on some content types only, you can manage a person only when you manage every content type they have access to. Accounts with no role are managed by people with **Manage users** on all content.
- The last active person who can manage users on all content cannot be deactivated or lose that permission, even by themselves.

## Related pages

- [Two-factor authentication](/manage/two-factor-authentication)
- [RBAC API reference](/reference/rbac-api), for developers
