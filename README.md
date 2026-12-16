# ConversationAI
[![Verify](https://github.com/oykukaya0/ConversationAI/actions/workflows/ci.yml/badge.svg)](https://github.com/oykukaya0/ConversationAI/actions/workflows/ci.yml)
[Live support desk](https://oyku-portfolio.vercel.app/conversation/) · [Portfolio](https://oyku-portfolio.vercel.app/) · [API status](https://oyku-portfolio.vercel.app/api/info)

A Turkish customer support workspace built with Angular 20, TypeScript and ASP.NET Core. Explore a 14-day sample, inspect why a message was classified as negative and assign the ticket to a representative.

## Try it in a minute

1. Click **Olumsuz** in the sentiment chart. Open **Çift ödeme** and inspect the words used in the prediction.
2. Select **Deniz** and resolve the ticket. Check **İşlem geçmişi** for both changes.
3. Switch to **Temsilci** to see the restricted workflow. **Yönetici** can delete a ticket or restore the sample. Export filtered rows via **CSV indir**.

| Capability | Agent | Team lead | Admin |
|---|:---:|:---:|:---:|
| Create, search, close and reopen | ✓ | ✓ | ✓ |
| Assign a representative | | ✓ | ✓ |
| Delete tickets | | | ✓ |

## Architecture

~~~mermaid
flowchart LR
    Angular -->|HTTP + JWT cookie| API[ASP.NET Core]
    API -->|Team mode| SQL[(PostgreSQL or SQLite)]
    API -->|Team updates| Hub[SignalR]
    Hub --> Angular
    API -->|Public sandbox| Cookie[Signed board cookie]
~~~

- [Angular signals](dashboard/main.ts) derive metrics, charts and paginated results from a single filtered view. [Model code](dashboard/model.ts) handles Turkish casing, a small Naive Bayes classifier and spreadsheet-safe CSV. The vocabulary is illustrative and has no measured accuracy on customer traffic.
- [Minimal API](dashboard/Server/Program.cs) checks roles server-side, signs JWTs in HttpOnly cookies and rejects stale edits with HTTP 409. [SQL store](dashboard/Server/Workspace.cs) uses parameterized queries and an atomic revision check on one shared board. The 15 most recent actions are kept.
- **Public demo** runs the self-contained Linux ASP.NET Core release through a [Vercel adapter](api/desk.js). The build verifies the archive checksum. Each visitor can switch roles freely. Changes are stored in a signed, unencrypted browser cookie for up to eight hours or until redeployment. Use fictional examples only. Five additional tickets fit the demo limit. New tickets use a simulated date and are excluded from rating and response averages.
- **Team mode** enables registration, password hashing, login, SignalR notifications and Swagger. SQLite is the local default. Compose uses PostgreSQL with a named volume. This is a single-team teaching project with open agent registration. Keep it on a trusted local network. Use synthetic data.

## Run locally

Use Node 24 and the .NET 9 SDK.

~~~sh
cd dashboard
npm ci
npm test
npm run build
dotnet test Tests
dotnet run --project Server --no-launch-profile --urls http://localhost:5193
~~~

Visit [the desk](http://localhost:5193/conversation/index.html) or [Swagger](http://localhost:5193/swagger). Register a lowercase username of 3–32 letters, digits or underscores with a 12–128 character password. Set DESK_ADMIN and DESK_MANAGER before first launch to seed admin and manager accounts. A restart invalidates sessions unless DESK_KEY is configured with a private base64-encoded 32-byte random key.

## Docker Compose

Create a private .env in the repository root with DB_PASSWORD, DESK_ADMIN and DESK_MANAGER. Use unique random alphanumeric values of at least 16 characters each. Run `docker compose up --build`, then open [localhost:8080](http://localhost:8080/conversation/index.html). The admin and manager passwords are applied only when each account is first created.

## Verification

[CI workflow](.github/workflows/ci.yml) runs Node tests, Angular AOT compilation, [xUnit API tests](dashboard/Tests/ApiTests.cs) against SQLite and PostgreSQL, and the Docker build. Tests exercise authorization failures, ticket creation, assignment, stale writes, deletion, registration, login and persistence across restarts.

The public deployment is hosted by [oyku-portfolio](https://github.com/oykukaya0/oyku-portfolio). Backend updates require a fresh Linux x64 release with data.json, a matching SHA-256 in publish.cjs and a portfolio deployment.
