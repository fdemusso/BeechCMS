---
title: Manage your account and preferences
description: Change your profile, email, password, sessions, notifications, appearance and language, and use the command palette.
type: how-to
---

# Manage your account and preferences

Click **Settings** at the bottom of the sidebar. The search box at the top of the dialog finds a setting by name.

## Change your profile

In **My account**, under **Profile**:

- Click the picture to upload a photo. The trash button on it removes a photo you uploaded.
- Edit **Name** or **Last name**, then click **Save changes**.

<Shot name="account-profile" alt="The My account page with the profile fields" />

## Change your email

You sign in with this email, so the new one counts only after you confirm it.

1. Under **Change email**, enter the address in **New email** and click **Send confirmation link**. Confirm with your password, and with a code if two-factor authentication is on.
2. Open the link in the message sent to the new address. If you are asked to sign in, use your current email.
3. Click **Confirm email**. Your other sessions are signed out.

The link works for one hour and only for your account. Until you use it, the section shows the address that is waiting, and **Cancel request** drops it. Sending a new link, changing your password or resetting it makes the link stop working.

Your current address gets a message when the change is requested and another when it is done. If you did not ask for it, reset your password and tell your administrator.

If nothing arrives at the new address, check its spelling and the spam folder. The Dashboard does not say when an address already belongs to another account, and no link is sent to it.

On a site without an email service, the section is turned off. Whoever runs the site has to [configure email](/build/configure-email) first.

## Change your password

Under **Password**, enter your **Current password**, then the new one in **New password** and **Confirm password**, and click **Update password**. With two-factor authentication on, you are also asked for a code. Your other sessions are signed out.

If your site can send email, you get a message each time your password or two-factor authentication changes, and when sign-in is paused after too many wrong attempts. If you did not make the change, use the link in the message to reset your password, and tell your administrator.

To turn two-factor authentication on or off, see [Two-factor authentication](/manage/two-factor-authentication).

## Review your sessions and activity

**Active sessions** lists where your account is signed in. To sign one out, click its trash button and confirm with **Revoke**.

<Shot name="sessions" alt="The list of active sessions" />

**Recent activity** lists the latest actions made with your account. If you see one you do not recognize, change your password and tell your administrator.

## Choose your notifications

In **Notifications**, turn each event on or off: **New content**, **Content modified**, **Content deleted** and **Media uploaded**. The change is saved at once.

To read notifications, click **Notifications** in the sidebar. **All** and **New** switch the list, clicking a new notification marks it as read, and right-clicking offers **Mark as read** or **Mark as unread**. **Mark all as read** and **Delete** act on the shared list and work only for people who [manage users](/manage/roles-permissions) on all content.

## Change appearance and language

- **Appearance**, **Theme**: **Light**, **Dark** or **System**.
- **Appearance**, **Contents per page**: 10, 20, 50 or 100 rows in lists. It applies the next time a list loads and is kept in this browser.
- **Language**: the language of the Dashboard itself, and of the emails about your account. It does not translate your content.

## Use the command palette

Press `Ctrl+K` (`Cmd+K` on a Mac) to search entries and jump to pages and actions.

| Keys | Action |
| --- | --- |
| `Ctrl+K` | Open or close the palette |
| `Alt+N` | Create content |
| `Ctrl+B` | Show or hide the sidebar |
| `Ctrl+Shift+L` | Switch between light and dark |

On a Mac, use `Cmd` instead of `Ctrl`. In the palette, choose **Keyboard shortcuts** to see all of them, including the characters that search only commands, calculate or write a quick note.

## Related pages

- [Create and edit entries](/manage/content-editor#sign-in)
