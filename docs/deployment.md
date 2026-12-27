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
