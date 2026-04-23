# Acceptance Report

- Date: 2026-04-23T21:23:41.765Z
- API: http://localhost:4000/api
- Web: http://localhost:5173
- Result: PASS

## Acceptance Criteria

| Criterion | Status | Evidence |
| --- | --- | --- |
| Deployment | PASS | Health, readiness, web shell and metrics probes answered from the running compose environment. |
| Primary setup <= 2 hours | PASS | Owner first-run wizard completed in 0.7s during the rehearsal. |
| Time-to-first-value <= 1 workday | PASS | First real warehouse operation completed in 1.3s from owner login. |
| Android / offline continuity | PASS | Offline sync batch with task status update and operation replay was acknowledged end-to-end. |
| 1C integration | PASS | 1C mock connector completed catalog import, document import and fact export jobs. |
| Audit trail | PASS | Filtered audit and CSV export returned the documented warehouse movement. |
| Security baseline | PASS | Readiness/metrics endpoints, password policy and refresh rotation are covered by stage-12 integration tests. |
| Operations / runbooks / DR | PASS | Backup bytes: 1509609, restore DB: sklad_start_restore_check, elapsed: 4s |
| Support / onboarding / pilot docs | PASS | Release runbook, backup runbook, acceptance criteria and pilot checklist are present in docs. |

## Step Results

### 1. Platform readiness and web shell

- Status: PASS
- Started: 2026-04-23T21:23:39.997Z
- Finished: 2026-04-23T21:23:40.175Z
- Duration: 0.2s
- Evidence:
```json
{
  "health": {
    "status": "ok",
    "service": "sklad-start-api",
    "version": "0.12.0",
    "environment": "development",
    "now": "2026-04-23T21:23:40.089Z",
    "uptimeSeconds": 19
  },
  "readiness": {
    "status": "ready",
    "service": "sklad-start-api",
    "version": "0.12.0",
    "environment": "development",
    "now": "2026-04-23T21:23:40.119Z",
    "uptimeSeconds": 19,
    "checks": {
      "database": "ok",
      "migrationsApplied": 10,
      "dbPool": {
        "total": 6,
        "idle": 6,
        "waiting": 0
      }
    }
  },
  "routesChecked": 7,
  "docs": [
    "docs/release-runbook.md",
    "docs/backup-restore-runbook.md",
    "docs/acceptance-criteria.md",
    "docs/pilot-checklist.md",
    "docs/stage-12-report.md"
  ]
}
```

### 2. Tenant provisioning for pilot rehearsal

- Status: PASS
- Started: 2026-04-23T21:23:40.176Z
- Finished: 2026-04-23T21:23:40.402Z
- Duration: 0.2s
- Evidence:
```json
{
  "tenantId": "d53aa586-549c-4416-bc32-cbd0a0dde254",
  "warehouseId": "a471b732-99c2-4c07-8a25-dbafbeebfdb6",
  "ownerId": "16b3ceb4-0fbc-4ee2-8779-5336df047a9f",
  "ownerEmail": "owner-MOBZNZOCA827@pilot.local",
  "ownerPassword": "owner1234"
}
```

### 3. Owner first-run setup wizard

- Status: PASS
- Started: 2026-04-23T21:23:40.403Z
- Finished: 2026-04-23T21:23:40.737Z
- Duration: 0.3s
- Evidence:
```json
{
  "ownerEmail": "owner-MOBZNZOCA827@pilot.local",
  "setupStatus": "completed",
  "setupDurationSeconds": 0.2
}
```

### 4. Admin dashboard access after setup

- Status: PASS
- Started: 2026-04-23T21:23:40.737Z
- Finished: 2026-04-23T21:23:40.919Z
- Duration: 0.2s
- Evidence:
```json
{
  "adminEmail": "admin-mobznzoca827@pilot.local",
  "skuCount": 1,
  "nextActions": 1
}
```

### 5. Catalog preview and import with partial success

- Status: PASS
- Started: 2026-04-23T21:23:40.920Z
- Finished: 2026-04-23T21:23:40.964Z
- Duration: 0s
- Evidence:
```json
{
  "previewSummary": {
    "total": 3,
    "ready": 2,
    "accepted": 0,
    "rejected": 1,
    "create": 1,
    "update": 1
  },
  "importSummary": {
    "total": 3,
    "ready": 0,
    "accepted": 2,
    "rejected": 1,
    "create": 1,
    "update": 1
  },
  "importedSkuId": "797fa779-e5fd-4e0c-994e-52fce6680140"
}
```

