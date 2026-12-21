from pathlib import Path

from fastapi.testclient import TestClient

from app.database import Base, SessionLocal, engine
from app.main import app
from tests.test_seed_fixtures import seed_test_fixtures


def test_phase6_db_dashboards_tasks_tender_assignment_reports_and_rbac():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_test_fixtures(db)
    finally:
        db.close()

    with TestClient(app) as client:
        # 1. Senior Officer Dashboard (scoped to usr-senior's 4 supervised depts: elec, mech, proj, proc)
        sen_res = client.get(
            '/api/v1/workflow/dashboard?today_override=2026-12-21',
            headers={'X-User-Id': 'usr-senior'},
        )
        assert sen_res.status_code == 200, sen_res.text
        sen_data = sen_res.json()
        assert sen_data['calculationBasis'] == 'database_workflow_states'
        assert sen_data['kpis']['totalDepartments'] == 4
        assert sen_data['kpis']['totalTenders'] == 2
        assert sen_data['kpis']['overdueTasks'] == 3  # tsk-373-1 (12-19), tsk-369-1 (12-20), tsk-369-2 (Escalated)
        assert sen_data['kpis']['criticalFindings'] >= 3

        # Procurement Officer MUST NOT be able to view Department Report / Audit Report (403)
        po_audit_deny = client.get('/api/v1/reports/audit', headers={'X-User-Id': 'usr-po-elec'})
        assert po_audit_deny.status_code == 403

        # Mechanical Officer cannot query Procurement department dashboard (403)
        mech_deny = client.get('/api/v1/workflow/dashboard?department_id=dept-proc', headers={'X-User-Id': 'usr-po-mech'})
        assert mech_deny.status_code == 403

        # 2. Assign a Tender to Electrical Department -> verify DB progress updates cleanly
        elec_before = next(dp for dp in sen_data['departmentProgress'] if dp['departmentId'] == 'dept-elec')
        proc_before = next(dp for dp in sen_data['departmentProgress'] if dp['departmentId'] == 'dept-proc')
        assert elec_before['totalTenders'] == 0
        assert proc_before['totalTenders'] == 1

        assign_res = client.patch(
            '/api/v1/workflow/tenders/tnd-373449/assign',
            headers={'X-User-Id': 'usr-dept-elec'},
            json={'departmentId': 'dept-elec', 'assignedOfficer': 'Devendra Solanki', 'note': 'Assigned to Electrical I&M'},
        )
        assert assign_res.status_code == 200, assign_res.text
        assert assign_res.json()['departmentId'] == 'dept-elec'

        sen_after_assign = client.get(
            '/api/v1/workflow/dashboard?today_override=2026-12-21',
            headers={'X-User-Id': 'usr-senior'},
        ).json()
        elec_after = next(dp for dp in sen_after_assign['departmentProgress'] if dp['departmentId'] == 'dept-elec')
        proc_after = next(dp for dp in sen_after_assign['departmentProgress'] if dp['departmentId'] == 'dept-proc')
        assert elec_after['totalTenders'] == 1
        assert elec_after['analysisProgressPct'] == 100  # Real DB analysis_status of tnd-373449
        assert proc_after['totalTenders'] == 0

        # 3. Create Overdue Task -> Verify Overdue Count Increments -> Complete Task -> Verify Decrements
        create_tsk = client.post(
            '/api/v1/workflow/tasks',
            headers={'X-User-Id': 'usr-dept-elec'},
            json={
                'departmentId': 'dept-elec',
                'tenderId': 'tnd-373449',
                'title': 'Review Electrical BQC Earthing & Enclosure IP65 Clause',
                'assignee': 'Pooja Nair',
                'dueDate': '2026-12-18',  # Strictly before 2026-12-21 -> Overdue!
                'priority': 'Urgent',
            },
        )
        assert create_tsk.status_code == 201, create_tsk.text
        new_tsk_id = create_tsk.json()['task']['id']

        dash_with_overdue = client.get(
            '/api/v1/workflow/dashboard?department_id=dept-elec&today_override=2026-12-21',
            headers={'X-User-Id': 'usr-dept-elec'},
        ).json()
        assert dash_with_overdue['kpis']['overdueTasks'] == 1

        # Complete the overdue task
        done_tsk = client.patch(
            f'/api/v1/workflow/tasks/{new_tsk_id}/status',
            headers={'X-User-Id': 'usr-po-elec'},
            json={'status': 'Completed'},
        )
        assert done_tsk.status_code == 200
        assert done_tsk.json()['task']['isOverdue'] is False

        dash_after_complete = client.get(
            '/api/v1/workflow/dashboard?department_id=dept-elec&today_override=2026-12-21',
            headers={'X-User-Id': 'usr-dept-elec'},
        ).json()
        assert dash_after_complete['kpis']['overdueTasks'] == 0

        # 4. Escalation workflow by Department Head
        esc_res = client.post(
            '/api/v1/workflow/departments/dept-elec/escalate',
            headers={'X-User-Id': 'usr-dept-elec'},
            json={'reason': 'Critical W&M Legal Metrology clarification past SLA', 'tenderId': 'tnd-373449'},
        )
        assert esc_res.status_code == 201
        assert esc_res.json()['task']['status'] == 'Escalated'

        # 5. All 5 Reports (JSON + CSV) & Auditor Read-Only Verification
        for rtype in ('compliance', 'bidder', 'department', 'review-history', 'audit'):
            r_json = client.get(f'/api/v1/reports/{rtype}', headers={'X-User-Id': 'usr-senior'})
            assert r_json.status_code == 200, f'Report {rtype} failed: {r_json.text}'
            body = r_json.json()
            assert body['calculationBasis'] == 'database_workflow_states'
            assert body['rowCount'] >= 1

        # Auditor CAN inspect compliance & audit CSV (authorized depts), and Reviewer can review finding
        aud_csv = client.get('/api/v1/reports/audit?format=csv', headers={'X-User-Id': 'usr-aud-fin'})
        assert aud_csv.status_code == 200
        assert 'Exported Audit Activity Report' in aud_csv.text or 'Timestamp' in aud_csv.text
        assert 'text/csv' in aud_csv.headers['content-type']

        # Reviewer cannot delete tasks (HTTP 403)
        rev_del_deny = client.delete(f'/api/v1/workflow/tasks/{new_tsk_id}', headers={'X-User-Id': 'usr-rev-proj'})
        assert rev_del_deny.status_code == 403
