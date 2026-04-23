import { useEffect, useMemo, useState } from "react";
import { api, LocationItem, StockItem } from "../lib/api";
import { useSession } from "../lib/session";
import { InventorySessionsPanel } from "../components/InventorySessionsPanel";

export function StockPage() {
  const { user } = useSession();
  const [rows, setRows] = useState<StockItem[]>([]);
  const [locations, setLocations] = useState<LocationItem[]>([]);
  const [search, setSearch] = useState("");
  const [locationId, setLocationId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const stockSummary = useMemo(
    () => ({
      rows: rows.length,
      totalUnits: rows.reduce((sum, row) => sum + row.quantity, 0),
      locations: new Set(rows.map((row) => row.location.id)).size
    }),
    [rows]
  );

  const load = async () => {
    try {
      setLoading(true);
      setError("");
      const [stockRows, locationRows] = await Promise.all([
        api.getStock({ search, locationId: locationId || undefined }),
        api.getLocations()
      ]);
      setRows(stockRows);
      setLocations(locationRows);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось загрузить остатки");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const exportCsv = async () => {
    try {
      const blob = await api.downloadStockCsv();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "stock-export.csv";
      link.click();
      URL.revokeObjectURL(url);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось выгрузить CSV");
    }
  };

  return (
    <div className="page-stack">
      <section className="page-hero surface-hero">
        <div className="hero-main">
          <div className="brand-kicker">Остатки</div>
          <h2>{user?.role === "worker" ? "Быстрая сверка по товару и ячейке прямо во время смены" : "Где лежит товар и сколько его осталось прямо сейчас"}</h2>
          <p className="hero-text">
            {user?.role === "worker"
              ? "После подтверждения товара можно сразу проверить ячейку, остаток и не переключаться в owner-контур."
              : "Поиск работает по названию, артикулу, штрихкоду и коду ячейки. Для быстрой сверки можно сразу выгрузить свежий CSV."}
          </p>
        </div>
        <div className="hero-side">
          {user?.role !== "worker" ? (
            <button className="ghost-button" onClick={() => void exportCsv()}>
              Выгрузить CSV
            </button>
          ) : (
            <div className="mini-metric-stack">
              <div className="mini-metric"><span>Строк</span><strong>{stockSummary.rows}</strong></div>
              <div className="mini-metric"><span>Единиц</span><strong>{stockSummary.totalUnits}</strong></div>
              <div className="mini-metric"><span>Ячеек</span><strong>{stockSummary.locations}</strong></div>
            </div>
          )}
        </div>
      </section>

      <section className="surface-card toolbar-card">
        <label className="field compact">
          <span>Поиск</span>
          <input
            className="input"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="SKU, штрихкод, ячейка"
          />
        </label>
        <label className="field compact">
          <span>Адрес</span>
          <select className="input" value={locationId} onChange={(event) => setLocationId(event.target.value)}>
            <option value="">Все адреса</option>
            {locations.map((location) => (
              <option key={location.id} value={location.id}>
                {location.code}
              </option>
            ))}
          </select>
        </label>
        <button className="primary-button" onClick={() => void load()}>
          Применить
        </button>
      </section>

      {error ? <div className="notice error">{error}</div> : null}

      {user?.role !== "worker" ? <InventorySessionsPanel onInventoryApplied={load} /> : null}

      <section className="surface-card">
        {loading ? (
          <div className="empty-state">Собираем остатки по адресам...</div>
        ) : rows.length === 0 ? (
          <div className="empty-state">По текущим фильтрам ничего не найдено.</div>
        ) : (
          <div className="inventory-grid">
            {rows.map((row) => (
              <article key={row.id} className="inventory-card">
                <div className="section-heading">
                  <div>
                    <h3>{row.sku.name}</h3>
                    <p className="muted">{row.sku.skuCode} · {row.sku.barcode}</p>
                  </div>
                  <div className="quantity-badge">
                    {row.quantity} {row.sku.unit}
                  </div>
                </div>

                <div className="inventory-meta">
                  <span>Ячейка: {row.location.code}</span>
                  <span>Обновлено: {new Date(row.updatedAt).toLocaleString("ru-RU")}</span>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
