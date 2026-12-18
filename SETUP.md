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

Everyone gets their own PANTONE colour automatically, shown in **Team** and in the menu under their name.
Names appear in their own colour, and tasks and events in the colour of the person who created them.
There are 24 colours (`client/src/lib/colors.js`); after 24 people they start over.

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

It also works the other way:

- The events in your Google account (its main calendar) show in **Calendar**, only to people who connected that
  same account. They are read live and never stored. You can add, edit, move and delete them there, with guests,
  a Google Meet link and repeats.
- Several people can connect the same Google account. Each event made in this app remembers who made it, and the
  **Categories** checkboxes show only yours or everyone's. For events made in Google itself with a shared account,
  nobody can tell who made them, so they only show under "Events created by all".
- The calendar shows today and later. Older tasks stay in the task lists.
- If the person who gave a task changes the title or time of its event in Google, the task changes too, within
  a minute. Other edits to a task's event (guests, description) are overwritten the next time the task changes,
  and deleting the event does not delete the task.

The `localhost` addresses only work on the computer that runs the app. Before people can connect from other
computers, the app needs its own `https://` address: set `APP_URL` and `GOOGLE_REDIRECT_URI` to it, and add
the same redirect URI to the OAuth client. Google does not accept plain `http://` or an IP address there.

## 4. Follow-ups (optional)

The **Follow-ups** page shows who has not been followed up. It only reads: nothing is changed in the CRM or in Gmail.

**CRM** (admins only). Set `CRM_MCP_URL` in `.env` to the address of the CRM's read-only MCP server. The address
contains its access key, so treat it like a password. The page shows open proposals (not declined or disbursed),
planned calls, and mandates that end within 30 days. It is read again when the last copy is over a minute old.

**Gmail** (everyone, each person sees only their own):

1. In the same Google Cloud project as the calendar, enable the **Gmail API**.
2. On the OAuth consent screen, under data access, add the scope `https://www.googleapis.com/auth/gmail.readonly`.
   While the app is in "Testing", everyone who connects must be a test user, and connections end after 7 days.
   Google calls this scope "restricted": publishing the app for anyone outside your own Google Workspace needs its review.
3. The redirect URI stays the same. Open **Follow-ups** and choose **Connect Gmail**. It may be another account than
   the calendar's.

- *Missed messages*: the last mail is from them, more than 24 hours ago.
- *Missed follow-ups*: the last mail is from us, and nobody answered for 3 days.
- The subject of each mail is a link that opens the conversation in Gmail.
- One-time codes (OTP) and mail from job portals (Naukri and others), Google products and social networks never count.
  Neither does anything Gmail sorts under *Promotions*, *Social*, *Updates* or *Forums*, even from a client.
- Newsletters and mailing lists, no-reply senders, out-of-office mails and mail among the team do not count.
- The sender must be known: their address or company domain is in the CRM, or this mailbox has sent them mail before.
  Cold mail from strangers is hidden. Mail must be addressed *To* the team; a copy (*Cc*) does not count.
  An answer by a colleague counts if the mailbox got a copy. Company names come from the CRM's contacts.
- Only the last 14 days and the newest 2,000 conversations are used. Google limits reading, so one check reads up to
  120 new conversations. The rest follows by itself, a minute after each check; the first time can take half an hour.
  Mail stays in the server's memory and is never saved, so a restart of the server starts again.

**Analyse with AI** (admins only). Choose the model next to the button; `AI_DEFAULT` (`local` or
`openai`) sets which one is chosen at first. For OpenAI set `AI_KEY`; `AI_MODEL` is optional.
For a model on your own network (Ollama) set `AI_LOCAL_URL` and `AI_LOCAL_MODEL`; its data does not go to OpenAI.
Ollama silently drops text beyond its context length, so the app sends only the nearest entries that fit in
`AI_LOCAL_CONTEXT` (4096). To include more, raise `OLLAMA_CONTEXT_LENGTH` on the Ollama server and this value together.
The analysis runs only when someone
presses the button, at most 20 times an hour. It sends follow-ups with their comments and, if Gmail is connected, the
names, subjects and previews of waiting mail to the chosen model. The last result is kept until the server restarts.

