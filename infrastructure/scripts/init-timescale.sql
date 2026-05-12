-- PulseBoard — TimescaleDB initialization script
-- Runs automatically on first container start via docker-entrypoint-initdb.d

-- Enable the TimescaleDB extension
CREATE EXTENSION IF NOT EXISTS timescaledb;

-- The application schema is managed by Drizzle ORM (pnpm --filter @workspace/db run push)
-- This script only activates the extension and creates the hypertable post-schema-init.

-- Note: After running `pnpm --filter @workspace/db run push`, run the following
-- to convert the metrics table into a TimescaleDB hypertable for automatic
-- time-based partitioning (dramatically faster range queries):

-- SELECT create_hypertable('metrics', 'minute_bucket', if_not_exists => TRUE);

-- In Docker Compose the worker container executes this after Drizzle migrations.
-- For manual setup:
--   docker exec pulseboard_timescaledb psql -U pulseboard -d pulseboard \
--     -c "SELECT create_hypertable('metrics', 'minute_bucket', if_not_exists => TRUE);"
