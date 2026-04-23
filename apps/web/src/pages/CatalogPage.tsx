import { FormEvent, useEffect, useState } from "react";
import { api, ArtifactItem, LocationItem, Role, skuUnits, SkuItem, UserItem, WarehouseSettings } from "../lib/api";
import { useSession } from "../lib/session";

const locationKindLabel: Record<LocationItem["kind"], string> = {
  receiving: "Приемка",
  storage: "Хранение",
  picking: "Отбор",
  staging: "Буфер / отгрузка"
};

const userRoleLabel: Record<UserItem["role"], string> = {
  owner: "Владелец",
  admin: "Администратор",
  worker: "Кладовщик"
};

const emptySkuForm = {
  skuCode: "",
  barcode: "",
  barcodesText: "",
  name: "",
  unit: "шт",
  reorderPoint: 0,
  active: true,
  markable: false
};

const emptyLocationForm = {
  code: "",
  name: "",
  kind: "storage" as LocationItem["kind"],
  zone: "A",
  active: true
};

const emptyUserForm = {
  fullName: "",
  email: "",
  phone: "",
  password: "",
  role: "worker" as Role,
  status: "active" as UserItem["status"]
};

const emptyBulkLocationForm = {
  zone: "B",
  kind: "storage" as LocationItem["kind"],
  rowFrom: 1,
  rowTo: 2,
  shelfFrom: 1,
  shelfTo: 2,
  binFrom: 1,
  binTo: 3,
  rowPad: 2,
  shelfPad: 2,
  binPad: 2,
  separator: "-",
  namePrefix: "Ячейка"
};

const emptyLabelForm = {
  title: "",
  format: "A4" as "A4" | "A6",
  copies: 1,
  skuIds: [] as string[]
};

