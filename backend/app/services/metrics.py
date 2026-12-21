import os
import time
from typing import Any

import psutil
from prometheus_client import CONTENT_TYPE_LATEST, Counter, Gauge, Histogram, generate_latest
from sqlalchemy import text

from app.database import SessionLocal, engine

# ---------------------------------------------------------------------------
# HTTP & API Request Metrics
# ---------------------------------------------------------------------------
HTTP_REQUESTS_TOTAL = Counter(
    'gel_http_requests_total',
    'Total HTTP API requests processed by FastAPI',
    ['method', 'path', 'status_code'],
)

HTTP_ERRORS_TOTAL = Counter(
    'gel_http_errors_total',
    'Total HTTP error responses (4xx and 5xx)',
    ['method', 'path', 'status_class'],
)

HTTP_REQUEST_DURATION_SECONDS = Histogram(
    'gel_http_request_duration_seconds',
    'HTTP request latency distribution in seconds',
    ['method', 'path'],
    buckets=(0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0, 10.0),
)

# ---------------------------------------------------------------------------
# Compute, Container & Database Health Gauges
# ---------------------------------------------------------------------------
PROCESS_CPU_PERCENT = Gauge(
    'gel_process_cpu_percent',
    'Backend/Worker process CPU utilization percentage',
)

PROCESS_MEMORY_RSS_BYTES = Gauge(
    'gel_process_memory_rss_bytes',
    'Backend/Worker resident set size memory in bytes',
)

SYSTEM_CPU_PERCENT = Gauge(
    'gel_system_cpu_percent',
    'Host/container CPU utilization percentage',
)

SYSTEM_MEMORY_PERCENT = Gauge(
    'gel_system_memory_percent',
    'Host/container memory utilization percentage',
)

CONTAINER_HEALTH_STATUS = Gauge(
    'gel_container_health_status',
    'Container health status (1=healthy, 0=degraded)',
    ['service'],
)

DB_HEALTH_UP = Gauge(
    'gel_db_health_up',
    'Database connectivity status (1=up, 0=down)',
)

DB_POOL_CONNECTIONS_ACTIVE = Gauge(
    'gel_db_pool_connections_active',
    'Checked-out SQLAlchemy database pool connections',
)

DB_POOL_SIZE = Gauge(
    'gel_db_pool_size',
    'Configured SQLAlchemy database pool capacity',
)

DB_QUERY_LATENCY_SECONDS = Gauge(
    'gel_db_health_query_seconds',
    'Latency of database readiness SELECT 1 probe in seconds',
)

# ---------------------------------------------------------------------------
# Background Job & Document Processing Metrics
# ---------------------------------------------------------------------------
BACKGROUND_JOBS_TOTAL = Counter(
    'gel_background_jobs_total',
    'Total document extraction/indexing background jobs',
    ['owner_type', 'status'],
)

BACKGROUND_JOBS_IN_PROGRESS = Gauge(
    'gel_background_jobs_in_progress',
    'Currently executing background document extraction jobs',
)

BACKGROUND_JOB_DURATION_SECONDS = Histogram(
    'gel_background_job_duration_seconds',
    'Duration of background extraction jobs in seconds',
    ['owner_type'],
    buckets=(0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0, 15.0, 30.0),
)

DOCUMENT_PROCESSING_FAILURES_TOTAL = Counter(
    'gel_document_processing_failures_total',
    'Total document processing and OCR extraction failures',
    ['owner_type', 'reason'],
)

# ---------------------------------------------------------------------------
# RAG Latency, LLM Errors & Token Consumption Metrics
# ---------------------------------------------------------------------------
RAG_REQUESTS_TOTAL = Counter(
    'gel_rag_requests_total',
    'Total Urja Samvaad RAG requests by final outcome',
    ['status'],
)

RAG_RETRIEVAL_DURATION_SECONDS = Histogram(
    'gel_rag_retrieval_duration_seconds',
    'Vector + metadata retrieval latency in seconds',
    buckets=(0.01, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0),
)

RAG_TOTAL_DURATION_SECONDS = Histogram(
    'gel_rag_total_duration_seconds',
    'End-to-end RAG request latency in seconds',
    buckets=(0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0, 10.0),
)

LLM_ERRORS_TOTAL = Counter(
    'gel_llm_errors_total',
    'Total Azure OpenAI / LLM invocation errors',
    ['error_type'],
)

LLM_TOKENS_TOTAL = Counter(
    'gel_llm_tokens_total',
    'Estimated or reported LLM token consumption',
    ['token_type'],
)

_PROC = psutil.Process(os.getpid())


def normalize_metric_path(path: str) -> str:
    """Normalizes high-cardinality ID segments into stable route patterns for Prometheus."""
    if not path.startswith('/api/'):
        return path
    parts = [p for p in path.split('/') if p]
    normalized: list[str] = []
    for i, seg in enumerate(parts):
        if i >= 3 and (
            seg.startswith(('tnd-', 'kb-', 'bid-', 'fnd-', 'tsk-', 'usr-', 'role-', 'dept-'))
            or seg.isdigit()
        ):
            normalized.append('{id}')
        else:
            normalized.append(seg)
    return '/' + '/'.join(normalized)


def refresh_runtime_gauges(service_name: str = 'backend') -> dict[str, Any]:
    """Samples CPU, RAM, container health, and SQLAlchemy connection pool status."""
    proc_cpu = _PROC.cpu_percent(interval=None)
    mem_rss = _PROC.memory_info().rss
    sys_cpu = psutil.cpu_percent(interval=None)
    sys_mem = psutil.virtual_memory().percent

    PROCESS_CPU_PERCENT.set(proc_cpu)
    PROCESS_MEMORY_RSS_BYTES.set(mem_rss)
    SYSTEM_CPU_PERCENT.set(sys_cpu)
    SYSTEM_MEMORY_PERCENT.set(sys_mem)

    db_up = 0
    db_probe_sec = 0.0
    t0 = time.perf_counter()
    db = SessionLocal()
    try:
        db.execute(text('SELECT 1'))
        db_up = 1
    except Exception:
        db_up = 0
    finally:
        db_probe_sec = time.perf_counter() - t0
        db.close()

    DB_HEALTH_UP.set(db_up)
    DB_QUERY_LATENCY_SECONDS.set(round(db_probe_sec, 6))
    CONTAINER_HEALTH_STATUS.labels(service=service_name).set(1 if db_up == 1 else 0)

    pool = engine.pool
    active_conns = int(getattr(pool, 'checkedout', lambda: 0)()) if callable(getattr(pool, 'checkedout', None)) else 0
    pool_size = int(getattr(pool, 'size', lambda: 1)()) if callable(getattr(pool, 'size', None)) else 1
    DB_POOL_CONNECTIONS_ACTIVE.set(active_conns)
    DB_POOL_SIZE.set(pool_size)

    return {
        'service': service_name,
        'dbUp': bool(db_up),
        'dbProbeMs': round(db_probe_sec * 1000, 2),
        'dbPoolActive': active_conns,
        'dbPoolSize': pool_size,
        'processCpuPercent': round(proc_cpu, 2),
        'processMemoryMb': round(mem_rss / (1024 * 1024), 2),
        'systemCpuPercent': round(sys_cpu, 2),
        'systemMemoryPercent': round(sys_mem, 2),
    }


def render_prometheus_metrics(service_name: str = 'backend') -> tuple[bytes, str]:
    refresh_runtime_gauges(service_name=service_name)
    return generate_latest(), CONTENT_TYPE_LATEST
