import { FormEvent, useEffect, useState } from "react";
import { api, LocationItem, SkuItem, UserItem } from "../lib/api";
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

export function CatalogPage() {
  const { user } = useSession();
  const [skus, setSkus] = useState<SkuItem[]>([]);
  const [locations, setLocations] = useState<LocationItem[]>([]);
  const [users, setUsers] = useState<UserItem[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [skuForm, setSkuForm] = useState({
    skuCode: "",
    barcode: "",
    name: "",
    unit: "шт",
    reorderPoint: 0
  });
  const [locationForm, setLocationForm] = useState({
    code: "",
    name: "",
    kind: "storage" as LocationItem["kind"]
  });
  const [userForm, setUserForm] = useState({
    fullName: "",
    email: "",
    password: "",
    role: "worker" as Exclude<UserItem["role"], "owner">
  });
  const canManageMasterData = user?.role === "owner" || user?.role === "admin";
  const roleOptions: Array<{ value: Exclude<UserItem["role"], "owner">; label: string }> =
    user?.role === "owner"
      ? [
          { value: "worker", label: "Кладовщик" },
          { value: "admin", label: "Администратор" }
        ]
      : [{ value: "worker", label: "Кладовщик" }];

  const load = async () => {
    try {
      setError("");
      const [skuRows, locationRows, userRows] = await Promise.all([
        api.getSkus(),
        api.getLocations(),
        api.getUsers()
      ]);
      setSkus(skuRows);
      setLocations(locationRows);
      setUsers(userRows);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось загрузить основу склада");
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const submitSku = async (event: FormEvent) => {
    event.preventDefault();

    try {
      await api.createSku(skuForm);
      setSkuForm({ skuCode: "", barcode: "", name: "", unit: "шт", reorderPoint: 0 });
      setNotice("Товар сохранен");
      await load();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось сохранить товар");
    }
  };

  const submitLocation = async (event: FormEvent) => {
    event.preventDefault();

    try {
      await api.createLocation(locationForm);
      setLocationForm({ code: "", name: "", kind: "storage" });
      setNotice("Адрес сохранен");
      await load();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось сохранить адрес");
    }
  };

  const submitUser = async (event: FormEvent) => {
    event.preventDefault();

    try {
      await api.createUser(userForm);
      setUserForm({ fullName: "", email: "", password: "", role: "worker" });
      setNotice("Пользователь сохранен");
      await load();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось сохранить пользователя");
    }
  };

  return (
    <div className="page-stack">
      <section className="page-hero surface-hero">
        <div className="hero-main">
          <div className="brand-kicker">Основа склада</div>
          <h2>Сначала ясная база, потом быстрая работа без вопросов</h2>
          <p className="hero-text">
            Здесь задается язык площадки: как называются товары, как кодируются ячейки и кто выполняет операции.
            Чем чище база, тем меньше ручных объяснений в смене.
          </p>
        </div>
        <div className="hero-side">
          <div className="signal-card">
            <span className="signal-label">Рекомендуемый порядок</span>
            <strong>1. Товары 2. Адреса 3. Команда</strong>
            <p>Если основа собрана аккуратно, задания и остатки становятся понятны без дополнительного обучения.</p>
          </div>
        </div>
      </section>

      {error ? <div className="notice error">{error}</div> : null}
      {notice ? <div className="notice success">{notice}</div> : null}

      <section className="editor-grid">
        <form className="surface-card form-surface" onSubmit={(event) => void submitSku(event)}>
          <div className="section-heading">
            <div>
              <div className="panel-kicker">Каталог</div>
              <h3>Добавить товар</h3>
            </div>
          </div>

          <label className="field">
            <span>Артикул SKU</span>
            <input
              className="input"
              value={skuForm.skuCode}
              onChange={(event) => setSkuForm({ ...skuForm, skuCode: event.target.value })}
              placeholder="Например BOX-001"
            />
            <small className="field-hint">Короткий понятный код, который команда сможет быстро распознать.</small>
          </label>
          <label className="field">
            <span>Штрихкод</span>
            <input
              className="input"
              value={skuForm.barcode}
              onChange={(event) => setSkuForm({ ...skuForm, barcode: event.target.value })}
              placeholder="Например 4607000010011"
            />
          </label>
          <label className="field">
            <span>Название</span>
            <input
              className="input"
              value={skuForm.name}
              onChange={(event) => setSkuForm({ ...skuForm, name: event.target.value })}
              placeholder="Например Коробка XL"
            />
          </label>
          <label className="field">
            <span>Минимальный остаток</span>
            <input
              className="input"
              type="number"
              min={0}
              value={skuForm.reorderPoint}
              onChange={(event) => setSkuForm({ ...skuForm, reorderPoint: Number(event.target.value) })}
            />
            <small className="field-hint">Когда остаток опустится ниже этой цифры, товар попадет в зону внимания.</small>
          </label>
          <button className="primary-button primary-button-wide" type="submit">
            Сохранить товар
          </button>
          {!canManageMasterData ? (
            <small className="field-hint">Каталогом управляют владелец и администратор.</small>
          ) : null}
        </form>

        <form className="surface-card form-surface" onSubmit={(event) => void submitLocation(event)}>
          <div className="section-heading">
            <div>
              <div className="panel-kicker">Топология</div>
              <h3>Добавить адрес</h3>
            </div>
          </div>

          <label className="field">
            <span>Код ячейки</span>
            <input
              className="input"
              value={locationForm.code}
              onChange={(event) => setLocationForm({ ...locationForm, code: event.target.value })}
              placeholder="Например A-01-03"
            />
            <small className="field-hint">Лучше использовать короткий формат, который легко произнести и найти на месте.</small>
          </label>
          <label className="field">
            <span>Название</span>
            <input
              className="input"
              value={locationForm.name}
              onChange={(event) => setLocationForm({ ...locationForm, name: event.target.value })}
              placeholder="Например Стеллаж A, уровень 1"
            />
          </label>
          <label className="field">
            <span>Тип зоны</span>
            <select className="input" value={locationForm.kind} onChange={(event) => setLocationForm({ ...locationForm, kind: event.target.value as LocationItem["kind"] })}>
              <option value="receiving">Приемка</option>
              <option value="storage">Хранение</option>
              <option value="picking">Сборка</option>
              <option value="staging">Упаковка</option>
            </select>
          </label>
          <button className="primary-button primary-button-wide" type="submit">
            Сохранить адрес
          </button>
          {!canManageMasterData ? (
            <small className="field-hint">Адресную сетку меняют только владелец и администратор.</small>
          ) : null}
        </form>

        <form className="surface-card form-surface" onSubmit={(event) => void submitUser(event)}>
          <div className="section-heading">
            <div>
              <div className="panel-kicker">Команда</div>
              <h3>Добавить участника</h3>
            </div>
          </div>

          <label className="field">
            <span>Имя</span>
            <input
              className="input"
              value={userForm.fullName}
              onChange={(event) => setUserForm({ ...userForm, fullName: event.target.value })}
              placeholder="Например Ирина Павлова"
            />
          </label>
          <label className="field">
            <span>Email</span>
            <input
              className="input"
              value={userForm.email}
              onChange={(event) => setUserForm({ ...userForm, email: event.target.value })}
              placeholder="name@company.ru"
            />
          </label>
          <label className="field">
            <span>Пароль</span>
            <input
              className="input"
              type="password"
              value={userForm.password}
              onChange={(event) => setUserForm({ ...userForm, password: event.target.value })}
              placeholder="Минимум для первого входа"
            />
          </label>
          <label className="field">
            <span>Роль</span>
            <select
              className="input"
              value={userForm.role}
              onChange={(event) =>
                setUserForm({ ...userForm, role: event.target.value as Exclude<UserItem["role"], "owner"> })
              }
            >
              {roleOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <button className="primary-button primary-button-wide" type="submit">
            Сохранить пользователя
          </button>
          <small className="field-hint">
            {user?.role === "owner"
              ? "Владелец может добавлять администраторов и кладовщиков."
              : "Администратор может добавлять только кладовщиков."}
          </small>
        </form>
      </section>

      <section className="editor-grid">
        <article className="surface-card">
          <div className="section-heading">
            <div>
              <div className="panel-kicker">Готово к работе</div>
              <h3>Товары</h3>
            </div>
            <span className="badge neutral">{skus.length}</span>
          </div>

          <div className="stack-list">
            {skus.map((sku) => (
              <div key={sku.id} className="data-row">
                <div>
                  <strong>{sku.name}</strong>
                  <div className="muted">{sku.skuCode} · {sku.barcode}</div>
                </div>
                <div className="value-pair">
                  <span>{sku.unit}</span>
                  <small>минимум {sku.reorderPoint}</small>
                </div>
              </div>
            ))}
          </div>
        </article>

        <article className="surface-card">
          <div className="section-heading">
            <div>
              <div className="panel-kicker">Готово к работе</div>
              <h3>Адреса</h3>
            </div>
            <span className="badge neutral">{locations.length}</span>
          </div>

          <div className="stack-list">
            {locations.map((location) => (
              <div key={location.id} className="data-row">
                <div>
                  <strong>{location.code}</strong>
                  <div className="muted">{location.name}</div>
                </div>
                <span className="badge neutral">{locationKindLabel[location.kind]}</span>
              </div>
            ))}
          </div>
        </article>

        <article className="surface-card">
          <div className="section-heading">
            <div>
              <div className="panel-kicker">Готово к работе</div>
              <h3>Команда</h3>
            </div>
            <span className="badge neutral">{users.length}</span>
          </div>

          <div className="stack-list">
            {users.map((user) => (
              <div key={user.id} className="data-row">
                <div>
                  <strong>{user.fullName}</strong>
                  <div className="muted">{user.email}</div>
                </div>
                <span className="badge neutral">{userRoleLabel[user.role]}</span>
              </div>
            ))}
          </div>
        </article>
      </section>
    </div>
  );
}
