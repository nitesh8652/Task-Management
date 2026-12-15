# Task Management: setup

React + Tailwind in the browser, Express + MySQL on the server. Needs Node 22+ and MySQL 8+.

## 1. Database

The database is on the MySQL server at `10.0.0.10` (`DB_HOST` in `.env`).

1. Run `server/src/database/setup.sql` as root **on that server**, for example in MySQL Workbench.
   It creates the `task_management` database and `user1`, or resets `user1`'s password if it exists.
2. Copy `ca.pem` (not `ca-key.pem`) from the folder shown as `ca_pem_folder` on the server into
   this project folder, and set `DB_SSL_CA=ca.pem` in `.env`. The app uses it to check that it is
   talking to your server before it sends the password.

The app creates its tables on first start. Their names all start with `tm_`.

## 2. Run

```
npm install
npm run dev
```

Open http://localhost:5173. The first visit asks you to create the admin account.
The admin then adds everyone else under **Team**.

On another computer, copy `.env.example` to `.env` and fill it in first.

To run the built version instead: set `APP_URL=http://localhost:4000` in `.env`, then
`npm run build` and `npm start`, and open http://localhost:4000.

## 3. Google Calendar (optional)

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project and enable the **Google Calendar API**.
2. Set up the OAuth consent screen. While it is in "Testing", add the Gmail of **everyone**
   who will connect as a test user. Google ends test connections after 7 days, so publish the app for lasting use.
3. Create an **OAuth client ID** of type *Web application* with this redirect URI:
   `http://localhost:4000/api/google/callback`
4. Put the client ID and secret in `.env` and restart.
5. Everyone then opens **Calendar > Google sync** and chooses **Connect Google Calendar** to connect their own account.

Each task is one event that ends at the due time:

- If the person who **gave** the task is connected, it is in their calendar and invites the person doing it.
  Google emails that person about every change.
- Otherwise, if the person **doing** it is connected, it goes straight into their own calendar.
- If neither is connected, there is no event until one of them connects.

Creating, editing, changing status, reassigning or deleting a task updates the event. If Google is
unreachable, changes wait in the `tm_calendar_sync` table and are retried.

The `localhost` addresses only work on the computer that runs the app. Before people can connect from other
computers, the app needs its own `https://` address: set `APP_URL` and `GOOGLE_REDIRECT_URI` to it, and add
the same redirect URI to the OAuth client. Google does not accept plain `http://` or an IP address there.

## Who can do what

| | Receiver | Person who gave it | Admin | Others |
|---|---|---|---|---|
| See the task | yes | yes | yes | yes |
| Set On progress / Completed | yes | | | |
| Send a note to the giver | yes | | | |
| Read the task's notes | yes | yes | yes | |
| Edit, reassign, delete | | yes | yes | |

Everyone can create tasks and connect their own Google Calendar. Personal notes are visible only to their owner.

## The four layers (`server/src`)

| Layer | Folder | Job |
|---|---|---|
| 1. Presentation | `presentation/` | Routes, input checks, cookies, HTTP responses |
| 2. Business | `business/` | Rules, permissions, calendar sync |
| 3. Data access | `data/` | SQL queries and the Google API client |
| 4. Database | `database/` | MySQL connection, transactions, schema |

`app.js` connects them.

## Tests

The tests **drop and recreate all `tm_` tables**, so point them at a separate, empty database:

```powershell
$env:TEST_DB_USER='user1'; $env:TEST_DB_PASSWORD='...'; $env:TEST_DB_NAME='tm_test'; npm test
```
