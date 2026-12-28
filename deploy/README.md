# Deployment (`deploy/`)

Production runs from `compose.yaml` on one VPS behind Caddy (`fridge-notes.caddy`). Every container
is placed in the `fridge-notes.slice` systemd slice, so the whole stack has a memory ceiling the host
can rely on. The development stack (`docker-compose.yml` at the repository root) does not use any of
this.

The limits below are sized for a VPS with **4 GB of RAM or more**: the stack is capped at 1.1 GB and
leaves the rest to the system, Caddy and the page cache. 2 GB is possible but tight (about 0.5 GB of
margin once the system is counted); 1 GB is not enough.

## Files

| File | Purpose |
|------|---------|
| `compose.yaml` | The four services (`db`, `api`, `web`, `renderer`), their limits and health checks |
| `fridge-notes.slice` | systemd slice that caps the memory and CPU of all containers together |
| `fridge-notes.caddy` | Caddy site: TLS and reverse proxy to `fridge-notes-web:3000` |
| `release.sh` | Forced command that CI runs over SSH to deploy a set of image digests |

## Install the slice

Do this once, before the first release, because `compose.yaml` puts every container in
`cgroup_parent: fridge-notes.slice`.

```bash
# Docker must use the systemd cgroup driver and the host cgroup v2 for the slice limits to apply.
docker info --format '{{.CgroupDriver}}'      # systemd
stat -fc %T /sys/fs/cgroup                    # cgroup2fs

sudo install -m 0644 deploy/fridge-notes.slice /etc/systemd/system/fridge-notes.slice
sudo systemctl daemon-reload
```

After editing the file, run `sudo systemctl daemon-reload` again. After the first deploy, check that the
limits are in effect with `systemctl status fridge-notes.slice` (see "Check memory").

## What each limit is

| Where | Setting | Value | Meaning |
|-------|---------|-------|---------|
| Slice | `MemoryHigh` | 960M | Soft ceiling for the whole stack: above it the kernel throttles and reclaims memory from the containers instead of killing anything |
| Slice | `MemoryMax` | 1152M | Hard ceiling: above it the kernel OOM-kills inside the slice. It equals the sum of the container limits |
| Slice | `CPUQuota` | 150% | One and a half cores for the whole stack |
| `db` | `mem_limit` / `cpus` | 192m / 0.5 | PostgreSQL, with the settings below |
| `api` | `mem_limit` / `cpus` | 192m / 0.5 | FastAPI |
| `web` | `mem_limit` / `cpus` | 128m / 0.5 | Node server (static app, metadata, `/api` proxy) |
| `renderer` | `mem_limit` / `cpus` | 640m / 1.0 | Chromium that draws the share images |
| `renderer` | `shm_size` | 128m | Shared memory for Chromium (Playwright's Chromium already avoids `/dev/shm`, so this is only headroom) |
| every container | `memswap_limit` | same as `mem_limit` | The container cannot use swap: at its limit it is killed and restarted (`restart: unless-stopped`) rather than slowing the host down |

Settings that keep a service inside its limit:

- **PostgreSQL** (`db` command flags): `shared_buffers=64MB`, `max_connections=40`, `work_mem=4MB`,
  `maintenance_work_mem=32MB`. The API pool opens at most 15 connections (5 plus 10 overflow), and
  `pg_dump` at release and an admin session use a few more. The app's queries (notes of one fridge, a
  calendar count, a few inserts) are small, so in normal use the container stays well below 192m. This
  is a realistic bound, not a worst case: in a test, 15 clients each sorting 300000 rows of a warm
  table made the kernel kill PostgreSQL in 192m, and lowering `work_mem` to 2MB and `max_connections`
  to 30 did not prevent it either (the memory is not mostly `work_mem`: every backend has its own
  baseline and a spilling sort writes temporary files), so the values were kept. If PostgreSQL is killed, `restart: unless-stopped`
  restarts it and `docker inspect` shows `OOMKilled=true` (see "Check memory"). To change one, edit
  the flag in `compose.yaml` and redeploy; the data volume is untouched.
- **Renderer** (`renderer/server.mjs`): at most 2 renders at once (a third gets `429`). The shared
  Chromium is closed and relaunched after 200 renders or after 10 minutes without a render, once the
  renders in flight have finished, so memory it accumulated is returned. If a close does not finish
  within 5 s, Chromium is killed before the next one starts. Two renders at once peaked at 553 MiB in
  the container's cgroup (what the limit is enforced on: Chromium's memory plus file cache), against
  the 640 MiB limit; `docker stats` showed 337 MiB at the same moment because it leaves out part of the
  file cache, which the kernel reclaims under pressure.
