# Deployment

## HMAC_SECRET: back it up and never change it

The site does not store ID numbers. It stores a code made from the ID number and `HMAC_SECRET`. Login finds the account with this code.

If `HMAC_SECRET` is lost or changed:

- Nobody can log in or activate an account, also not the admins.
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

## The first admin

Run this once, after the database is migrated and before anyone else has an admin account.

1. Set `ADMIN_NAME`, `ADMIN_PHONE` and `ADMIN_ID_NUMBER` in the environment variables (on your own computer: in `.env`).
2. Run:

   ```bash
   npm run seed:prod
   ```

3. The terminal shows the activation code once. It is valid for 7 days. Open `/activate` and use it.
4. Delete the three `ADMIN_*` values. The site does not need them.

The command does nothing when an admin already exists, also a deactivated one.

## Add another admin

Admins are never created on the website. Run this on the server, in a terminal:

```bash
npm run create-admin
```

It asks for the full name, the phone number and the ID number. The ID number is not shown while you type it.

The activation code is shown once. Give it to that person only. It is valid for 7 days.

Only for scripts: the values can also be given as `--name`, `--phone` and `--id`. Do not type an ID number like this: npm logs, the terminal history and the list of running processes can keep or show it.
