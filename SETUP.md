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
The admin then adds everyone else under **Team**. The bin there deletes a person for good: they cannot log in, leave all
lists, and their email can be used again. Their tasks stay, under their name. The CRM's own team list does not change.
An email is optional when adding people. Without one, a person logs in with their name and gets no calendar invitations.

Everyone gets their own PANTONE colour automatically, shown in **Team** and in the menu under their name.
Names appear in their own colour, and tasks and events in the colour of the person who created them.
There are 24 colours (`client/src/lib/colors.js`); after 24 people they start over.

**Login with the CRM.** Team members in the CRM (table `teammembers` in `erdatabase`, on the same MySQL server) log in with their
CRM email and password. The first login creates their account here, as employee; make someone admin under **Team**. Nothing is
written to the CRM and its passwords are not copied, so a new password there counts here at the next login. Accounts made under
**Team** keep their own password too. If someone already has an account with another email, set their CRM email under **Team**
*before* they log in with it, or they get a second account. To shut someone out, deactivate them under **Team**: after only a
delete, their CRM login would create a new account. `CRM_DB_NAME` names another database; empty turns this login off.

**Clients** shows each person the borrowers and lenders whose owner in the CRM they are, with the deals that are open and have a
follow-up date. The email of the account decides who that is. Admins see everyone's. It needs `CRM_MCP_URL` (section 4).

On another computer, copy `.env.example` to `.env` and fill it in first.

**Development and production.** The command decides which addresses are read from `.env`. Each computer needs only its own:

| Command | Uses | Address |
|---|---|---|
| `npm run dev` | `APP_URL_DEV`, `GOOGLE_REDIRECT_URI_DEV` | http://localhost:5173 |
| `npm run build`, then `npm start` | `APP_URL_PROD`, `GOOGLE_REDIRECT_URI_PROD` | the server's Tailscale address (`https://`) |

Without the `_DEV` or `_PROD` line, plain `APP_URL` and `GOOGLE_REDIRECT_URI` are used. `.env` is not in git, so each
computer needs its own. On the server, Tailscale passes `https://` on to `PORT`, so `HOST` stays `127.0.0.1`.

**Install it from the browser.** **Install app**, in the menu and on the login page, puts the website on the computer or phone
as an app with its own icon and window. Chrome and Edge open their install dialog; other browsers show how to do it. Browsers
allow it only on `https://` or `localhost`. The app needs the server, so it does not work offline, and it is always the
current version. The Android app in section 5 is separate.

## 3. Google Calendar (optional)

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project and enable the **Google Calendar API**.
2. Set up the OAuth consent screen. While it is in "Testing", add the Gmail of **everyone**
   who will connect as a test user. Google ends test connections after 7 days, so publish the app for lasting use.
3. Create an **OAuth client ID** of type *Web application* with this redirect URI:
   `http://localhost:4000/api/google/callback`, and for production the one in `GOOGLE_REDIRECT_URI_PROD`
4. Put the client ID and secret in `.env` and restart.
5. Everyone then opens **Connections** and chooses **Connect Calendar and Gmail**: one sign-in for both. Gmail needs section 4
   first. To use two accounts, or only one of them, use the buttons next to each. An expired sign-in shows there in red.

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
computers, the app needs its own `https://` address: set `APP_URL_PROD` and `GOOGLE_REDIRECT_URI_PROD` to it, and add
the same redirect URI to the OAuth client. Google does not accept plain `http://` or an IP address there.

## 4. Follow-ups (optional)

The **Follow-ups** page shows who has not been followed up. It only reads: nothing is changed in the CRM or in Gmail.

**CRM** (admins only). Set `CRM_MCP_URL` in `.env` to the address of the CRM's read-only MCP server. The address
contains its access key, so treat it like a password. The page shows open proposals (not declined or disbursed),
planned calls, and mandates that end within 30 days. It is read when someone opens or refreshes
the page and the last copy is over a minute old (team names and contacts: an hour), not continuously.

