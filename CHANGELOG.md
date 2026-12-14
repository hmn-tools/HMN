# Changes

## Unreleased

Update the server and the iPhone app together.

- WhatsApp for Mac: a read-only reader of the local chat database on the mini. It copies the database and reads the copy, so WhatsApp's files are not changed. It is off until the owner chooses chats. A chosen chat is Personal, Private, or Sealed, Private by default, and findings from chosen chats wait in Review. Only the owner, on a surface that can see Private, can list or choose chats. If macOS does not allow the server to read the database, the status says so. No worker reads chats yet.
- Capture keeps photo and receipt bytes from the share sheet and Capture (capped). Inbox lists names only; filing a note keeps the bytes.
- Travel as an arrival path: email/webhook booking text, or `#trip` / `#travel`, suggests a Household trip for the fridge and Lock, without confirmation codes in the title. Today has a Travel section.
- Desk on the Mac menu: capture to the inbox, and a Review waiting count without titles.
- Family phones from the Mac menu: member pairing code and QR for Partner or Child.
- Calendars screen reminds that Personal calendars stay off Lock, StandBy, and the fridge.
- Goals year cycle: in December the Goals worker proposes writing the year note when it is missing. See [docs/GOALS.md](docs/GOALS.md).

- Shared family lists in Apple Reminders are mirrored into HMN as Household lists, so the evening fridge List pane can show them. Reminders is the source of truth: the mini re-reads the lists about every five minutes, and a tick in HMN writes back to Reminders. Adding, renaming, or removing a mirrored item is done in Reminders. Only lists EventKit marks as shared are mirrored automatically. A personal list stays off the fridge. If Reminders access has not been granted on the mini, nothing is written.

### Before you update

- The home-screen widget already reads Personal. It was often blank because it only listed tasks due today, and that list was empty. It now also shows today's routines and what is coming in the next two weeks, with short day-first dates such as TUE 01/12. Lock Screen and StandBy stay at Household; when tonight is quiet they can still name the next household date.

- The fridge keeps its four cards and adds a seven-day row at the bottom: day letters, dates, and short cues, not the full event. When the next two days are quiet, the focus pane takes the next household item and an empty card becomes Coming up, so later dates (and a monthly habit) are not left off the board. Day letters in that row now draw correctly, titles drop emoji the panel cannot show, and Coming up's leftover count fits the shorter cards. Coming up (and a focus kicker for a later day) uses a short date such as TUE 01 or THU 10 11:00, so a date next week is not read as this week.

- The button at the top of Today that opens Settings is a menu icon, not the filter sliders.

- After a matching pin, the phone could still fail a second TLS hostname check when the address was an IP (the private certificate names localhost). It then said "The phone could not open a secure connection to your HMN." The app now completes TLS itself and checks only the pin, so a Tailscale or LAN address works without a new certificate.

- Pairing names the real failure instead of always saying "Your HMN did not answer." A cancelled pin, a timeout, an unreachable address, and a TLS failure each have their own sentence. A fingerprint pasted with spaces or colons still matches. When the pin matches, the app accepts that certificate even if default hostname evaluation would refuse it.

- Pairing at a Tailscale address applies the certificate fingerprint from the pair form on that first request. The trust challenge uses the completion-handler path, so a matching pin is accepted instead of the request sitting until it times out and the app says "Your HMN did not answer."

- The iPhone app can finish pairing at a Tailscale address when the certificate pin matches. The private certificate names localhost, not the tailnet address, so after the connection starts, default hostname evaluation could still refuse it and the app said "Your HMN did not answer." The pin is the identity check; hostname is not required when it matches.

- An agent key with a list of allowed areas now reads only those areas. Before, it could also read every row with no area, and every area row. If one of your keys has an area list and needs rows with no area, turn on "Items with no area" on its Job card after the update (the word `none` in `allow_areas`).

- The iPhone app can pair and talk to HMN at a Tailscale address. Before, App Transport Security treated a `100.x` tailnet address as not local, so the certificate pin never ran and the app said "Your HMN did not answer," even when the mini was up. The app still pins the certificate.