### 6. Location bulk generation

- Status: PASS
- Started: 2026-04-23T21:23:40.965Z
- Finished: 2026-04-23T21:23:40.980Z
- Duration: 0s
- Evidence:
```json
{
  "zone": "ZA827",
  "summary": {
    "generated": 4,
    "created": 4,
    "rejected": 0
  }
}
```

### 7. Team management and worker creation

- Status: PASS
- Started: 2026-04-23T21:23:40.980Z
- Finished: 2026-04-23T21:23:41.283Z
- Duration: 0.3s
- Evidence:
```json
{
  "workerId": "8abe5967-d0ba-4fbb-9f0f-726873fb329d",
  "workerEmail": "worker-mobznzoca827@pilot.local"
}
```

### 8. Inbound, putaway and transfer flow

- Status: PASS
- Started: 2026-04-23T21:23:41.288Z
- Finished: 2026-04-23T21:23:41.347Z
- Duration: 0.1s
- Evidence:
```json
{
  "movementIds": [
    "8195b164-e733-4235-aad0-016f97d2e773",
    "92201f08-22e2-48f0-890e-c24e2be6279a",
    "16fabbf4-0848-46c7-af2b-0a9c481b7b38"
  ],
  "balances": {
    "receiving": 2,
    "storageA": 3,
    "storageB": 2
  }
}
```

### 9. Worker pick flow from bootstrap to confirmation

- Status: PASS
- Started: 2026-04-23T21:23:41.347Z
- Finished: 2026-04-23T21:23:41.407Z
- Duration: 0.1s
- Evidence:
```json
{
  "taskId": "897873ff-ec2b-44ac-a1a1-671c24acd589",
  "movementId": "98a69575-6574-40e8-adb1-59a0c6360fb4",
  "balances": {
    "sourceAfterPick": 1,
    "stagingAfterPick": 2
  }
}
```

### 10. Offline sync queue replay and recovery

- Status: PASS
- Started: 2026-04-23T21:23:41.407Z
- Finished: 2026-04-23T21:23:41.481Z
- Duration: 0.1s
- Evidence:
```json
{
  "batchId": "86d691eb-b2b7-44a3-9bfb-4e770ac32325",
  "acked": 2,
  "sourceAfterSync": 0,
  "stagingAfterSync": 3
}
```

### 11. Inventory session lifecycle and discrepancy reconciliation

- Status: PASS
- Started: 2026-04-23T21:23:41.481Z
- Finished: 2026-04-23T21:23:41.585Z
- Duration: 0.1s
- Evidence:
```json
{
  "sessionId": "c62f0855-8f8b-463b-8e1c-024b83c234d7",
  "lineId": "ed996d74-69cb-4fbc-a42c-1441cbfadd77",
  "discrepancyDelta": 1,
  "adjustedQuantity": 4
}
```

### 12. Label generation and artifact download

- Status: PASS
- Started: 2026-04-23T21:23:41.585Z
- Finished: 2026-04-23T21:23:41.621Z
- Duration: 0s
- Evidence:
```json
{
  "artifactId": "f01d43e5-5df1-44ab-b7ac-3ed67cc77698",
  "sizeBytes": 1300
}
```

### 13. 1C connector exchange flow

- Status: PASS
- Started: 2026-04-23T21:23:41.621Z
- Finished: 2026-04-23T21:23:41.713Z
- Duration: 0.1s
- Evidence:
```json
{
  "catalogJobId": "7a03c60a-3552-4c27-8cf7-d198f646917b",
  "documentJobId": "51658b5a-2280-48e8-a2fd-2ad67563520b",
  "exportJobId": "6b895dad-a9ab-493b-9c04-f590b0bc26be",
  "factsSent": 3
}
```

### 14. Owner audit filters and reporting exports

- Status: PASS
- Started: 2026-04-23T21:23:41.713Z
- Finished: 2026-04-23T21:23:41.764Z
- Duration: 0.1s
- Evidence:
```json
{
  "auditRows": 1,
  "discrepancyCount": 1,
  "pendingTasksCount": 1,
  "negativeBalancesCount": 0
}
```

