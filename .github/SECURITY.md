<img width="1516" height="527" alt="Frame 11" src="https://github.com/user-attachments/assets/bed2d4bc-c807-4a05-9ab3-8a2399fd0875" />


# Security Policy

BeechCMS runs a **Coordinated Vulnerability Disclosure (CVD)** process: you report privately, we fix, and we publish together.

> [!NOTE]
>
> **BeechCMS is in Beta.** It has had an internal security review, not an independent penetration test, and it comes without warranty. There is no bug bounty: reports are credited, not paid.

## Supported Versions

Security fixes go only into the latest published release of the `@beechcms/*` packages on npm. Older versions get no backports; once a fix is out, the vulnerable versions are deprecated on npm.

| Version | Supported |
|---|---|
| Latest release | ✅ |
| Older releases, including previews | ❌ |

---

## Reporting a Vulnerability

**Do not open a public issue, pull request or discussion for a vulnerability.** Report it privately, either way:

1. **[Report a vulnerability](https://github.com/fdemusso/BeechCMS/security/advisories/new)** on GitHub (preferred): the report, the discussion and the advisory stay in one private thread.
2. Email **[demusso1617@gmail.com](mailto:demusso1617@gmail.com)**.

Please include:

- What the vulnerability is and what an attacker gains
- The affected package and version, or the commit SHA
- The affected component and the preconditions (account, permissions, configuration)
- Steps to reproduce, and a proof of concept if you have one

---

## What to Expect

| Step | When |
|---|---|
| Acknowledgement of your report | within 48 hours |
| Assessment: accepted or not, with severity | within 7 days |
| Fix released | as soon as possible, by severity; we aim for 90 days at most |
| Advisory published | once the fixed version is on npm |

1. **Triage.** We reproduce the report and score it with CVSS 3.1. If we do not accept it, we say why.
2. **Fix.** We tell you the target release and keep you updated. You can check the fix before it is published.
3. **Disclosure.** We publish a [GitHub security advisory](https://github.com/fdemusso/BeechCMS/security/advisories) with the affected and fixed versions, and request a CVE when the issue warrants one. You are credited unless you prefer to stay anonymous.

Please keep the details private until the advisory is published. If 90 days pass without a fix, talk to us before disclosing so we can agree on a date. If a vulnerability is being exploited, we may publish a warning with mitigations before the fix.

---

## Safe Harbor

We will not take legal action against research that follows this policy and is done in good faith: test only installations you own or have permission to test, do not read, change or keep other people's data, do not degrade a running service, and stop and report as soon as you find personal data or credentials.

---

## Scope

In scope, in the latest release of any `@beechcms/*` package:

- Authentication, sessions, two-factor, password reset, first-run setup and OAuth
- Authorization: roles and permissions, content type and field access, agent approvals
- The public API: submissions, anti-bot checks, rate limits, idempotency
- Media access and uploads
- Automations, webhooks and outgoing email
- Injection, unsafe D1 queries, cross-site scripting in the dashboard
- Exposure of secrets or personal data in responses, logs or notifications
- The CLI, the MCP server and the client libraries
- Dependency vulnerabilities with a clear attack vector against BeechCMS users

Out of scope:

- Vulnerabilities in Cloudflare or other third-party services
- Attacks that need physical access to the deployment or a compromised operator account
- Denial of service by sheer traffic volume
- Theoretical issues without a practical attack scenario
- Missing security headers or misconfiguration in your own deployment
- Gaps already listed in the [Threat Map](https://github.com/fdemusso/BeechCMS/blob/master/docs/reference/threat-map.md)

---

## Past Advisories

Published advisories are listed in the [Security tab](https://github.com/fdemusso/BeechCMS/security/advisories).