## Chores

The **Chores** page shows a person's day: what to do today, what is pending and what is done. Everyone sees their own;
admins choose a name from the CRM's team list.
It joins four sources and changes nothing in them:

- **Tasks** of this app: added (given to anyone), completed, due today and late.
- **CRM**: follow-ups and calls due today or late, mandates ending, and updates: deals, calls, discussions and approvals saved in the
  period, by the time the CRM saved them. The CRM stores who *owns* a deal or call, not who typed the change, so an
  update counts for the owner. Deals on hold are left out of the pending list.
- Tasks and CRM follow-ups more than 2 weeks late are left out of the pending list and the AI summary.
- **Gmail** that an admin connected on the Follow-ups page, so connect the shared mailbox there, not a private one:
  each person sees the subject, sender and preview of mail in it that is theirs. With several admins, the mailbox connected
  first is used, but an admin who connected one sees their own. A mail belongs to
  whoever signed it (*Regards, Diya*) or is greeted (*Dear Diya*), otherwise to the address it was sent to or from; the
  newest mail that names someone decides. Green is replied, red is not answered. Mail without a name is under
  *No one named*. To find the names, the server reads the text of each mail; it is kept in memory only.

- **WhatsApp** of the team's shared number: set `WHATSAPP_MCP_URL` in `.env` to the address of its read-only MCP server.
  The address contains its access key, so treat it like a password. The last 14 days of up to 200 chats are read, and an
  open page updates every minute. Nothing can be sent, and messages stay in the server's memory.
  - *Pending*: the last message is theirs. "Ok", "Thank you", emojis and one-time codes do not count.
  - *Remind* (under *To do today*): the last message is ours, and nobody answered for 3 days.
  - *Done*: chats we answered in the period.
  - WhatsApp does not say which colleague wrote. A chat belongs to the team member named in its newest message that names
    one. Otherwise the company decides, found by the phone number in the CRM, the saved chat name or the messages: the
    chat goes to that company's owner in the CRM. Everything else is under *No one named*.
  - Admins see every chat, including private ones on that number. Others see the chats that belong to them.

The page lists what is pending and done in Gmail, WhatsApp and the CRM separately, and each entry names its
source. The AI summary names the source too.

**Write summary** lets AI say what is pending and what is not for the chosen person. It gets the numbers and a few company names, mail subjects and names of WhatsApp chats, but no chat messages. It uses the model in
`AI_DEFAULT`; only admins can choose another. It counts towards the 20 analyses an hour.

People are matched by email, then by name, so use the same name here and in the CRM.

## Who can do what

| | Receiver | Person who gave it | Admin | Others |
|---|---|---|---|---|
| See the task | yes | yes | yes | yes |
| Set On progress / Completed | yes | | | |
| Send a note to the giver | yes | | | |
| Read the task's notes | yes | yes | yes | |
| Edit, reassign, delete | | yes | yes | |

Everyone can create tasks and connect their own Google Calendar and Gmail. Only admins see the whole CRM, the AI analysis and other people's chores. Personal notes are visible only to their owner.

## The four layers (`server/src`)

| Layer | Folder | Job |
|---|---|---|
| 1. Presentation | `presentation/` | Routes, input checks, cookies, HTTP responses |
| 2. Business | `business/` | Rules, permissions, calendar sync |
| 3. Data access | `data/` | SQL queries and the Google, CRM and AI clients |
| 4. Database | `database/` | MySQL connection, transactions, schema |

`app.js` connects them.

## Tests

The tests **drop and recreate all `tm_` tables**, so point them at a separate, empty database:

```powershell
$env:TEST_DB_USER='user1'; $env:TEST_DB_PASSWORD='...'; $env:TEST_DB_NAME='tm_test'; npm test
```
