"""
PulseBoard — Python Aggregation Worker

Responsibilities:
  - Consume trace events from the Redis Stream "pulseboard:traces"
  - Aggregate per-minute metrics (p50, p95, p99, request count, error rate)
  - Upsert aggregated metrics into the PostgreSQL `metrics` table
  - Evaluate alert rules and fire webhooks / email on breach
  - Periodic cleanup of old raw traces

Run:
  celery -A worker worker --loglevel=info --concurrency=2 -B

Architecture:
  - Celery with Redis as broker/backend
  - SQLAlchemy Core for raw SQL (no ORM overhead for hot paths)
  - Pydantic for settings validation
"""

import os
import json
import math
import uuid
import smtplib
from datetime import datetime, timezone
from email.mime.text import MIMEText
from typing import Optional

import httpx
import structlog
from celery import Celery
from celery.schedules import crontab
from dotenv import load_dotenv
from pydantic_settings import BaseSettings
from sqlalchemy import create_engine, text
from tenacity import retry, stop_after_attempt, wait_exponential

load_dotenv()

log = structlog.get_logger()

# ─── Settings ────────────────────────────────────────────────────────────────

class Settings(BaseSettings):
    database_url: str
    redis_url: str = "redis://localhost:6379"
    celery_broker_url: str = "redis://localhost:6379/0"
    celery_result_backend: str = "redis://localhost:6379/1"
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_pass: str = ""
    log_level: str = "info"

    class Config:
        env_file = ".env"

settings = Settings()

# ─── Database ─────────────────────────────────────────────────────────────────

engine = create_engine(
    settings.database_url,
    pool_size=5,
    max_overflow=10,
    pool_pre_ping=True,
)

# ─── Celery ───────────────────────────────────────────────────────────────────

app = Celery(
    "pulseboard_worker",
    broker=settings.celery_broker_url,
    backend=settings.celery_result_backend,
)

app.conf.update(
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    timezone="UTC",
    enable_utc=True,
    task_acks_late=True,
    worker_prefetch_multiplier=1,
)

app.conf.beat_schedule = {
    # Pull from Redis Streams every 30 seconds
    "consume-redis-streams": {
        "task": "worker.consume_trace_stream",
        "schedule": 30.0,
    },
    # Evaluate alert rules every minute
    "evaluate-alerts": {
        "task": "worker.evaluate_all_alerts",
        "schedule": 60.0,
    },
    # Clean up traces older than 7 days daily at 03:00 UTC
    "cleanup-old-traces": {
        "task": "worker.cleanup_old_data",
        "schedule": crontab(hour=3, minute=0),
    },
}

# ─── Percentile Calculation ────────────────────────────────────────────────────

def percentile(sorted_values: list[float], pct: float) -> float:
    """Compute the pct-th percentile of a sorted list (0-100)."""
    if not sorted_values:
        return 0.0
    n = len(sorted_values)
    k = (pct / 100) * (n - 1)
    lo, hi = int(k), math.ceil(k)
    if lo == hi:
        return sorted_values[lo]
    return sorted_values[lo] + (sorted_values[hi] - sorted_values[lo]) * (k - lo)

# ─── Tasks ────────────────────────────────────────────────────────────────────