**Gmail** (everyone, each person sees only their own):

1. In the same Google Cloud project as the calendar, enable the **Gmail API**.
2. On the OAuth consent screen, under data access, add the scope `https://www.googleapis.com/auth/gmail.readonly`.
   While the app is in "Testing", everyone who connects must be a test user, and connections end after 7 days.
   Google calls this scope "restricted": publishing the app for anyone outside your own Google Workspace needs its review.
3. The redirect URI stays the same. Connect under **Connections**. It may be another account than the calendar's.

- *Missed messages*: the last mail is from them, more than 24 hours ago.
- *Missed follow-ups*: the last mail is from us, and nobody answered for 3 days.
- Refused deals are left out, on the Chores page too: the newest mail from them says no ("not interested", "we will pass",
  "the proposal is rejected"), or we wrote so after it. A new mail from them without a refusal brings the conversation
  back. Phrases are checked first (`server/src/business/declineDetector.js`; add missing ones there). Doubtful sentences
  with "if", "but" or a question mark do not count. If a local model is set up (`AI_LOCAL_URL`), it reads the text of the
  other open mails in the background, one by one after each check. Mail text for this never goes to OpenAI.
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

## 5. Android app (optional)

`mobile/` is an app for Android phones (React Native, Expo). It uses the same server, accounts and rules as the website and has
**My tasks**, **All tasks**, **Chores**, **Inbox** and **My notes**. Everything else, and connecting Google, is on the website.

A phone stays logged in for 30 days. A new password or a deactivated account logs it out at once.

**Address of the server.** The app needs one that phones can reach, with `https://`; `localhost` does not work. Copy
`mobile/.env.example` to `mobile/.env` and put it in `EXPO_PUBLIC_SERVER_URL`. It is built into the app, so a new address needs a
new build. Use the same address for `APP_URL_PROD` and, if Google is connected, `GOOGLE_REDIRECT_URI_PROD` (section 3).

**Build the APK.** Needs Android Studio. Android's build tools have trouble with the space in this folder's name and with long
paths, so build from a git clone with a short path, for example `C:\dev\tm`. Commit first; copy `mobile/.env` there too.
The paths are still too long for the `ninja` in the Android SDK, so get a newer one with Python (once). Windows must allow long
paths (`LongPathsEnabled`), which it already does on the computer this was built on.

```powershell
$env:JAVA_HOME='C:\Program Files\Android\Android Studio\jbr'; $env:ANDROID_HOME="$env:LOCALAPPDATA\Android\Sdk"
pip install --target C:\dev\ninja ninja
$env:NINJA_PATH='C:\dev\ninja\bin\ninja.exe'
cd C:\dev\tm\mobile
npm ci
npx expo prebuild --platform android --clean
cd android
.\gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
```

`arm64-v8a` is what practically all phones of recent years use. The app is then
`mobile\android\app\build\outputs\apk\release\app-release.apk`. It is signed with a public test key: fine for
trying it out, not for giving it to the team. For that, make your own key and keep a copy of it, because
phones accept updates only with the same key. Expo's cloud build (`npx eas-cli@latest build -p android`) makes and keeps one for you,
but uploads the source code to Expo.

**Notifications.** Without this the app works, but phones are not told about new tasks and notes.

