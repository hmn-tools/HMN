# WhatsApp for Mac

HMN can read the chats that WhatsApp for Mac keeps on the Mac mini. It reads the local database only.
There is no linked device, no unofficial WhatsApp client, and no bridge.

## What it reads

WhatsApp for Mac stores chats in
`~/Library/Group Containers/group.net.whatsapp.WhatsApp.shared/ChatStorage.sqlite`, with a `-wal` and a `-shm` file beside it.
The reader copies those files into a private temporary folder, opens the copy read-only, and deletes the copy afterwards.
WhatsApp's own files are never opened by SQLite and never written.

macOS protects that folder. If the process that runs the HMN server does not have Full Disk Access, the reader reports
`no_permission` and reads nothing.

## Off until chats are chosen

Nothing is read from any chat until the owner chooses chats.

- `GET /api/v1/whatsapp` tells the owner whether WhatsApp is installed and readable, and lists the chats by name and message count, with no message text, so the owner can choose.
- `POST /api/v1/whatsapp` with `{ "chats": [{ "id": "12", "tier": "private" }] }` chooses chats. An empty list turns WhatsApp off again.

Only the owner can use these, and only on a surface that can see Private. An agent key, an outside client, a household member, a guest, and the Lock Screen, StandBy, widget, and display surfaces are refused.

The choice is kept sealed on a Private source row of kind `whatsapp`.

## Tiers

A chosen chat is Personal, Private, or Sealed. The default is Private. Public and Household are refused, so WhatsApp content
stays off Public, Household, the Lock Screen, StandBy, widgets, Today, and the fridge.

## From chats to Review

`whatsappMessagesForLocalReader` returns the text messages of the chosen chats only, for a reader that runs on the mini.
With no chosen chat it opens nothing.

`proposeWhatsAppFindings` files findings from chosen chats as proposals. Each proposal waits for the owner, also when the
approval rules would apply it. A finding from a chat that is not chosen is dropped. A proposal has the tier of its chat,
or a stricter tier if the finding asks for one.

No worker calls these yet. A local model that reads the chosen chats and proposes what is worth keeping is the next step.
Nothing from WhatsApp is imported into the graph by installing this.

## External agents

Grok and other outside clients stay on the external connection, which reads and proposes up to Personal.
They cannot list or choose chats, and they cannot see Private or Sealed rows or proposals.
