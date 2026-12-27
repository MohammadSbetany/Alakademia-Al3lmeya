# Deployment

## HMAC_SECRET: back it up and never change it

The site does not store ID numbers. It stores a code made from the ID number and `HMAC_SECRET`. Login finds the account with this code.

If `HMAC_SECRET` is lost or changed:

- Nobody can log in, also not the admins.
- The site no longer notices that an ID number is already used.
- A database backup does not help, because the secret is not in the database.

The only fix is to enter every ID number again by hand.

### Before the first start

1. Create the secret once, on your own computer:

   ```bash
   openssl rand -hex 32
   ```

2. Save it in a password manager.
3. Save a second copy in another safe place, for example printed on paper in a locked drawer.
4. Only then add it to the environment variables of the hosting.

### Rules

- Use one secret for the real site and a different one on your own computer.
- Never put it in Git, a chat, an email or a screenshot.
- Keep it apart from the database backups. Someone who has both can find the ID numbers.
- When you move to a new server, copy the same secret. Do not create a new one.
- When you test a database backup, use the same secret and check that one login works.

### If someone else has seen it

Ask the developer before you do anything. A new secret breaks every login until every ID number is entered again, so it needs a plan.

## Login without a password

The phone number and the ID number are the whole login, for every role. Whoever knows both numbers of a person can log in as that person.

- Admins keep their ID number private. Do not write it in a chat, a list or a document beside the phone number.
- If someone else uses an account, change the phone number in the account list. This ends the session at once. The old number no longer works.
- Set `TRUSTED_IP_HEADER` on the server. Without it, the limit of 200 failures for one address does not work.

### Update a database that had passwords

The migration `login_without_password` deletes the passwords and activation codes. Accounts, sessions and the audit log stay. The old version of the site does not work with the new database, so:

1. In the old version, deactivate the accounts that nobody should use. After the update every active account can log in, also one that was never activated.
2. Make a backup of the database.
3. Stop the site.
4. Run `npm ci`, and then `npm run prisma:migrate deploy`.
5. Start the new version.

The backups from before still have the password hashes. Delete them when you no longer need them.

## The first admin

Run this once, after the database is migrated and before anyone else has an admin account.

1. Set `ADMIN_NAME`, `ADMIN_PHONE` and `ADMIN_ID_NUMBER` in the environment variables (on your own computer: in `.env`).
2. Run:

   ```bash
   npm run seed:prod
   ```

3. Open `/login` and log in with this phone number and ID number. The command does not show them.
4. Delete the three `ADMIN_*` values. The site does not need them.

The command does nothing when an admin already exists, also a deactivated one.

## Add another admin

Admins are never created on the website. Run this on the server, in a terminal:

```bash
npm run create-admin
```

It asks for the full name, the phone number and the ID number. The ID number is not shown while you type it.

The new admin can log in immediately with the phone number and ID number. The command does not show them.

Only for scripts: the values can also be given as `--name`, `--phone` and `--id`. Do not type an ID number like this: npm logs, the terminal history and the list of running processes can keep or show it.

## The book files

The books are not in the database. They are files in a private storage, and the database only knows their names.

### The server

- Use a server or container that does not limit how long an answer may take. A book of 500 MB needs about 42 minutes at 1.6 Mbps. Vercel does not fit: it ends a function after 300 to 800 seconds and refuses bodies over 4.5 MB, which is less than one part of an upload. Cloud Run allows 60 minutes.
- A proxy in front of the site (for example nginx) must accept bodies of 11 MB (a book is sent in parts of 5 MB; the question import needs up to 11 MB), must not collect an answer before it sends it on, and must not end a running answer before 60 minutes.
- This proxy must also protect the memory of the site. The site keeps up to 11 MB of every request that has not arrived completely, also from visitors without a login: 100 unfinished requests used about 700 MB. So the proxy must collect the whole request before it sends it to the site (nginx does this by default: leave `proxy_request_buffering on`), refuse bodies over 11 MB, end a request that sends nothing for 30 seconds, and allow only a few open requests for each address (nginx: `client_max_body_size 11m`, `client_body_timeout 30s`, `limit_conn` with about 20). Many students can share one address, for example in one building, so do not choose a very small number.
- Every book passes through the site: from the storage to the site and from there to the reader. When 100 students download a book of 150 MB, this is 15 GB in each direction. Check what the hosting charges for traffic.
- A book needs about twice its size in the storage: the original and the single pages. The site refuses a file whose pages together would need more than 2,000 MB, so one upload needs at most about 2.5 GB.

### The storage

Choose one of the two with `STORAGE_DRIVER`. In production it must be set.

**S3 (`STORAGE_DRIVER=s3`)**, any storage with the protocol of S3:

- The bucket is private: no public access, no CORS rule.
- The site has its own key, which may use only this bucket.
- Add a lifecycle rule that removes unfinished uploads after 2 days. The site removes them itself after 24 hours; the rule is a second safety.
- Set `S3_ENDPOINT` (`https://…`), `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY`.

**A folder of the server (`STORAGE_DRIVER=local`)**, only for one single server:

- Set `STORAGE_LOCAL_DIR` to a full path outside the folder of the app, because a deployment replaces that folder.
- Never put it inside `public/` or `.next/`: these files are given to everybody.
- The folder is backed up (see below).

### Check the storage

Run this on the server, with the same environment variables and **as the same user as the site**, before the first book is uploaded and after every change of the storage settings:

```bash
npm run check:storage
```

It writes a test file, reads it and removes it. When it fails, it names the step and a short code, never a key or an address. The site also starts when the storage does not work, so only this command shows it early.

With the local folder, running it as another user (such as `root`) can create the folder with the wrong owner. Then the site cannot save books.

### Backup

- Back up the book files together with the database. A database backup alone has no books.
- Back up the whole storage. The single pages could be made again from the original PDF files, but there is no command for this yet.
- Restore the database and the files of the same day. A file that is newer than the database does no harm.
- Test a restore once: open one book in the reader and download it.
