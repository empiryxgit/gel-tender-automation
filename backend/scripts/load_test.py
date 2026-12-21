"""
Concurrent Load Test Runner for Gujarat Energy Tender Compliance Assistant.
Simulates 25+ concurrent authenticated users across core API endpoints and computes
throughput (req/s), HTTP error rate, and P50/P95/P99 latency metrics.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import json
import math
import statistics
import time
from typing import Any

import httpx

DEMO_USER_IDS = [
    'usr-super',
    'usr-senior',
    'usr-dept-elec',
    'usr-po-elec',
    'usr-po-mech',
    'usr-rev-proj',
    'usr-aud-fin',
]

WORKLOAD_ENDPOINTS = [
    '/api/v1/health/ready',
    '/api/v1/workflow/dashboard',
    '/api/v1/tenders',
    '/api/v1/knowledge',
    '/api/v1/bidders',
    '/api/v1/reports/compliance',
    '/metrics',
]


def _percentile(sorted_vals: list[float], pct: float) -> float:
    if not sorted_vals:
        return 0.0
    k = (len(sorted_vals) - 1) * (pct / 100.0)
    f = math.floor(k)
    c = math.ceil(k)
    if f == c:
        return sorted_vals[int(k)]
    return sorted_vals[f] * (c - k) + sorted_vals[c] * (k - f)


def run_concurrent_load_test(
    base_url: str = 'http://127.0.0.1:8000',
    concurrency: int = 30,
    requests_per_user: int = 6,
) -> dict[str, Any]:
    results: list[dict[str, Any]] = []
    t_suite_start = time.perf_counter()

    def _simulate_user(user_idx: int) -> list[dict[str, Any]]:
        uid = DEMO_USER_IDS[user_idx % len(DEMO_USER_IDS)]
        local_records: list[dict[str, Any]] = []
        with httpx.Client(base_url=base_url, timeout=15.0) as client:
            for step in range(requests_per_user):
                ep = WORKLOAD_ENDPOINTS[(user_idx + step) % len(WORKLOAD_ENDPOINTS)]
                # Procurement Officer & Auditor follow RBAC; exclude /reports/compliance only if denied
                headers = {'X-User-Id': uid}
                t0 = time.perf_counter()
                try:
                    resp = client.get(ep, headers=headers)
                    ms = (time.perf_counter() - t0) * 1000.0
                    local_records.append({'endpoint': ep, 'status': resp.status_code, 'ms': ms, 'ok': resp.status_code < 400})
                except Exception as exc:
                    ms = (time.perf_counter() - t0) * 1000.0
                    local_records.append({'endpoint': ep, 'status': 0, 'ms': ms, 'ok': False, 'error': str(exc)})
        return local_records

    with ThreadPoolExecutor(max_workers=concurrency) as pool:
        futs = [pool.submit(_simulate_user, idx) for idx in range(concurrency)]
        for fut in as_completed(futs):
            results.extend(fut.result())

    total_wall_sec = time.perf_counter() - t_suite_start
    latencies = sorted(r['ms'] for r in results)
    total_reqs = len(results)
    failed_reqs = [r for r in results if not r['ok']]
    err_rate_pct = round((len(failed_reqs) / total_reqs) * 100.0, 2) if total_reqs else 0.0

    return {
        'baseUrl': base_url,
        'concurrentUsers': concurrency,
        'requestsPerUser': requests_per_user,
        'totalRequests': total_reqs,
        'successfulRequests': total_reqs - len(failed_reqs),
        'failedRequests': len(failed_reqs),
        'errorRatePercent': err_rate_pct,
        'totalDurationSec': round(total_wall_sec, 3),
        'throughputReqPerSec': round(total_reqs / total_wall_sec, 2) if total_wall_sec > 0 else 0.0,
        'latencyMs': {
            'min': round(min(latencies), 2) if latencies else 0.0,
            'mean': round(statistics.mean(latencies), 2) if latencies else 0.0,
            'p50': round(_percentile(latencies, 50), 2),
            'p95': round(_percentile(latencies, 95), 2),
            'p99': round(_percentile(latencies, 99), 2),
            'max': round(max(latencies), 2) if latencies else 0.0,
        },
        'sampleFailures': failed_reqs[:5],
    }


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='GEL Compliance API Concurrent Load Test')
    parser.add_argument('--base-url', default='http://127.0.0.1:8000')
    parser.add_argument('--users', type=int, default=30)
    parser.add_argument('--requests-per-user', type=int, default=6)
    args = parser.parse_args()
    summary = run_concurrent_load_test(args.base_url, args.users, args.requests_per_user)
    print(json.dumps(summary, indent=2))
