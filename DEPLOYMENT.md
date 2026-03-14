# Deployment Improvements

## Changes Made

### 1. Dockerfile — Layer Ordering for Build Cache

**Before:**
```dockerfile
COPY . .
RUN npm install
```

**After:**
```dockerfile
COPY package*.json ./
RUN npm install --production
COPY . .
```

**Why:** Docker builds images layer by layer and caches each layer. When source code changes, every layer after the first `COPY` is invalidated. By copying `package*.json` first and running `npm install` before copying source code, the `npm install` layer is only re-run when dependencies actually change — not on every code change. This makes rebuilds significantly faster.

Also switched to `--production` flag on the backend to skip installing `devDependencies` (nodemon) in the production image, reducing image size.

---

### 2. Dockerfile — Use `node:18-alpine` instead of `node:18`

**Before:** `FROM node:18`

**After:** `FROM node:18-alpine`

**Why:** The Alpine variant is ~150MB vs ~1GB for the full Debian image. Smaller images mean faster pulls, less storage, and a reduced attack surface with fewer pre-installed packages.

---

### 3. docker-compose.yml — Database Healthcheck

**Before:** No healthcheck on the `db` service.

**After:**
```yaml
healthcheck:
  test: ["CMD-SHELL", "pg_isready -U admin -d orderdb"]
  interval: 5s
  timeout: 5s
  retries: 5
```

**Why:** Without a healthcheck, Docker has no way to know if PostgreSQL is actually accepting connections — only that the container is running. PostgreSQL takes a few seconds to initialise on first start. Without this, the backend frequently crashes on startup because it tries to connect before the database is ready.

---

### 4. docker-compose.yml — Backend Waits for Healthy DB

**Before:**
```yaml
depends_on:
  - db
```

**After:**
```yaml
depends_on:
  db:
    condition: service_healthy
```

**Why:** The old `depends_on` only waited for the container to start, not for PostgreSQL to be ready. Combined with the healthcheck above, the backend now only starts once the database is confirmed healthy — eliminating the crash-on-startup race condition.

---

### 5. docker-compose.yml — Restart Policy

**Before:** No restart policy.

**After:** `restart: unless-stopped` on all services.

**Why:** If any service crashes (e.g. backend hits an unhandled error), Docker will automatically restart it. Without this, a crash requires manual intervention. `unless-stopped` means the container restarts automatically unless explicitly stopped by the operator.

---

### 6. docker-compose.yml — Removed obsolete `version` field

**Before:** `version: '3'`

**After:** Removed.

**Why:** The `version` field is obsolete in modern Docker Compose and generates a warning on every `docker compose` command. Current versions of Docker Compose infer the format automatically.

---

## Running the Application

```bash
docker compose up --build
```

- **Frontend**: http://localhost:3000
- **Backend API**: http://localhost:3001/api
- **Health check**: http://localhost:3001/api/health