@app.task(name="worker.consume_trace_stream", bind=True, max_retries=3)
def consume_trace_stream(self):
    """
    Read new entries from the Redis Stream "pulseboard:traces".
    Each entry: { projectId, route, duration, status, timestamp }
    Aggregate into per-minute buckets and upsert into the metrics table.
    """
    import redis

    log.info("consume_trace_stream.start")

    r = redis.from_url(settings.redis_url, decode_responses=True)
    stream_key = "pulseboard:traces"
    consumer_group = "pulseboard_worker"
    consumer_name = f"worker_{os.getpid()}"
    last_worker_id_key = "pulseboard:worker:stream_last_id"

    # Ensure consumer group exists
    try:
        r.xgroup_create(stream_key, consumer_group, id="0", mkstream=True)
    except redis.exceptions.ResponseError as e:
        if "BUSYGROUP" not in str(e):
            raise

    # Read up to 1000 new messages
    try:
        messages = r.xreadgroup(
            consumer_group,
            consumer_name,
            {stream_key: ">"},
            count=1000,
            block=5000,
        )
    except Exception as exc:
        log.error("consume_trace_stream.read_error", error=str(exc))
        raise self.retry(exc=exc, countdown=5)

    if not messages:
        log.info("consume_trace_stream.no_messages")
        return {"processed": 0}

    # Group traces by (project_id, route, minute_bucket)
    buckets: dict[tuple, dict] = {}

    entries = messages[0][1]  # [(id, fields), ...]
    acked_ids = []

    for msg_id, fields in entries:
        try:
            project_id = fields.get("projectId", "")
            route = fields.get("route", "/")
            duration = float(fields.get("duration", 0))
            status = int(fields.get("status", 200))

            ts_raw = fields.get("timestamp")
            if ts_raw:
                ts = datetime.fromtimestamp(float(ts_raw) / 1000, tz=timezone.utc)
            else:
                ts = datetime.now(tz=timezone.utc)

            # Truncate to minute
            minute_bucket = ts.replace(second=0, microsecond=0)

            key = (project_id, route, minute_bucket)
            if key not in buckets:
                buckets[key] = {"durations": [], "errors": 0, "total": 0}

            buckets[key]["durations"].append(duration)
            buckets[key]["total"] += 1
            if status >= 500:
                buckets[key]["errors"] += 1

            acked_ids.append(msg_id)
        except Exception as exc:
            log.error("consume_trace_stream.parse_error", msg_id=msg_id, error=str(exc))

    # Upsert aggregated metrics
    upserted = 0
    with engine.begin() as conn:
        for (project_id, route, minute_bucket), data in buckets.items():
            durations = sorted(data["durations"])
            p50 = percentile(durations, 50)
            p95 = percentile(durations, 95)
            p99 = percentile(durations, 99)
            request_count = data["total"]
            error_rate = data["errors"] / request_count if request_count > 0 else 0.0

            conn.execute(
                text("""
                    INSERT INTO metrics (id, project_id, route, minute_bucket, p50, p95, p99, request_count, error_rate)
                    VALUES (:id, :project_id, :route, :minute_bucket, :p50, :p95, :p99, :request_count, :error_rate)
                    ON CONFLICT (project_id, route, minute_bucket) DO UPDATE SET
                        p50 = EXCLUDED.p50,
                        p95 = EXCLUDED.p95,
                        p99 = EXCLUDED.p99,
                        request_count = metrics.request_count + EXCLUDED.request_count,
                        error_rate = EXCLUDED.error_rate
                """),
                {
                    "id": str(uuid.uuid4()),
                    "project_id": project_id,
                    "route": route,
                    "minute_bucket": minute_bucket,
                    "p50": p50,
                    "p95": p95,
                    "p99": p99,
                    "request_count": request_count,
                    "error_rate": error_rate,
                },
            )
            upserted += 1

    # Acknowledge processed messages
    if acked_ids:
        r.xack(stream_key, consumer_group, *acked_ids)

    log.info("consume_trace_stream.done", upserted=upserted, processed=len(acked_ids))
    return {"processed": len(acked_ids), "upserted": upserted}


@app.task(name="worker.evaluate_all_alerts", bind=True)
def evaluate_all_alerts(self):
    """
    Evaluate all enabled alert rules against the last 5 minutes of metrics.
    Fires webhook and/or email when threshold is breached.
    """
    log.info("evaluate_all_alerts.start")

    with engine.begin() as conn:
        alerts = conn.execute(
            text("""
                SELECT a.id, a.project_id, a.name, a.metric, a.threshold,
                       a.route, a.webhook_url, a.email_to
                FROM alerts a
                WHERE a.enabled = true
            """)
        ).fetchall()

        fired = 0
        for alert in alerts:
            alert_id, project_id, name, metric, threshold, route, webhook_url, email_to = alert

            # Compute recent aggregated value
            route_filter = "AND m.route = :route" if route else ""
            metric_expr = {
                "p99_latency": "AVG(m.p99)",
                "p95_latency": "AVG(m.p95)",
                "error_rate": "AVG(m.error_rate)",
                "request_count": "SUM(m.request_count)",
            }.get(metric, "AVG(m.p99)")

            row = conn.execute(
                text(f"""
                    SELECT {metric_expr} as value, AVG(m.p99) as p99_val
                    FROM metrics m
                    WHERE m.project_id = :project_id
                      AND m.minute_bucket >= NOW() - INTERVAL '5 minutes'
                      {route_filter}
                """),
                {"project_id": project_id, "route": route or ""},
            ).fetchone()

            if not row or row[0] is None:
                continue

            value = float(row[0])

            if value > threshold:
                log.warning("evaluate_all_alerts.breach", alert=name, value=value, threshold=threshold)

                # Record alert event
                conn.execute(
                    text("""
                        INSERT INTO alert_events (id, alert_id, project_id, value, threshold, metric, route, resolved)
                        VALUES (:id, :alert_id, :project_id, :value, :threshold, :metric, :route, false)
                    """),
                    {
                        "id": str(uuid.uuid4()),
                        "alert_id": alert_id,
                        "project_id": project_id,
                        "value": value,
                        "threshold": threshold,
                        "metric": metric,
                        "route": route or "all",
                    },
                )

                # Fire webhook
                if webhook_url:
                    fire_webhook.delay(
                        webhook_url=webhook_url,
                        alert_name=name,
                        metric=metric,
                        value=value,
                        threshold=threshold,
                        route=route,
                    )

                # Send email
                if email_to and settings.smtp_host:
                    send_alert_email.delay(
                        to=email_to,
                        alert_name=name,
                        metric=metric,
                        value=value,
                        threshold=threshold,
                    )

                fired += 1

    log.info("evaluate_all_alerts.done", fired=fired)
    return {"fired": fired}


