# PulseBoard Deployment Guide

Complete instructions for deploying PulseBoard to production using Railway (backend) + Vercel (frontend).

---

## Option A: Railway + Vercel (Recommended)

Railway hosts the gateway, worker, TimescaleDB, and Redis. Vercel hosts the static React dashboard.

### Step 1: TimescaleDB on Railway

1. Go to [railway.app](https://railway.app) → New Project → Add Database → PostgreSQL
2. After provisioning, connect via Railway CLI and enable the extension:
   ```sql
   CREATE EXTENSION IF NOT EXISTS timescaledb;
   ```
3. Copy the `DATABASE_URL` from Railway's Variables panel.

### Step 2: Redis on Railway

1. In the same Railway project → Add Database → Redis
2. Copy the `REDIS_URL`.

### Step 3: Deploy the Gateway

1. Link your GitHub repo to Railway → select "Deploy from repo"
2. Set the root directory to `.` (monorepo root)
3. Set the Dockerfile path: `infrastructure/docker/Dockerfile.gateway`
4. Set environment variables:

```
DATABASE_URL=<from step 1>
REDIS_URL=<from step 2>
JWT_ACCESS_SECRET=<openssl rand -hex 64>
JWT_REFRESH_SECRET=<openssl rand -hex 64>
CORS_ORIGIN=https://your-dashboard.vercel.app
NODE_ENV=production
PORT=4000
```

5. Railway will expose a public URL like `https://pulseboard-gateway-prod.up.railway.app`

### Step 4: Run DB Migrations

From Railway's shell (or locally with the Railway DATABASE_URL):

```bash
DATABASE_URL=<railway_url> pnpm --filter @workspace/db run push
```

Enable the hypertable:

```bash
psql $DATABASE_URL -c "SELECT create_hypertable('metrics', 'minute_bucket', if_not_exists => TRUE);"
```

### Step 5: Deploy the Python Worker

1. In the Railway project → New Service → Docker
2. Set Dockerfile path: `infrastructure/docker/Dockerfile.worker`
3. Set the same `DATABASE_URL`, `REDIS_URL`, plus optional SMTP vars
4. Railway will auto-start the Celery worker + beat scheduler

### Step 6: Deploy the Dashboard to Vercel

```bash
# Install Vercel CLI
npm install -g vercel

# From the repo root
vercel login
vercel link  # Link to your Vercel project

# Build and deploy
VITE_API_URL=https://pulseboard-gateway-prod.up.railway.app \
  vercel --prod
```

Or via Vercel dashboard:
1. Import GitHub repo → Framework: Vite
2. Root directory: `artifacts/dashboard`
3. Build command: `pnpm --filter @workspace/dashboard run build`
4. Output directory: `dist/public`
5. Environment variable: `VITE_API_URL = https://your-gateway.up.railway.app`

### Step 7: Verify

```bash
# Health check
curl https://your-gateway.up.railway.app/api/healthz

# Create account via curl
curl -X POST https://your-gateway.up.railway.app/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"email":"you@example.com","password":"yourpassword","name":"Your Name"}'
```

---

## Option B: Docker Compose (VPS)

For a self-hosted single-server deployment (DigitalOcean Droplet, Hetzner Cloud, etc.).

### Prerequisites

- Ubuntu 22.04+ VPS with 2+ GB RAM
- Docker + Docker Compose installed
- Domain with DNS pointing to the server

### Setup

```bash
# Clone repo
git clone https://github.com/yourorg/pulseboard.git
cd pulseboard

# Configure
cp .env.example .env
nano .env  # Set strong secrets

# Start everything
docker compose up -d --build

# Run migrations
docker compose exec gateway sh -c "cd /app && npx drizzle-kit push"
# OR push from local machine:
DATABASE_URL=postgresql://pulseboard:YOUR_PASS@YOUR_SERVER_IP:5432/pulseboard \
  pnpm --filter @workspace/db run push

# Enable TimescaleDB hypertable
docker compose exec timescaledb psql -U pulseboard -d pulseboard \
  -c "SELECT create_hypertable('metrics', 'minute_bucket', if_not_exists => TRUE);"

# Seed demo data (optional)
docker compose exec gateway npx tsx infrastructure/scripts/seed.ts
```

### HTTPS with Nginx + Let's Encrypt

```bash
# Install Certbot
apt-get install certbot python3-certbot-nginx

# Get certificate
certbot --nginx -d dashboard.yourdomain.com -d api.yourdomain.com

# Add to /etc/nginx/sites-available/pulseboard:
server {
    listen 443 ssl;
    server_name api.yourdomain.com;
    
    location /api {
        proxy_pass http://localhost:4000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }
}

server {
    listen 443 ssl;
    server_name dashboard.yourdomain.com;
    
    location / {
        proxy_pass http://localhost:3000;
    }
}
```

---

## Option C: Kubernetes (Advanced)

For production-scale deployments with horizontal pod autoscaling.

### Helm Chart (coming soon)

A Helm chart is planned. In the meantime, use the Docker images from GitHub Container Registry:

```yaml
# gateway-deployment.yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: pulseboard-gateway
spec:
  replicas: 2
  selector:
    matchLabels:
      app: pulseboard-gateway
  template:
    metadata:
      labels:
        app: pulseboard-gateway
    spec:
      containers:
      - name: gateway
        image: ghcr.io/yourorg/pulseboard-gateway:latest
        ports:
        - containerPort: 4000
        env:
        - name: DATABASE_URL
          valueFrom:
            secretKeyRef:
              name: pulseboard-secrets
              key: database-url
        - name: REDIS_URL
          valueFrom:
            secretKeyRef:
              name: pulseboard-secrets
              key: redis-url
        resources:
          requests:
            memory: "256Mi"
            cpu: "250m"
          limits:
            memory: "512Mi"
            cpu: "500m"
        livenessProbe:
          httpGet:
            path: /api/healthz
            port: 4000
          initialDelaySeconds: 15
          periodSeconds: 30
```

---

## Monitoring PulseBoard Itself

Use PulseBoard to monitor PulseBoard! Create a project called "Gateway" and instrument the demo API against your production gateway:

```bash
PULSEBOARD_API_KEY=<your_gateway_project_key> \
PULSEBOARD_ENDPOINT=https://api.yourdomain.com/api/ingest \
docker compose up demo-api
```

---

## Backup & Recovery

### Database Backups

```bash
# Daily backup via cron
0 2 * * * pg_dump $DATABASE_URL | gzip > /backups/pulseboard_$(date +%Y%m%d).sql.gz

# Restore
gunzip -c pulseboard_20260101.sql.gz | psql $DATABASE_URL
```

### Redis Persistence

Redis is configured with `--appendonly yes` in docker-compose.yml. The AOF file lives in the `redis_data` volume.

---

## Scaling Guidelines

| Component | Scale strategy |
|---|---|
| Gateway | Horizontal (stateless) — add replicas behind load balancer |
| Worker | Horizontal — each Celery worker can run independently |
| TimescaleDB | Vertical first; enable TimescaleDB compression for old data |
| Redis | Single instance is sufficient for most loads; upgrade to Redis Cluster at >10k traces/sec |
