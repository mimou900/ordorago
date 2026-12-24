# The free server (replaces Fly.io)

The founder decided on 2026-12-24 to stop paying Fly.io and move to a free host (decision 65). The
API, the worker, Redis and the database run on one Oracle Cloud "Always Free" machine in Frankfurt,
from the files in `infra/server/`. The website and web app stay on Vercel. **Not moved yet:** until
the day of the move, `docs/production.md` describes what is live.

| Part | How |
| --- | --- |
| Machine | Ampere A1 (ARM), Ubuntu 24.04, 2 processors and 12 GB: all that is free |
| Reachable from the internet | Only Caddy, ports 80 and 443. Postgres and Redis have no public port |
| Settings | `/opt/ordorago/env`, readable by root only (`infra/server/env.example`) |
| Backups | Every night, encrypted, kept 14 days, also sent to Oracle Object Storage. Every Sunday one is restored as a test |
| Alarm | `.github/workflows/health.yml` asks the live API every 10 minutes and GitHub emails when it fails |

## What free does not promise

- Oracle may have no free machine at the moment it is created: try again later or in another
  availability domain.
- Oracle may take back a machine that is idle for 7 days: processor, network **and** memory all
  under 20 %. We use about 300 MB when quiet, so this can happen to us. Oracle says free resources
  stay free after an upgrade to "Pay As You Go"; it does not say there whether that ends the
  idle rule. Ask Oracle before relying on it.
- One machine: if it is lost, orders stop until a new one is set up from these files and the last
  backup. Move to a paid server when restaurants pay.
- The alarm runs on GitHub's schedule, which can be late, and stops after 60 days without a change
  in the repository. It sees the API, not the worker or the backups.

## What the founder does (accounts and card, once)

1. Create an account on oracle.com/cloud/free with **Germany Central (Frankfurt)** as home region.
   Everything free exists only in the home region.
2. Create the machine: Compute, Instances, Create. Image Ubuntu 24.04, shape `VM.Standard.A1.Flex`
   with 2 OCPU and 12 GB, a public IPv4 address, and the SSH public key we give.
3. In the network's security list, allow incoming TCP 80 and 443 from anywhere, and 22 only from
   the founder's own address.
4. Object Storage: a private bucket `ordorago-backups` with a lifecycle rule that deletes objects
   after 30 days, and a pre-authenticated request for the whole bucket that may only **write**. Switch
   on versioning. The request has an end date: note it, because uploads and releases fail after it.

## Setting it up

```bash
sudo git clone https://github.com/mimou900/ordorago.git /opt/ordorago-code
cd /opt/ordorago-code/infra/server && sudo ./setup.sh
sudo nano /opt/ordorago/env
sudo ./deploy.sh main
```

First with a test address of its own in `API_SITE`, and never with the live settings: two workers
with the live keys and the same data would alert customers twice.

## Everyday

```bash
sudo ./deploy.sh main          # release; saves the database first, goes back by itself if it fails
sudo ./deploy.sh --back        # the version before this one
sudo ./backup.sh               # a backup now
sudo ./check-backup.sh         # prove the newest backup works
sudo ./restore.sh <file>       # bring a backup back; the replaced database is kept
```

`--back` does not undo database changes, so migrations stay backward compatible. A restore signs
everybody out and loses the phone alerts of orders open at that moment: backups leave those out on
purpose. The database it replaced stays as `before_…`, without phone alerts and
sign-ins; delete it by hand once all is well.

## The move

Needs the founder's yes on the day, at night with restaurants closed. Any day before: measure 24
hours of test orders on the new server, and set the DNS lifetime of `api.app.ordorago.com` to 60 seconds.

1. Copy the live settings to `/opt/ordorago/env`, the same push and sign-in keys included.
   Without them every saved phone alert and sign-in is lost.
2. Stop both Fly machines (API and worker), so nothing writes to the old database any more.
3. `OLD_DATABASE_URL` set, `sudo --preserve-env=OLD_DATABASE_URL ./restore.sh --from-old-server`,
   then compare the counts of restaurants and orders with the old database.
4. Set `API_SITE` to `api.app.ordorago.com`, run `sudo ./deploy.sh` (Caddy reads it only then), and
   point the address to the new machine. No proxy in front:
   Caddy must be the only hop, or customers' addresses for the rate limits are wrong.
5. Try it: sign in, a tablet, one order, READY on a locked phone, reboot the machine, try again.
6. Empty `subscriptions` in the old Neon database: nothing there deletes phone alerts any more. Then
   keep Fly and Neon, stopped, for a week.

**Going back:** first stop `api` and `worker` on the new server, or both would alert customers. Then
start the Fly machines and point the address back. Orders taken since the move are missing there.