@app.task(name="worker.fire_webhook", bind=True, max_retries=3)
@retry(stop=stop_after_attempt(3), wait=wait_exponential(multiplier=1, min=2, max=10))
def fire_webhook(
    self,
    webhook_url: str,
    alert_name: str,
    metric: str,
    value: float,
    threshold: float,
    route: Optional[str] = None,
):
    """POST a JSON payload to the configured webhook URL."""
    payload = {
        "source": "pulseboard",
        "alert": alert_name,
        "metric": metric,
        "value": value,
        "threshold": threshold,
        "route": route,
        "fired_at": datetime.now(tz=timezone.utc).isoformat(),
    }
    try:
        resp = httpx.post(webhook_url, json=payload, timeout=10)
        resp.raise_for_status()
        log.info("fire_webhook.ok", url=webhook_url, status=resp.status_code)
    except Exception as exc:
        log.error("fire_webhook.failed", url=webhook_url, error=str(exc))
        raise self.retry(exc=exc, countdown=30)


@app.task(name="worker.send_alert_email", bind=True, max_retries=2)
def send_alert_email(self, to: str, alert_name: str, metric: str, value: float, threshold: float):
    """Send an alert notification email via SMTP."""
    if not settings.smtp_host:
        return

    body = f"""
PulseBoard Alert Triggered: {alert_name}

Metric:    {metric}
Value:     {value:.4f}
Threshold: {threshold}
Fired at:  {datetime.now(tz=timezone.utc).isoformat()}

Review your dashboard to investigate.
"""
    msg = MIMEText(body)
    msg["Subject"] = f"[PulseBoard] Alert: {alert_name}"
    msg["From"] = settings.smtp_user
    msg["To"] = to

    try:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port) as smtp:
            smtp.ehlo()
            smtp.starttls()
            smtp.login(settings.smtp_user, settings.smtp_pass)
            smtp.sendmail(settings.smtp_user, [to], msg.as_string())
        log.info("send_alert_email.sent", to=to)
    except Exception as exc:
        log.error("send_alert_email.failed", to=to, error=str(exc))
        raise self.retry(exc=exc, countdown=60)


@app.task(name="worker.cleanup_old_data", bind=True)
def cleanup_old_data(self):
    """Delete traces and metrics older than 30 days."""
    with engine.begin() as conn:
        traces_result = conn.execute(
            text("DELETE FROM traces WHERE created_at < NOW() - INTERVAL '30 days'")
        )
        metrics_result = conn.execute(
            text("DELETE FROM metrics WHERE minute_bucket < NOW() - INTERVAL '30 days'")
        )
        events_result = conn.execute(
            text("DELETE FROM alert_events WHERE triggered_at < NOW() - INTERVAL '90 days'")
        )

    log.info(
        "cleanup_old_data.done",
        traces=traces_result.rowcount,
        metrics=metrics_result.rowcount,
        events=events_result.rowcount,
    )
    return {
        "traces_deleted": traces_result.rowcount,
        "metrics_deleted": metrics_result.rowcount,
        "events_deleted": events_result.rowcount,
    }