function parseBarcodes(text: string) {
  return text
    .split(/[\n\r|;,]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function formatAdditionalBarcodes(item: SkuItem) {
  return item.barcodes
    .filter((barcode) => !barcode.isPrimary)
    .map((barcode) => barcode.code)
    .join(", ");
}

function canEditUser(actorRole: Role | undefined, actorId: string | undefined, target: UserItem) {
  if (!actorRole) {
    return false;
  }

  if (actorRole === "owner") {
    return target.role !== "owner" || target.id === actorId;
  }

  return actorRole === "admin" && target.role === "worker";
}

export function CatalogPage() {
  const { user } = useSession();
  const canManageMasterData = user?.role === "owner" || user?.role === "admin";
  const canManageWarehouse = user?.role === "owner";
  const [warehouse, setWarehouse] = useState<WarehouseSettings | null>(null);
  const [warehouseForm, setWarehouseForm] = useState({ name: "", code: "", timezone: "Europe/Moscow" });
  const [bulkLocationForm, setBulkLocationForm] = useState(emptyBulkLocationForm);
  const [bulkNotice, setBulkNotice] = useState("");
  const [skus, setSkus] = useState<SkuItem[]>([]);
  const [locations, setLocations] = useState<LocationItem[]>([]);
  const [users, setUsers] = useState<UserItem[]>([]);
  const [labelArtifacts, setLabelArtifacts] = useState<ArtifactItem[]>([]);
  const [skuEditorId, setSkuEditorId] = useState<string | null>(null);
  const [skuForm, setSkuForm] = useState(emptySkuForm);
  const [labelForm, setLabelForm] = useState(emptyLabelForm);
  const [locationEditorId, setLocationEditorId] = useState<string | null>(null);
  const [locationForm, setLocationForm] = useState(emptyLocationForm);
  const [userEditorId, setUserEditorId] = useState<string | null>(null);
  const [userForm, setUserForm] = useState(emptyUserForm);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const userRoleOptions =
    userEditorId && userForm.role === "owner"
      ? ["owner"]
      : user?.role === "owner"
        ? ["admin", "worker"]
        : ["worker"];

  const load = async () => {
    try {
      setError("");
      const [warehouseRow, skuRows, locationRows, userRows] = await Promise.all([
        api.getWarehouse(),
        api.getSkus(),
        api.getLocations(),
        api.getUsers()
      ]);
      const artifactRows = await api.getArtifacts({ kind: "label_pdf", limit: 12 });
      setWarehouse(warehouseRow);
      setWarehouseForm({
        name: warehouseRow.name,
        code: warehouseRow.code,
        timezone: warehouseRow.timezone
      });
      setSkus(skuRows);
      setLocations(locationRows);
      setUsers(userRows);
      setLabelArtifacts(artifactRows);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось загрузить основу склада");
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const openSkuEditor = (item?: SkuItem) => {
    setSkuEditorId(item?.id ?? null);
    if (item) {
      setLabelForm((previous) => ({
        ...previous,
        skuIds: previous.skuIds.includes(item.id) ? previous.skuIds : [item.id]
      }));
    }
    setSkuForm(
      item
        ? {
            skuCode: item.skuCode,
            barcode: item.barcode,
            barcodesText: formatAdditionalBarcodes(item),
            name: item.name,
            unit: item.unit,
            reorderPoint: item.reorderPoint,
            active: item.active,
            markable: item.markable
          }
        : emptySkuForm
    );
  };

  const openLocationEditor = (item?: LocationItem) => {
    setLocationEditorId(item?.id ?? null);
    setLocationForm(
      item
        ? {
            code: item.code,
            name: item.name,
            kind: item.kind,
            zone: item.zone,
            active: item.active
          }
        : emptyLocationForm
    );
  };

  const openUserEditor = (item?: UserItem) => {
    setUserEditorId(item?.id ?? null);
    setUserForm(
      item
        ? {
            fullName: item.fullName,
            email: item.email,
            phone: item.phone ?? "",
            password: "",
            role: item.role,
            status: item.status
          }
        : emptyUserForm
    );
  };

  const saveWarehouse = async (event: FormEvent) => {
    event.preventDefault();
    if (!canManageWarehouse) {
      return;
    }

    try {
      setError("");
      const updated = await api.updateWarehouse(warehouseForm);
      setWarehouse(updated);
      setNotice("Параметры склада обновлены");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось обновить склад");
    }
  };

  const saveSku = async (event: FormEvent) => {
    event.preventDefault();

    try {
      setError("");
      const payload = {
        skuCode: skuForm.skuCode,
        barcode: skuForm.barcode,
        barcodes: parseBarcodes(skuForm.barcodesText),
        name: skuForm.name,
        unit: skuForm.unit,
        reorderPoint: skuForm.reorderPoint,
        active: skuForm.active,
        markable: skuForm.markable
      };
      if (skuEditorId) {
        await api.updateSku(skuEditorId, payload);
        setNotice("Карточка товара обновлена");
      } else {
        await api.createSku(payload);
        setNotice("Товар сохранен");
      }
      openSkuEditor();
      await load();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось сохранить товар");
    }
  };

  const saveLocation = async (event: FormEvent) => {
    event.preventDefault();

    try {
      setError("");
      if (locationEditorId) {
        await api.updateLocation(locationEditorId, locationForm);
        setNotice("Адрес обновлен");
      } else {
        await api.createLocation(locationForm);
        setNotice("Адрес сохранен");
      }
      openLocationEditor();
      await load();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось сохранить адрес");
    }
  };

  const saveUser = async (event: FormEvent) => {
    event.preventDefault();

    try {
      setError("");
      if (userEditorId) {
        await api.updateUser(userEditorId, {
          fullName: userForm.fullName,
          email: userForm.email,
          phone: userForm.phone || null,
          password: userForm.password || undefined,
          role: userForm.role,
          status: userForm.status
        });
        setNotice("Пользователь обновлен");
      } else {
        await api.createUser({
          fullName: userForm.fullName,
          email: userForm.email,
          phone: userForm.phone,
          password: userForm.password,
          role: userForm.role as Exclude<Role, "owner">
        });
        setNotice("Пользователь сохранен");
      }
      openUserEditor();
      await load();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось сохранить пользователя");
    }
  };

  const generateLocations = async (event: FormEvent) => {
    event.preventDefault();

    try {
      setError("");
      const result = await api.bulkGenerateLocations(bulkLocationForm);
      setBulkNotice(`Создано ${result.summary.created} из ${result.summary.generated}, отклонено ${result.summary.rejected}`);
      setNotice("Пакетная генерация адресов завершена");
      await load();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось выполнить пакетное создание");
    }
  };

  const generateLabels = async (event: FormEvent) => {
    event.preventDefault();

    try {
      setError("");
      const artifact = await api.generateLabels({
        title: labelForm.title || undefined,
        format: labelForm.format,
        copies: labelForm.copies,
        skuIds: labelForm.skuIds
      });
      setNotice("PDF-этикетки готовы к скачиванию");
      setLabelArtifacts((previous) => [artifact, ...previous.filter((item) => item.id !== artifact.id)].slice(0, 12));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось сформировать PDF-этикетки");
    }
  };

  const downloadArtifact = async (artifact: ArtifactItem) => {
    try {
      setError("");
      const blob = await api.downloadArtifact(artifact.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = artifact.filename;
      link.click();
      URL.revokeObjectURL(url);
      setNotice(`Файл «${artifact.title}» скачан`);
      await load();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось скачать артефакт");
    }
  };

  return (
    <div className="page-stack">
      <section className="page-hero surface-hero">
        <div className="hero-main">
          <div className="brand-kicker">Основа склада</div>
          <h2>Каталог, адреса и команда редактируются как живые сущности</h2>
          <p className="hero-text">
            Здесь уже не только стартовое наполнение. Можно безопасно менять карточки, отключать сущности и строить сетку ячеек пакетно, не ломая операции и историю.
          </p>
        </div>
        <div className="hero-side">
          <div className="signal-card">
            <span className="signal-label">Этап 05</span>
            <strong>CRUD и bulk-flow</strong>
            <p>Каждый следующий слой достраивает работающий baseline, а не переписывает его с нуля.</p>
          </div>
        </div>
      </section>

      {error ? <div className="notice error">{error}</div> : null}
      {notice ? <div className="notice success">{notice}</div> : null}
      {bulkNotice ? <div className="notice warning">{bulkNotice}</div> : null}

      <section className="content-grid">
        <article className="surface-card">
          <div className="section-heading">
            <div>
              <div className="panel-kicker">Склад</div>
              <h3>Параметры текущей площадки</h3>
            </div>
            {warehouse ? <span className={`badge ${warehouse.active ? "success" : "warning"}`}>{warehouse.active ? "Активен" : "Отключен"}</span> : null}
          </div>
          {canManageWarehouse ? (
            <form className="form-grid" onSubmit={(event) => void saveWarehouse(event)}>
              <label className="field"><span>Название</span><input className="input" value={warehouseForm.name} onChange={(event) => setWarehouseForm({ ...warehouseForm, name: event.target.value })} /></label>
              <label className="field"><span>Код</span><input className="input" value={warehouseForm.code} onChange={(event) => setWarehouseForm({ ...warehouseForm, code: event.target.value })} /></label>
              <label className="field field-wide"><span>Timezone</span><input className="input" value={warehouseForm.timezone} onChange={(event) => setWarehouseForm({ ...warehouseForm, timezone: event.target.value })} /></label>
              <button className="primary-button" type="submit">Сохранить склад</button>
            </form>
          ) : warehouse ? (
            <div className="stack-list">
              <div className="data-row"><strong>{warehouse.name}</strong><span className="badge neutral">{warehouse.code}</span></div>
              <small className="field-hint">{warehouse.timezone}. Параметры склада меняет только владелец.</small>
            </div>
          ) : null}
        </article>

        <article className="surface-card">
          <div className="section-heading">
            <div>
              <div className="panel-kicker">Пакетная топология</div>
              <h3>Собрать адресную сетку</h3>
            </div>
            <span className="badge neutral">Zone / row / shelf / bin</span>
          </div>
          <form className="form-grid" onSubmit={(event) => void generateLocations(event)}>
            <label className="field"><span>Зона</span><input className="input" value={bulkLocationForm.zone} onChange={(event) => setBulkLocationForm({ ...bulkLocationForm, zone: event.target.value })} /></label>
            <label className="field"><span>Тип</span><select className="input" value={bulkLocationForm.kind} onChange={(event) => setBulkLocationForm({ ...bulkLocationForm, kind: event.target.value as LocationItem["kind"] })}><option value="receiving">Приемка</option><option value="storage">Хранение</option><option value="picking">Отбор</option><option value="staging">Буфер</option></select></label>
            <label className="field"><span>Ряды</span><div className="split-field"><input className="input" type="number" min={1} value={bulkLocationForm.rowFrom} onChange={(event) => setBulkLocationForm({ ...bulkLocationForm, rowFrom: Number(event.target.value) })} /><input className="input" type="number" min={1} value={bulkLocationForm.rowTo} onChange={(event) => setBulkLocationForm({ ...bulkLocationForm, rowTo: Number(event.target.value) })} /></div></label>
            <label className="field"><span>Полки</span><div className="split-field"><input className="input" type="number" min={1} value={bulkLocationForm.shelfFrom} onChange={(event) => setBulkLocationForm({ ...bulkLocationForm, shelfFrom: Number(event.target.value) })} /><input className="input" type="number" min={1} value={bulkLocationForm.shelfTo} onChange={(event) => setBulkLocationForm({ ...bulkLocationForm, shelfTo: Number(event.target.value) })} /></div></label>
            <label className="field"><span>Боксы</span><div className="split-field"><input className="input" type="number" min={1} value={bulkLocationForm.binFrom} onChange={(event) => setBulkLocationForm({ ...bulkLocationForm, binFrom: Number(event.target.value) })} /><input className="input" type="number" min={1} value={bulkLocationForm.binTo} onChange={(event) => setBulkLocationForm({ ...bulkLocationForm, binTo: Number(event.target.value) })} /></div></label>
            <label className="field"><span>Префикс названия</span><input className="input" value={bulkLocationForm.namePrefix} onChange={(event) => setBulkLocationForm({ ...bulkLocationForm, namePrefix: event.target.value })} /></label>
            <button className="primary-button field-wide" type="submit" disabled={!canManageMasterData}>Построить сетку</button>
          </form>
        </article>
      </section>

      <section className="content-grid">
        <article className="surface-card">
          <div className="section-heading">
            <div>
              <div className="panel-kicker">Печать</div>
              <h3>Сгенерировать PDF-этикетки A4 или A6</h3>
            </div>
            <span className="badge neutral">PDF</span>
          </div>
          <form className="form-grid" onSubmit={(event) => void generateLabels(event)}>
            <label className="field field-wide">
              <span>Какие SKU печатать</span>
              <select
                className="input select-multi"
                multiple
                size={Math.min(Math.max(skus.length, 3), 8)}
                value={labelForm.skuIds}
                onChange={(event) =>
                  setLabelForm({
                    ...labelForm,
                    skuIds: Array.from(event.currentTarget.selectedOptions, (option) => option.value)
                  })
                }
              >
                {skus.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.skuCode} · {item.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Формат</span>
              <select
                className="input"
                value={labelForm.format}
                onChange={(event) => setLabelForm({ ...labelForm, format: event.target.value as "A4" | "A6" })}
              >
                <option value="A4">A4</option>
                <option value="A6">A6</option>
              </select>
            </label>
            <label className="field">
              <span>Копий на SKU</span>
              <input
                className="input"
                type="number"
                min={1}
                max={10}
                value={labelForm.copies}
                onChange={(event) => setLabelForm({ ...labelForm, copies: Number(event.target.value) })}
              />
            </label>
            <label className="field field-wide">
              <span>Заголовок файла</span>
              <input
                className="input"
                value={labelForm.title}
                onChange={(event) => setLabelForm({ ...labelForm, title: event.target.value })}
                placeholder="Например, Этикетки для зоны приемки"
              />
            </label>
            <button className="primary-button field-wide" type="submit" disabled={!canManageMasterData}>
              Сформировать PDF
            </button>
          </form>
        </article>

        <article className="surface-card">
          <div className="section-heading">
            <div>
              <div className="panel-kicker">Артефакты печати</div>
              <h3>Ранее сгенерированные PDF</h3>
            </div>
            <span className="badge neutral">{labelArtifacts.length}</span>
          </div>
          {labelArtifacts.length === 0 ? (
            <div className="empty-state">Пока нет ни одного PDF-артефакта. Первый файл появится здесь сразу после генерации.</div>
          ) : (
            <div className="stack-list">
              {labelArtifacts.map((artifact) => (
                <div key={artifact.id} className="data-row">
                  <div>
                    <strong>{artifact.title}</strong>
                    <div className="muted">{artifact.filename}</div>
                    <small className="field-hint">
                      {new Date(artifact.createdAt).toLocaleString("ru-RU")} · {Math.round(artifact.byteSize / 1024)} КБ
                    </small>
                  </div>
                  <div className="action-row">
                    <span className="badge success">{artifact.status === "ready" ? "Готов" : artifact.status}</span>
                    <button className="ghost-button" type="button" onClick={() => void downloadArtifact(artifact)}>
                      Скачать снова
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </article>
      </section>

      <section className="content-grid">
        <article className="surface-card">
          <div className="section-heading"><div><div className="panel-kicker">Каталог</div><h3>{skuEditorId ? "Редактировать товар" : "Новый товар"}</h3></div><button className="ghost-button" type="button" onClick={() => openSkuEditor()}>Новая карточка</button></div>
          <form className="form-grid" onSubmit={(event) => void saveSku(event)}>
            <label className="field"><span>SKU</span><input className="input" value={skuForm.skuCode} onChange={(event) => setSkuForm({ ...skuForm, skuCode: event.target.value })} /></label>
            <label className="field"><span>Основной штрихкод</span><input className="input" value={skuForm.barcode} onChange={(event) => setSkuForm({ ...skuForm, barcode: event.target.value })} /></label>
            <label className="field field-wide"><span>Доп. штрихкоды</span><textarea className="textarea" value={skuForm.barcodesText} onChange={(event) => setSkuForm({ ...skuForm, barcodesText: event.target.value })} /></label>
            <label className="field field-wide"><span>Название</span><input className="input" value={skuForm.name} onChange={(event) => setSkuForm({ ...skuForm, name: event.target.value })} /></label>
            <label className="field"><span>Единица</span><select className="input" value={skuForm.unit} onChange={(event) => setSkuForm({ ...skuForm, unit: event.target.value })}>{skuUnits.map((unit) => <option key={unit} value={unit}>{unit}</option>)}</select></label>
            <label className="field"><span>Мин. остаток</span><input className="input" type="number" min={0} value={skuForm.reorderPoint} onChange={(event) => setSkuForm({ ...skuForm, reorderPoint: Number(event.target.value) })} /></label>
            <label className="toggle-line"><input type="checkbox" checked={skuForm.active} onChange={(event) => setSkuForm({ ...skuForm, active: event.target.checked })} /><span>Активен</span></label>
            <label className="toggle-line"><input type="checkbox" checked={skuForm.markable} onChange={(event) => setSkuForm({ ...skuForm, markable: event.target.checked })} /><span>Маркируемый</span></label>
            <button className="primary-button field-wide" type="submit" disabled={!canManageMasterData}>{skuEditorId ? "Сохранить изменения" : "Создать товар"}</button>
          </form>
        </article>
        <article className="surface-card">
          <div className="section-heading"><div><div className="panel-kicker">Товары</div><h3>Текущий каталог</h3></div><span className="badge neutral">{skus.length}</span></div>
          <div className="stack-list">
            {skus.map((item) => (
              <button key={item.id} className={`task-selector ${skuEditorId === item.id ? "active" : ""}`} type="button" onClick={() => openSkuEditor(item)}>
                <div><strong>{item.name}</strong><div className="muted">{item.skuCode} · {item.barcode}</div><small className="field-hint">{item.barcodes.length > 1 ? `Доп. коды: ${formatAdditionalBarcodes(item)}` : "Без дополнительных кодов"}</small></div>
                <div className="value-pair"><span>{item.unit}</span><small>мин. {item.reorderPoint}</small><span className={`badge ${item.active ? "success" : "warning"}`}>{item.active ? "Активен" : "Отключен"}</span></div>
              </button>
            ))}
          </div>
        </article>
      </section>

      <section className="content-grid">
        <article className="surface-card">
          <div className="section-heading"><div><div className="panel-kicker">Адреса</div><h3>{locationEditorId ? "Редактировать адрес" : "Новый адрес"}</h3></div><button className="ghost-button" type="button" onClick={() => openLocationEditor()}>Новый адрес</button></div>
          <form className="form-grid" onSubmit={(event) => void saveLocation(event)}>
            <label className="field"><span>Код</span><input className="input" value={locationForm.code} onChange={(event) => setLocationForm({ ...locationForm, code: event.target.value })} /></label>
            <label className="field"><span>Зона</span><input className="input" value={locationForm.zone} onChange={(event) => setLocationForm({ ...locationForm, zone: event.target.value })} /></label>
            <label className="field field-wide"><span>Название</span><input className="input" value={locationForm.name} onChange={(event) => setLocationForm({ ...locationForm, name: event.target.value })} /></label>
            <label className="field"><span>Тип</span><select className="input" value={locationForm.kind} onChange={(event) => setLocationForm({ ...locationForm, kind: event.target.value as LocationItem["kind"] })}><option value="receiving">Приемка</option><option value="storage">Хранение</option><option value="picking">Отбор</option><option value="staging">Буфер</option></select></label>
            <label className="toggle-line"><input type="checkbox" checked={locationForm.active} onChange={(event) => setLocationForm({ ...locationForm, active: event.target.checked })} /><span>Активен</span></label>
            <button className="primary-button field-wide" type="submit" disabled={!canManageMasterData}>{locationEditorId ? "Сохранить адрес" : "Создать адрес"}</button>
          </form>
        </article>
        <article className="surface-card">
          <div className="section-heading"><div><div className="panel-kicker">Топология</div><h3>Адресная сетка</h3></div><span className="badge neutral">{locations.length}</span></div>
          <div className="stack-list">
            {locations.map((item) => (
              <button key={item.id} className={`task-selector ${locationEditorId === item.id ? "active" : ""}`} type="button" onClick={() => openLocationEditor(item)}>
                <div><strong>{item.code}</strong><div className="muted">{item.name}</div><small className="field-hint">Зона {item.zone}</small></div>
                <div className="value-pair"><span className="badge neutral">{locationKindLabel[item.kind]}</span><small>{item.active ? "Активен" : "Отключен"}</small></div>
              </button>
            ))}
          </div>
        </article>
      </section>

      <section className="content-grid">
        <article className="surface-card">
          <div className="section-heading"><div><div className="panel-kicker">Команда</div><h3>{userEditorId ? "Редактировать пользователя" : "Новый участник"}</h3></div><button className="ghost-button" type="button" onClick={() => openUserEditor()}>Новый участник</button></div>
          <form className="form-grid" onSubmit={(event) => void saveUser(event)}>
            <label className="field"><span>Имя</span><input className="input" value={userForm.fullName} onChange={(event) => setUserForm({ ...userForm, fullName: event.target.value })} /></label>
            <label className="field"><span>Email</span><input className="input" value={userForm.email} onChange={(event) => setUserForm({ ...userForm, email: event.target.value })} /></label>
            <label className="field"><span>Телефон</span><input className="input" value={userForm.phone} onChange={(event) => setUserForm({ ...userForm, phone: event.target.value })} /></label>
            <label className="field"><span>{userEditorId ? "Новый пароль" : "Пароль"}</span><input className="input" type="password" value={userForm.password} onChange={(event) => setUserForm({ ...userForm, password: event.target.value })} /></label>
            <label className="field"><span>Роль</span><select className="input" value={userForm.role} onChange={(event) => setUserForm({ ...userForm, role: event.target.value as Role })}>{userRoleOptions.map((role) => <option key={role} value={role}>{userRoleLabel[role as UserItem["role"]]}</option>)}</select></label>
            <label className="field"><span>Статус</span><select className="input" value={userForm.status} onChange={(event) => setUserForm({ ...userForm, status: event.target.value as UserItem["status"] })}><option value="active">Активен</option><option value="inactive">Отключен</option></select></label>
            <button className="primary-button field-wide" type="submit" disabled={!canManageMasterData}>{userEditorId ? "Сохранить пользователя" : "Создать пользователя"}</button>
          </form>
        </article>
        <article className="surface-card">
          <div className="section-heading"><div><div className="panel-kicker">Команда</div><h3>Текущие роли</h3></div><span className="badge neutral">{users.length}</span></div>
          <div className="stack-list">
            {users.map((item) => (
              <button key={item.id} className={`task-selector ${userEditorId === item.id ? "active" : ""}`} type="button" onClick={() => canEditUser(user?.role, user?.id, item) && openUserEditor(item)} disabled={!canEditUser(user?.role, user?.id, item)}>
                <div><strong>{item.fullName}</strong><div className="muted">{item.email}</div><small className="field-hint">{item.phone || "Телефон не указан"}</small></div>
                <div className="value-pair"><span className="badge neutral">{userRoleLabel[item.role]}</span><small>{item.status === "active" ? "Активен" : "Отключен"}</small></div>
              </button>
            ))}
          </div>
        </article>
      </section>
    </div>
  );
}