- A habit can repeat monthly on a day from 1 to 28 (`day_of_month`), so every month has that day. Today, Home, and the fridge show it only on that day. Check-in and take-back are the same as for any other habit. The cadence in words is "Monthly on the 1st". A weekly list of days and a monthly day cannot both be set.

- Review can add a missing kind and approve, or pick a kind that already exists. Asset and place need no role. Person, event, area, and note ask for a role or none; the server never guesses. A proposal with a missing kind stays pending and shows a warning. Dates to fix is unchanged.
- The medium home-screen widget lists overdue tasks as well as what is due today. Lock and StandBy say when nothing at Household is next, and do not use "To watch" as an empty label.
- Lock, StandBy, and the Live Activity card read Household, so household fixtures can show as To watch. They never read Personal, Private, or Sealed, and a vault grant does not raise them. The home-screen widget stays Personal. A Public display and a guest agent stay Public.
- A new tier, Household, between Public and Personal. The fridge, the people of the home, the owner's lock and StandBy widgets, and the owner's other surfaces read it. A guest agent and a Public display do not.
- The fridge: a TRMNL BWRY claimed at Household shows four household screens by the time of day, in four inks. See [docs/TRMNL.md](docs/TRMNL.md).
- The fridge image name uses the same short hash and ten-digit time as the Public deck, so the panel keeps the picture. A name with no time was deleted as stale.
- The household fridge screens follow Garden and the iOS widget: the official mark, four card segments, a dark focus pane (white on black) for this moment, IBM Plex as 1-bit type, and colour only on marks, a list rail, and one yellow band — not on the words. This morning is the first part of the day; This evening keeps tomorrow's early start; the week shows a later day before it fills today; leftover routines and the household list stay on their own cards.
- Lists: a project of the kind `list` holds items. Tick an item, or bring a done one back with Again. Items stay off Today and the reviews. The evening fridge screen shows the newest list on one yellow row.
- Family tasks: a task can be for several people, and it can have steps. The server records who completed a task, and when. A client cannot write that name.
- New routes: `GET /api/v1/lists`, `GET /api/v1/items?parent_id=`, `POST /api/v1/items`.
- Knock again shows Knocking, gives a haptic, and says when the last knock got no answer.
- Household members: Settings > Household makes a pairing code for a person, as Partner or Child. A partner reads Household, and the Family area at Private on the phone. A child reads Household. A member's add and tick are applied with an undo in Activity. A removal, a change of tier or area, and a child's new date wait for you. Routes: `POST /api/v1/members/pairing`, `GET /api/v1/members`, `DELETE /api/v1/members/:id`.
- Member mode: a member's phone shows Home, Lists, and Family, and none of your tabs. Home greets the member, and shows the tasks for them, the household's day, the next days, and the next fixture. A tick that waits for you says "waiting for a yes". The member's Settings has Hide and Forget. Your app has a Family filter next to Projects and Lists. Routes: `GET /api/v1/screens/home`, `GET /api/v1/family-tasks`. `GET /api/v1/me` names the member.
- Pairing at the fridge: Settings > Household > Show on the fridge puts a member code on the fridge as a QR code, for twenty minutes. The phone camera opens HMN, which names the server and asks before it pairs. The code works once. Take it off, a new code, or Hide on your phone ends it. The fridge leaves out a name above Household. Routes: `GET` and `DELETE /api/v1/members/pairing/fridge`. A pairing link now carries the address (`url=`) when the server knows it, so a new phone needs no typing. The iPhone app opens `hmn://pair` links.
- Routines for the children: Projects > Family > New routine makes a routine for a person at Household, on some days of the week. A child sees today's routines first on Home and ticks them. A tick by mistake comes off with a second tap. A child ticks only the child's own routines. A partner sees and ticks every child's. There is no streak and no score. The morning and evening fridge screens show what is left for each child, or "all done". Your Today keeps your own habits only. Routes: `GET` and `POST /api/v1/routines`, `DELETE /api/v1/habits/:id/check-in`.
- The app and the services have the neutral id `org.hmn`: the bundle ids, the App Group, the Keychain service, and the launchd labels. `deploy/hmn update` stops the jobs with the older label, removes their two plists, and installs the new ones. On the phone, the app with the new id is a new app: pair it again, then delete the old app.
- The demonstration is in Perth time (`Australia/Perth`, AWST). A server with no zone from the caller uses UTC.
- The person page: People gives each person one line, the kind and the next date with them. A tap opens the person's page: the next dates, the open tasks with a tick, their routines, the notes about them, the things and people linked to them, and what was done in the last two weeks. Edit opens the record. A new person kind, Organisation, is for a school, a garage, or a doctor, and People lists organisations after the people. Routes: `GET /api/v1/people`, `GET /api/v1/person/:id/page`.
- The yearly review: "The year" at the end of the week page opens one card for a calendar year. It has your note for the year (Private), the goals, the projects that finished, the year month by month, the people of the year, and what is still open. No charts, no streaks, no comparison with another year. Routes: `GET /api/v1/review/year`, `PUT /api/v1/review/year/:year/note`.
- A tidier app. A row on Today opens its item. Review keeps a Sealed proposal at the end of the queue until you open the vault and read it. A calendar has Change for its name, address, area, and tier. Settings has clear groups, and Agents and apps is one screen for the connected clients and the keys. Each removal asks first, each screen shows a quiet spinner while it loads, and Activity and Rules are in the new design. The screen rows carry `type`.
- Search finds "note" for "notes" and "run" for "running". A kind can be renamed on the phone. A record shows its Nearby rows, two links away. A connected agent has All reads, its full read log. The agent guide explains a one-time move from another system: an agent proposes each record, or writes an import file that you post.
- Screens that tell the truth. An event leaves every screen when it is over: an all-day event at the end of its last day, a timed one at its end or an hour after its start (two for a fixture). A cancelled event never shows. Today has Overdue first, with "3 days late". Week puts Slipped first, then the next seven days in time order, then Done. The fridge shows the coming day after midnight and says "+2 more" when it cuts a section. A date that HMN cannot read is refused with an example, and an empty one is no date. An area with items cannot be removed.
- One record editor for every type: kind, status, a date where the type has one, the fields of the type (a person's birthday, a thing's model), the area, the links in words with Add a link, who sees it, and Archive. A move toward Public asks first. New makes a task, note, project, person, place, thing, goal, or date. A capture becomes a task, a note, or a person in one tap, and File to keeps the text as a note about the record. Notes have kinds: note, reference, decision, fact, reading, review, and capture. Archived rows leave the lists and search, and Show archived brings them back. A list, its items, and a routine can be edited. Routes: `GET /api/v1/schema`, `?archived=1` on a list, `properties_patch` on an update.
- Honest states and quick answers. The phone waits at most 8 seconds for your HMN, and it keeps one connection open. Today shows a different card when your HMN is asleep, when it had a fault, when this phone is not paired any more, when the certificate changed, and when this phone is hidden. Today reads again when the app comes back to the front and when the day changes, and a page change clears the old page. A tick shows at once, and an error takes it back with a line next to it. The widget copies and the audit check run at most once a minute.
- Search from Today, with what each result is. The Review tab shows how many proposals wait. After a list from Review all, Review says "4 approved." with Undo all. A Sealed proposal is read in the vault before a decision: there is no decline without reading. Edit first has a date picker. Privacy opens and closes the vault and says when it closes. A record with unsaved edits has Cancel and Save at the top, and Cancel asks first. Save in Capture cannot be tapped twice, and a capture that your HMN did not take stays on the phone and goes later.
- One look across the app: a 16 point inset on each screen, large titles on the tab roots and small ones on pushed screens, dates in words ("Tomorrow", "Fri 13 Nov") and times in the phone's own clock, no stored ids on a screen, quiet teal chips, a chevron on each row that opens, and one done mark. The tab bar has icons and holds at large text. Each tick names its task for VoiceOver. Dark cards lift from the ground, and placeholders are readable. The Journal screen is in the Garden design, and the widget finds its fonts.
- Typed fields for each kind. A kind adds its own fields: a car's registration and insurance, a document's number, holder, and expiry. A new asset kind, Document, is for a passport, a licence, or a policy. Field types: text, long text, date, a yearly date (the year can be unknown), expiry, number, link, choice, person, and thing. The server checks each changed value on every write path. The record editor shows the kind's fields, an expiry says "Ends in 12 days", and a person or a thing is chosen from a list. Settings > Areas and kinds > Fields changes the fields of a kind. Routes: `PUT /api/v1/kinds/:type/:kind/fields`. A key that is not the owner's gets the schema with no counts.
- Requests from agents. An agent says what it needed and did not have with the MCP tool `request_feature`. It grants nothing. The owner reads the requests in Review > Requests and marks each done or dismissed. At most 10 new requests a day for each key. The MCP tool `describe_schema` gives an agent the types, kinds, relations, and fields, and `my_requests` its own requests. Routes: `/api/v1/agent-requests`.
- The phone keeps the certificate pin with its audit tip. A pairing with another server starts a new tip, so a new server does not raise the audit alarm. A new pairing with the same server keeps the tip.
- Fixes from a review of this work. An undo cannot bring back a row whose area was removed, because the row would come back less private than it was, and a write must name an area that exists. A day must be on the calendar: 2026-02-31 is refused. An event of several days stays on Today, Week, and Upcoming while it is on, and a zone behind UTC keeps its whole week. A note with a kind from before note kinds can be saved again. A guest, a view key, and a hidden key read the schema with no kind names, a guest cannot send a request, and a hidden phone shows no request. In the app, a tier change, an archive, or a new link keeps the edits that are not saved, a very large number no longer stops the app, a decimal comma saves, a new certificate says that the audit check starts again, and a widget failure does not show an offline card over a fresh day.
- Expiring soon. An expiry field (a passport, a car's insurance, any expiry field that you add to a kind) shows on Today from 30 days before to 30 days after, on Upcoming for the next 60 days, and on the weekly review. Each row says "ends in 12 days" or "ended 3 days ago" and opens its record. Today's summary counts it. The lock screen, the widget, the fridge, and a member's phone never show it.
- Review > Requests shows how many requests are open. The words on the far end of a link fit any type: "About this", "For this", "With this", "Here". A proposal's links show the names of the rows that you can see. Settings > Dates to fix lists each date that HMN cannot read, with a way to open its record. Route: `GET /api/v1/dates/unreadable`.
- The menu bar app names the state of the server (Stopped, Starting, Running, Not answering, Had a fault), puts each error next to its control, shows words and not stored values, and dims a button that does nothing in the state.
- The server pages fit a phone, have dark mode, show words and times in words, and have no dead controls. The Connected page points to the app to revoke a key, because its form could not work.
- The widget says "Not updated since Yesterday 12:30." when its copy is old, changes at midnight, and shows "+2 more". A member's phone has tab icons, and a member cannot choose a tier that would hide a new list from them.
- The fridge counts every row that it cuts and fits its sections to the panel, so the last row is never off the panel.
- How agents read. New MCP tools give an agent the same views as your phone, cut to its key: `today`, `upcoming`, `week`, `person_page`, and `expiring`. Each row that a view returns is in the read log.
- A page for each agent key, from Agents and apps (both the Connected and the Keys lists): what it can see (counts by type and area), "See as this agent" (its Today, which is not logged as its read), and what it did (its reads, proposals, and requests on one timeline). Routes: `GET /api/v1/access/:id/scope`, `/today`, `/timeline`.
- Job scopes. Each key has a Job card: a purpose in plain words (for you only), the areas it can read, whether it reads items with no area, and the types it can read. A new key starts with no area. An allow list now holds on every read path, on `free_busy`, and on proposals (`403 outside_scope`). A rotated key keeps its job.
- A changes feed for an agent that keeps its own memory. Only a key that you mark "Keeps its own memory" gets the MCP tool `changes_since`: each row that it may see and that changed, with a cursor, at most 2,000 rows a day. A row that leaves its view comes as "removed", so the agent forgets it. A row it never saw never appears.
- The menu bar app, the widget, and the server pages are in the same Garden design as the app, with IBM Plex Sans. The Public TRMNL deck loses its ink bars.

## 0.2.1, 2026-11-23

This version fixes the low findings of the security audit of 2026-11-23. Only the server and the scripts change.

- A key gets the same answer for a row that it cannot read and for a row that does not exist. An inbox item from a key gets one fixed answer. A journal gives no reason to a reader who cannot see its items. The audit routes are for the owner.
- A guest's inbox text is Personal, with no attachment, link, or chosen source.
- The audit check finds a head row that was edited behind the log. `deploy/doctor.sh` checks the audit head against the copy in the Keychain, and warns 60 days before the certificate ends.
- The TLS key is wrapped under the KEK, and the CA key is removed. At the first start of this version, an existing plain key is wrapped. The fingerprint does not change.
- TLS 1.2 allows only AEAD ciphers.
- New commands: `deploy/hmn renew-cert` (a new certificate; each phone needs the new fingerprint) and `deploy/hmn rotate-keys` (a new database key).
- Plugin secrets, model names, tool paths, Docker, CI, and the Bun download are hardened.
- Documented and not changed: the secret on the `security` command line, AES-GCM associated data for Sealed values, and rotation of the KEK and the Sealed key.

## 0.2.0, 2026-11-23

This version fixes the findings of the security audit of 2026-11-23. Update the server on the mini and install the new iPhone app together: the app and the server of this version expect each other.

### Before you update

- `deploy/hmn pair` now reads the owner key from the Keychain (`hmn.owner`). A pairing code needs the owner key.
- A phone cannot end its own Hide. Choose Show my things in the menu bar of the mini.
- The iPhone app accepts only an address that starts with `https://`.
- The key of an outside MCP client works only on the outside port (8788).
- Pair each phone again after `deploy/hmn restore`.

### The agent boundary

- A key that is not the owner's cannot make a row more visible through a proposal. The server checks at the proposal and at the approval.
- Each proposal has a summary from the server. The Review card shows each changed field with its value now, and a warning for a change of tier.
- A key reads only its own proposals. History and the inbox apply the limits of the key.
- The name on a card is the name that the owner gave the key. Hidden characters are removed.

### The admin plane

- A pairing code needs the owner key on the mini.
- A hidden phone cannot end Hide, pair a phone, or make a key.
- A revoke also revokes the keys that the credential made.
- Each port has its own lockout.
- A writer changes only a row that it can read.

### Cost and floods

- A request that changes nothing does not save the graph. Saves come at most once a second.
- Each key has a budget for proposals and inbox items.
- A declined proposal keeps only a short record.

### Storage and recovery

- The working copy of the graph is in memory only.
- A failed Keychain read stops the start, and no new key replaces the old one.
- Purge also removes the proposals and journals that hold the text.
- A restore keeps the revokes and Hide of the live graph.
- `deploy/hmn restore` restores a backup with the paper passphrase alone, also on a new Mac.
- A backup runs each day and keeps fourteen. `HMN_BACKUP_COPY_DIR` copies each one to a second disk.
- `deploy/hmn renew-owner` renews the owner key.

### Inputs and clients

- Worker calls to a cloud model have the egress record, the monthly cap, and a size limit.
- Calendar reads have limits on the address, time, size, and redirects. A family date from a subscribed feed waits for review.
- An e-ink display gets its key only at the first address that asked.
- The OAuth setup code is longer, and wrong codes have a limit.
- The iPhone app covers the app switcher, closes the vault in the background, refreshes the widgets on Hide, keeps unsent captures, and keeps the audit alarm until you tap it.

### Not in this version

- A review by a second person.
- A test on a real iPhone.
- The low findings that remain: the oracles of finding 29, AES-GCM with no associated data, TLS key renewal, and the Docker items.