1. Create a free account on [expo.dev](https://expo.dev). In `mobile/` run `npx eas-cli@latest init`, which adds the project's id to `app.json`.
2. In the [Firebase Console](https://console.firebase.google.com), create a project and add an Android app with the package name
   `com.expressrupya.tasks`. Save its `google-services.json` in `mobile/` and add
   `"googleServicesFile": "./google-services.json"` under `android` in `app.json`.
3. In Firebase, under **Project settings > Service accounts**, generate a private key. Upload it on expo.dev under the project's
   **Credentials**, for Android, as *FCM V1 service account key*. This file is secret: do not keep it in this folder.
4. Build the app again.

Notifications pass through Expo and Google, so they only say that there is a new task or note, never its title or a name.

## Chores

The **Chores** page shows what is pending for a person. Everyone sees their own;
admins choose a name from the CRM's team list.
**Hide members** lets an admin leave names out of that list. It is remembered per admin in the browser and hides no work
from anyone else.
**Refresh CRM data** reads the CRM again at once; **Refresh** may reuse a copy that is up to a minute old.
The page joins three sources and never changes the CRM or Gmail:

- **Tasks** of this app: due today and late.
- **CRM**: follow-ups and calls due today or late, and mandates ending, for the owner named in the CRM. Deals on hold
  are left out of the pending list.
- Tasks and CRM follow-ups more than 2 weeks late are left out of the pending list and the AI summary.
- **Gmail** that an admin connected under **Connections**, so connect the shared mailbox there, not a private one:
  each person sees the subject, sender and preview of mail in it that is theirs. With several admins, the mailbox connected
  first is used, but an admin who connected one sees their own. A mail belongs to
  whoever signed it (*Regards, Diya*) or is greeted (*Dear Diya*), otherwise to the address it was sent to or from; the
  newest mail that names someone decides. Mail without a name is under
  *No one named*. To find the names, the server reads the text of each mail; it is kept in memory only.

**Mark as completed** moves an entry to **Completed** at the bottom, where it stays for 45 days; **Reopen** undoes it.
For a task it changes the task's status, so only the person doing it can. A CRM entry is marked in this app only: the CRM
and the Follow-ups page still show it until someone updates the CRM, and a new follow-up date there makes it pending again.
**Add comment** works on every entry. Comments are saved in this app and seen by that person and admins.

The page lists what is pending in the CRM and in tasks. Unanswered mail is only in the AI summary, so it shows after someone
presses **Write summary**.

**WhatsApp** (optional). Set `WHATSAPP_MCP_URL` to the address of its read-only MCP server, which contains its key, and set up
the local model. **Write summary** then first collects what is pending and looks each entry up in WhatsApp:

- It reads the 200 newest chats of the last 14 days. Messages count when they are newer than the CRM entry's last update, the
  task or the mail.
- A chat belongs to a company when its name shows the company, its initials (*CMSPL*) or a phone number from the CRM. Elsewhere
  a message that names the company counts, with the few around it. For tasks the company must be in the title. Numbers that
  WhatsApp hides, or that the server shows for several chats, are ignored.
- The local model decides if a message settles the entry; promises and "under process" do not. It must quote the message, and
  the app checks the quote. Settled entries leave the pending lists and the summary, and show under **Settled on WhatsApp**
  with the quote. **Keep pending** puts one back. An entry that changes in the CRM is pending again.
- WhatsApp messages never go to OpenAI, even if it writes the summary. They are kept in memory only: after a restart of the
  server everything is pending until the next summary. The person whose chore it is and admins see the quote.

**Write summary** lets AI say what is pending for the chosen person and what to do first. It lists every unanswered email with a
link, what the sender wants and what to reply. The AI gets the person's name, CRM follow-ups with the end of their comments,
task titles, and the sender, subject and preview of each email, not the whole mail. A model with little room notes only the
newest emails; the others are listed without a note. It uses the model in `AI_DEFAULT` unless the person chooses another, and
counts towards the 20 analyses an hour.
The AI does one request at a time for the whole app; others wait in order and see how many are before them. **Stop** ends
your own request, waiting or running. The analysis on the Follow-ups page uses the same queue, and the background search
for refused deals lets people go first.
It also lists the meetings of today and the next 6 days with their titles, read from the Google Calendar
of whoever asks. Looking at a colleague shows all of them if both connected the same Google account, otherwise only
meetings that colleague made or is invited to. Titles of meetings do not go to the AI.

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
