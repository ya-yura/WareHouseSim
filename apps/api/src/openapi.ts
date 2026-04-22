export const openApiSpec = {
  openapi: "3.1.0",
  info: {
    title: "Sklad Start API",
    version: "0.3.0",
    description: "Contract skeleton for the current MVP backend surface with auth, RBAC and setup flow."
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
    "/api/dashboard": {
      get: {
        summary: "Owner or admin dashboard aggregates",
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
    "/api/skus/import": {
      post: {
        summary: "Bulk import SKU catalog",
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
    "/api/tasks": {
      get: {
        summary: "List tasks",
        security: [{ bearerAuth: [] }]
      },
      post: {
        summary: "Create task",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/tasks/{id}/status": {
      patch: {
        summary: "Transition task status",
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
    "/api/worker/bootstrap": {
      get: {
        summary: "Worker mobile bootstrap payload",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/operations": {
      post: {
        summary: "Execute warehouse operation",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/audit": {
      get: {
        summary: "List audit events",
        security: [{ bearerAuth: [] }]
      }
    },
    "/api/integrations/onec/catalog": {
      post: {
        summary: "Import catalog from 1C-like payload",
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
