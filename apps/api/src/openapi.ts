export const openApiSpec = {
  openapi: "3.1.0",
  info: {
    title: "Sklad Start API",
    version: "0.12.0",
    description:
      "Contract skeleton for the current MVP backend surface with auth, RBAC, dashboard, analytics hub, inbound flows, labels, reporting, inventory reconciliation, offline-first worker sync, 1C exchange jobs and stage-12 operations endpoints."
  },
  servers: [
    {
      url: "http://localhost:4000",
      description: "Local API"
    }
  ],
  paths: {
    "/api/health": {
      get: {
        summary: "Health check"
      }
    },
    "/api/readiness": {
      get: {
        summary: "Readiness probe with database connectivity and migration state"
      }
    },
    "/api/metrics": {
      get: {
        summary: "Prometheus-compatible service and business metrics"
      }
    },
    "/api/openapi.json": {
      get: {
        summary: "OpenAPI skeleton"
      }
    },
    "/api/auth/login": {
      post: {
        summary: "Login with email and password"
      }
    },
    "/api/auth/me": {
      get: {
        summary: "Get current user profile",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/auth/refresh": {
      post: {
        summary: "Refresh access token from secure refresh session"
      }
    },
    "/api/auth/logout": {
      post: {
        summary: "Revoke refresh session and logout"
      }
    },
    "/api/setup/state": {
      get: {
        summary: "Get tenant first-run setup state",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/setup/complete": {
      post: {
        summary: "Complete owner first-run wizard",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/warehouse": {
      get: {
        summary: "Get current warehouse settings",
        security: [{ bearerAuth: [] }]
      },
      patch: {
        summary: "Update current warehouse settings",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/dashboard": {
      get: {
        summary: "Owner or admin dashboard aggregates",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/analytics": {
      get: {
        summary: "Owner or admin analytics overview with filters, slices and live operational snapshot",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/analytics/export": {
      get: {
        summary: "Export filtered raw analytics events to CSV",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/analytics/events": {
      post: {
        summary: "Record authenticated web-side UX or custom analytics event",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/skus": {
      get: {
        summary: "List SKUs",
        security: [{ bearerAuth: [] }]
      },
      post: {
        summary: "Create SKU",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/skus/{id}": {
      patch: {
        summary: "Update SKU card, barcodes and status",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/skus/import/preview": {
      post: {
        summary: "Preview SKU import with validation report",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/skus/import": {
      post: {
        summary: "Bulk import SKU catalog with partial success and reject report",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/skus/lookup/{barcodeOrCode}": {
      get: {
        summary: "Resolve SKU by barcode or SKU code",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/locations": {
      get: {
        summary: "List locations",
        security: [{ bearerAuth: [] }]
      },
      post: {
        summary: "Create location",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/locations/{id}": {
      patch: {
        summary: "Update location card and active flag",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/locations/bulk-generate": {
      post: {
        summary: "Generate warehouse locations from zone/row/shelf/bin template",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/users": {
      get: {
        summary: "List users",
        security: [{ bearerAuth: [] }]
      },
      post: {
        summary: "Create user",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/users/{id}": {
      patch: {
        summary: "Update user profile, role, status or password",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/tasks": {
      get: {
        summary: "List tasks",
        security: [{ bearerAuth: [] }]
      },
      post: {
        summary: "Create task with optional receipt document metadata",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/tasks/{id}/status": {
      patch: {
        summary: "Transition task status, including worker start and manager cancellation flows",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/stock": {
      get: {
        summary: "List stock balances",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/stock/export": {
      get: {
        summary: "Export stock balances to CSV",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/labels": {
      post: {
        summary: "Generate label PDF artifact for selected SKUs",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/artifacts": {
      get: {
        summary: "List generated artifacts such as label PDFs",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/artifacts/{id}/download": {
      get: {
        summary: "Download a previously generated artifact",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/inventory/sessions": {
      get: {
        summary: "List inventory sessions",
        security: [{ bearerAuth: [] }]
      },
      post: {
        summary: "Create full or cycle inventory session",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/inventory/sessions/{id}": {
      get: {
        summary: "Get inventory session details and count lines",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/inventory/sessions/{id}/start": {
      post: {
        summary: "Start draft inventory session",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/inventory/sessions/{id}/pause": {
      post: {
        summary: "Pause active inventory session",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/inventory/sessions/{id}/resume": {
      post: {
        summary: "Resume paused inventory session",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/inventory/sessions/{id}/close": {
      post: {
        summary: "Close inventory session with transactional reconciliation",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/inventory/sessions/{id}/lines/{lineId}/count": {
      post: {
        summary: "Store counted quantity for inventory line",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/inventory/discrepancies": {
      get: {
        summary: "List closed discrepancy lines for owner review",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/worker/bootstrap": {
      get: {
        summary: "Worker mobile bootstrap payload for My Shift flow",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/operations": {
      post: {
        summary: "Execute idempotent warehouse operation with stock and audit updates",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/sync/batches": {
      post: {
        summary: "Submit offline worker sync batch with checkpoint, acknowledgements and retryable/conflict feedback",
        security: [{ bearerAuth: [] }]
      },
      get: {
        summary: "List recent sync batches for owner or admin diagnostics",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/audit": {
      get: {
        summary: "List audit events",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/audit/export": {
      get: {
        summary: "Export filtered audit history to CSV",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/reports/overview": {
      get: {
        summary: "Get owner reporting overview for discrepancies, pending tasks and negative balances",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/reports/discrepancies/export": {
      get: {
        summary: "Export discrepancy report to CSV",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/reports/pending_tasks/export": {
      get: {
        summary: "Export pending task report to CSV",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/reports/negative_balances/export": {
      get: {
        summary: "Export negative balances report to CSV",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/integrations/onec/catalog": {
      post: {
        summary: "Import 1C catalog payload into SKU catalog through integration job",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/integrations/onec/documents": {
      post: {
        summary: "Import 1C warehouse documents into receipt or transfer tasks",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/integrations/onec/endpoint": {
      get: {
        summary: "Get current 1C connector settings",
        security: [{ bearerAuth: [] }]
      },
      patch: {
        summary: "Update 1C connector transport and retry settings",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/integrations/onec/facts/export": {
      post: {
        summary: "Export receipt, transfer and inventory adjustment facts through 1C connector job",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/integrations/onec/stock": {
      get: {
        summary: "Export stock snapshot for 1C",
        security: [{ bearerAuth: [] }]
      },
      post: {
        summary: "Import stock snapshot from 1C",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/integrations/onec/movements": {
      get: {
        summary: "Export recent movements for 1C",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/integrations/jobs": {
      get: {
        summary: "List recent integration jobs with retry and dead-letter state",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/integrations/jobs/{id}/retry": {
      post: {
        summary: "Retry failed or manual-retry integration job",
        security: [{ bearerAuth: [] }]
      }
    }
  },
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT"
      }
    }
  }
} as const;
