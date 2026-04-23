import assert from "node:assert/strict";
import test from "node:test";
import { mapOnecCatalogItems, mapOnecDocuments } from "../services/onec";

test("onec catalog mapping supports alias-based payloads", () => {
  const mapped = mapOnecCatalogItems(
    [
      {
        Ref: "CAT-001",
        Code: "onec-box-01",
        EAN13: "4607000011001",
        Description: "Коробка из 1С",
        Unit: "шт",
        MinBalance: 7
      }
    ],
    {
      fieldAliases: {
        catalog: {
          externalId: ["Ref"],
          skuCode: ["Code"],
          barcode: ["EAN13"],
          name: ["Description"],
          unit: ["Unit"],
          reorderPoint: ["MinBalance"]
        }
      }
    }
  );

  assert.equal(mapped.rejected.length, 0);
  assert.equal(mapped.accepted.length, 1);
  assert.equal(mapped.accepted[0]?.externalId, "CAT-001");
  assert.equal(mapped.accepted[0]?.payload.skuCode, "ONEC-BOX-01");
  assert.equal(mapped.accepted[0]?.payload.barcode, "4607000011001");
  assert.equal(mapped.accepted[0]?.payload.reorderPoint, 7);
});

test("onec document mapping normalizes receipt and transfer documents", () => {
  const mapped = mapOnecDocuments([
    {
      Ref: "DOC-001",
      Number: "UPD-77",
      Date: "2026-04-23",
      Type: "receipt",
      Code: "BOX-001",
      Quantity: 5,
      TargetLocationCode: "RCV-01",
      Counterparty: "ООО Поставщик"
    },
    {
      Ref: "DOC-002",
      Number: "TRF-88",
      Date: "2026-04-23",
      Type: "transfer",
      Barcode: "4607000000017",
      Quantity: 2,
      SourceLocationCode: "A-01-01",
      TargetLocationCode: "PACK-01"
    }
  ]);

  assert.equal(mapped.rejected.length, 0);
  assert.equal(mapped.accepted.length, 2);

  assert.equal(mapped.accepted[0]?.documentType, "receipt");
  assert.equal(mapped.accepted[0]?.documentNumber, "UPD-77");
  assert.equal(mapped.accepted[0]?.targetLocationCode, "RCV-01");

  assert.equal(mapped.accepted[1]?.documentType, "transfer");
  assert.equal(mapped.accepted[1]?.barcode, "4607000000017");
  assert.equal(mapped.accepted[1]?.sourceLocationCode, "A-01-01");
  assert.equal(mapped.accepted[1]?.targetLocationCode, "PACK-01");
});

test("onec document mapping rejects unsupported document types with a clear message", () => {
  const mapped = mapOnecDocuments([
    {
      Number: "INV-01",
      Type: "inventory",
      Code: "BOX-001",
      Quantity: 1,
      TargetLocationCode: "RCV-01"
    }
  ]);

  assert.equal(mapped.accepted.length, 0);
  assert.equal(mapped.rejected.length, 1);
  assert.equal(mapped.rejected[0]?.code, "document_type_unsupported");
});