- **Renderer health** (`/health`, used by the `compose.yaml` health check): `200` while no browser is
  running (it starts on demand; a probe never launches one), or while the running browser opens a blank
  page; `503` if that page cannot be opened within 2.5 s or the browser crashed and no render has started
  a new one yet. The next render relaunches Chromium and clears it.
- **API image cache** (`backend/app/infrastructure/share_images.py`): at most 16 PNGs and 24 MB in
  total, oldest first. A story image is about 1.0–1.3 MB.
- **Web**: `NODE_OPTIONS=--max-old-space-size=80`. Node's default heap limit inside this container is
  259 MiB, above the container's 128m, so without it the garbage collector would not work harder before
  the kernel killed the container.

`PUBLIC_ORIGIN` for both `api` and `web` comes from the single `x-public-origin` line at the top of
`compose.yaml`. When the domain changes, edit that line, `CORS_ORIGINS` and `fridge-notes.caddy`.

## Check memory

```bash
docker stats --no-stream                                   # per container: usage / limit
systemctl status fridge-notes.slice                        # Memory: current (high: ..., max: ..., peak: ...)
cat /sys/fs/cgroup/fridge-notes.slice/memory.events        # counters since the slice was created
cat /sys/fs/cgroup/fridge-notes.slice/memory.peak          # highest usage seen, bytes
docker inspect -f '{{.Name}} oom={{.State.OOMKilled}} restarts={{.RestartCount}}' $(docker ps -q)
free -h; swapon --show                                     # the host as a whole
```

How to read `memory.events`:

| Counter | Healthy value | If it grows |
|---------|---------------|-------------|
| `high` | 0 or rarely | The stack touched 960M and was throttled: look at `docker stats` for the container that grew |
| `max` | 0 | The stack reached 1152M |
| `oom`, `oom_kill` | 0 | A process was killed: `docker inspect` shows which container (`OOMKilled=true`) |

Usage reported by `docker stats` and `memory.peak` includes the file cache, which the kernel reclaims
when it needs the memory, so peaks close to a limit are not by themselves a problem. `oom_kill` is.

## Optional swapfile

Containers do not use swap (`memswap_limit`), so a swapfile only protects the rest of the host (SSH,
Caddy, Docker) from a sudden spike. On a VPS with 4 GB or more it is optional. 1–2 GB is enough, and
`vm.swappiness=10` makes the kernel use it only under real pressure.

```bash
sudo fallocate -l 2G /swapfile          # on btrfs or ZFS use: sudo dd if=/dev/zero of=/swapfile bs=1M count=2048
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab

echo 'vm.swappiness=10' | sudo tee /etc/sysctl.d/99-swappiness.conf
sudo sysctl --system
swapon --show; cat /proc/sys/vm/swappiness
```

To remove it: `sudo swapoff /swapfile`, delete the `/etc/fstab` line and the file.

## Releases and backups (`release.sh`)

CI (`.github/workflows/ci.yml`, job `deploy`) pushes the three images and runs `release` over SSH as
`fridge-notes-deploy`. The script reads seven lines from stdin (commit SHA, run number, `api`, `web` and
`renderer` image digests, GitHub actor, registry token) and works in `/opt/fridge-notes`, where it
expects `secrets.env` (the `POSTGRES_PASSWORD` and `IP_HASH_SECRET` of `compose.yaml`, never committed)
and `backups/`. In order:

1. Takes a lock, so two releases never overlap, and skips a run older than the active one (`active.env`).
2. Validates its inputs, writes the candidate digests to a temporary env file, and checks
   `docker compose config` and pulls the three images.
3. If a release is already active, dumps the database to
   `backups/<UTC timestamp>-<sha>.dump` (`pg_dump -Fc`). If the dump fails, the release stops there.
4. Runs `docker compose up -d --wait --wait-timeout 180`. If any service is not healthy in time it
   brings the previous release back and exits with an error.
5. On success the candidate becomes `active.env`, dumps older than 14 days are deleted, and a line is
   logged (`logger -t fridge-notes-release`).

Backups are therefore taken before each release and kept for 14 days; there is no other schedule. To look
inside one without touching the live database, restore it into a scratch database:

```bash
cd /opt/fridge-notes
dc=(docker compose --env-file secrets.env --env-file active.env)
"${dc[@]}" exec -T db createdb -U fridge restore_check
"${dc[@]}" exec -T db pg_restore -U fridge -d restore_check --no-owner < backups/<file>.dump
"${dc[@]}" exec -T db psql -U fridge -d restore_check -c 'select count(*) from notes'
"${dc[@]}" exec -T db dropdb -U fridge restore_check
```

Restoring over the live `fridge` database replaces its data: stop `api` first
(`"${dc[@]}" stop api web`), restore with `pg_restore --clean --if-exists -d fridge`, then start them
again.
