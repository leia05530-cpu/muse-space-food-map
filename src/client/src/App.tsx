import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import heroImg from "./assets/hero.webp";

const FIELDS = actionFields<typeof Actions>();

type Restaurant = ApiResponse<typeof api, "listRestaurants">["restaurants"][number];
type Status = "want" | "visited";
type Tab = "all" | Status;
type SortKey = "priority" | "rating" | "priceAsc" | "priceDesc" | "newest";

const CUISINE_PRESETS = [
  "川菜", "粤菜", "湘菜", "火锅", "烧烤", "日料", "韩餐", "西餐",
  "面馆", "小吃", "咖啡甜品", "海鲜", "本帮菜", "东北菜", "素食", "其他",
];
const PRIORITY_LABELS: Record<number, string> = { 1: "随缘", 2: "想吃", 3: "必吃" };

interface FormState {
  name: string;
  city: string;
  district: string;
  cuisine: string;
  status: Status;
  priority: number;
  rating: number;
  price: string;
  address: string;
  signature: string;
  notes: string;
  tags: string;
  visitedDate: string;
  revisit: boolean;
}

const EMPTY_FORM: FormState = {
  name: "", city: "", district: "", cuisine: "", status: "want",
  priority: 2, rating: 0, price: "", address: "", signature: "",
  notes: "", tags: "", visitedDate: "", revisit: false,
};

function todayStr(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function mapsUrl(r: Restaurant): string {
  const q = [r.name, r.city, r.district, r.address].filter(Boolean).join(" ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

function stars(rating: number): string {
  return "★".repeat(rating) + "☆".repeat(Math.max(0, 5 - rating));
}

export function App() {
  const queryClient = useQueryClient();
  const list = useQuery({
    queryKey: ["restaurants"],
    queryFn: () => api.listRestaurants({}),
  });
  const restaurants = useMemo(() => list.data?.restaurants ?? [], [list.data]);

  const [tab, setTab] = useState<Tab>("all");
  const [search, setSearch] = useState("");
  const [cityFilter, setCityFilter] = useState("");
  const [cuisineFilter, setCuisineFilter] = useState("");
  const [sort, setSort] = useState<SortKey>("priority");
  const [groupByCity, setGroupByCity] = useState(false);
  const [notice, setNotice] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Restaurant | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [formError, setFormError] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [pick, setPick] = useState<Restaurant | null>(null);
  const [pickSpinning, setPickSpinning] = useState("");
  const spinTimer = useRef<number | null>(null);

  useEffect(() => () => {
    if (spinTimer.current) window.clearInterval(spinTimer.current);
  }, []);

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["restaurants"] });

  const save = useMutation({
    mutationFn: async (payload: FormState & { id?: number }) => {
      const body = {
        name: payload.name.trim(),
        city: payload.city.trim(),
        district: payload.district.trim(),
        cuisine: payload.cuisine.trim(),
        status: payload.status,
        priority: payload.priority,
        rating: payload.rating,
        pricePerPerson: payload.price.trim() ? Number(payload.price) : null,
        address: payload.address.trim(),
        signature: payload.signature.trim(),
        notes: payload.notes.trim(),
        tags: payload.tags.trim(),
        visitedDate: payload.visitedDate,
        revisit: payload.revisit,
      };
      return payload.id
        ? await api.updateRestaurant({ id: payload.id, ...body })
        : await api.addRestaurant(body);
    },
    onSuccess: (_data, payload) => {
      setFormOpen(false);
      setEditing(null);
      setNotice(payload.id ? `已更新「${payload.name.trim()}」` : `已收藏「${payload.name.trim()}」`);
    },
    onError: (e) => setFormError(`没保存上：${e.message}`),
    onSettled: invalidate,
  });

  const setStatus = useMutation({
    mutationFn: (args: { id: number; status: Status; visitedDate: string }) =>
      api.setStatus(args),
    onSuccess: (data) =>
      setNotice(
        data.restaurant.status === "visited"
          ? `「${data.restaurant.name}」探店完成，记得回来打分`
          : `「${data.restaurant.name}」已放回想去清单`,
      ),
    onError: (e) => setNotice(`没更新上：${e.message}`),
    onSettled: invalidate,
  });

  const remove = useMutation({
    mutationFn: (id: number) => api.deleteRestaurant({ id }),
    onSuccess: () => {
      setConfirmDeleteId(null);
      setNotice("已从收藏里删除");
    },
    onError: (e) => setNotice(`没删掉：${e.message}`),
    onSettled: invalidate,
  });

  const stats = useMemo(() => {
    const want = restaurants.filter((r) => r.status === "want");
    const visited = restaurants.filter((r) => r.status === "visited");
    const cities = new Set(restaurants.map((r) => r.city).filter(Boolean));
    const rated = visited.filter((r) => r.rating > 0);
    const avg = rated.length
      ? (rated.reduce((s, r) => s + r.rating, 0) / rated.length).toFixed(1)
      : null;
    return { want: want.length, visited: visited.length, cities: cities.size, avg };
  }, [restaurants]);

  const cityOptions = useMemo(() => countBy(restaurants.map((r) => r.city)), [restaurants]);
  const cuisineOptions = useMemo(
    () => countBy(restaurants.map((r) => r.cuisine)),
    [restaurants],
  );

  const filtered = useMemo(() => {
    const kw = search.trim().toLowerCase();
    const rows = restaurants.filter((r) => {
      if (tab !== "all" && r.status !== tab) return false;
      if (cityFilter && r.city !== cityFilter) return false;
      if (cuisineFilter && r.cuisine !== cuisineFilter) return false;
      if (!kw) return true;
      const hay = [r.name, r.city, r.district, r.cuisine, r.signature, r.tags, r.notes, r.address]
        .join(" ")
        .toLowerCase();
      return hay.includes(kw);
    });
    const by: Record<SortKey, (a: Restaurant, b: Restaurant) => number> = {
      priority: (a, b) =>
        statusRank(a) - statusRank(b) || b.priority - a.priority || b.id - a.id,
      rating: (a, b) => b.rating - a.rating || b.id - a.id,
      priceAsc: (a, b) => (a.pricePerPerson ?? Infinity) - (b.pricePerPerson ?? Infinity),
      priceDesc: (a, b) => (b.pricePerPerson ?? -1) - (a.pricePerPerson ?? -1),
      newest: (a, b) => b.id - a.id,
    };
    return [...rows].sort(by[sort]);
  }, [restaurants, tab, cityFilter, cuisineFilter, search, sort]);

  const grouped = useMemo(() => {
    if (!groupByCity) return null;
    const map = new Map<string, Restaurant[]>();
    for (const r of filtered) {
      const key = r.city || "未填城市";
      const arr = map.get(key) ?? [];
      arr.push(r);
      map.set(key, arr);
    }
    return [...map.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [filtered, groupByCity]);

  function openAdd() {
    setEditing(null);
    setForm({
      ...EMPTY_FORM,
      status: tab === "visited" ? "visited" : "want",
      city: cityFilter,
      cuisine: cuisineFilter,
      visitedDate: tab === "visited" ? todayStr() : "",
    });
    setFormError("");
    setFormOpen(true);
  }

  function openEdit(r: Restaurant) {
    setEditing(r);
    setForm({
      name: r.name, city: r.city, district: r.district, cuisine: r.cuisine,
      status: r.status, priority: r.priority, rating: r.rating,
      price: r.pricePerPerson == null ? "" : String(r.pricePerPerson),
      address: r.address, signature: r.signature, notes: r.notes,
      tags: r.tags, visitedDate: r.visitedDate, revisit: r.revisit,
    });
    setFormError("");
    setFormOpen(true);
  }

  function submitForm(e: FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) {
      setFormError("先填餐厅名");
      return;
    }
    if (form.price.trim() && !/^\d+$/.test(form.price.trim())) {
      setFormError("人均填数字就行，比如 120");
      return;
    }
    setFormError("");
    save.mutate({ ...form, id: editing?.id });
  }

  function drawPick() {
    const pool = filtered.filter((r) => r.status === "want");
    const fallback = restaurants.filter((r) => r.status === "want");
    const source = pool.length ? pool : fallback;
    if (!source.length) {
      setPick(null);
      setNotice("想去清单是空的，先收藏几家想吃的店再来抽");
      return;
    }
    setNotice("");
    setPick(null);
    if (spinTimer.current) window.clearInterval(spinTimer.current);
    let ticks = 0;
    spinTimer.current = window.setInterval(() => {
      const idx = Math.floor(Math.random() * source.length);
      setPickSpinning(source[idx]?.name ?? "");
      ticks += 1;
      if (ticks >= 9) {
        if (spinTimer.current) window.clearInterval(spinTimer.current);
        spinTimer.current = null;
        setPickSpinning("");
        setPick(source[Math.floor(Math.random() * source.length)] ?? null);
      }
    }, 90);
  }

  const hasFilters = Boolean(search || cityFilter || cuisineFilter || tab !== "all");

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto w-full max-w-5xl px-4 pb-16">
        {/* Hero */}
        <section className="relative mt-3 overflow-hidden rounded-3xl bg-[var(--ink)] text-white shadow-sm">
          <img
            src={heroImg}
            alt="城市街道插画：餐厅图钉、面碗与蒸笼散布在街区之间"
            className="absolute inset-0 h-full w-full object-cover opacity-90"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent" />
          <div className="relative flex min-h-[240px] flex-col justify-end p-5 sm:min-h-[280px] sm:p-7">
            <h1 className="font-display text-3xl font-bold leading-tight sm:text-4xl">
              下一顿，去哪吃？
            </h1>
            <p className="mt-1 max-w-md text-sm text-white/85">
              把刷到的好店按城市和菜系钉下来，想去的排队、去过的打分，纠结时随机抽一家。
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
              <StatChip label="想去" value={stats.want} />
              <StatChip label="去过" value={stats.visited} />
              <StatChip label="城市" value={stats.cities} />
              {stats.avg && <StatChip label="平均评分" value={`${stats.avg} ★`} />}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={openAdd}
                className="rounded-full bg-[var(--accent)] px-5 py-2.5 font-semibold text-white shadow hover:brightness-110"
              >
                ＋ 收藏一家店
              </button>
              <button
                type="button"
                onClick={drawPick}
                className="rounded-full bg-white/95 px-5 py-2.5 font-semibold text-[#221c18] shadow hover:bg-white"
              >
                今天吃哪家 · 抽一家
              </button>
            </div>
          </div>
        </section>

        {/* Random pick result */}
        {(pickSpinning || pick) && (
          <section
            aria-live="polite"
            className="mt-4 rounded-2xl border-2 border-dashed border-[var(--mustard)] bg-[var(--surface)] p-5 text-center"
          >
            {pickSpinning ? (
              <p className="font-display text-2xl font-bold">{pickSpinning}…</p>
            ) : pick ? (
              <>
                <p className="text-sm text-[var(--dim)]">就它了</p>
                <p className="font-display mt-1 text-3xl font-bold">{pick.name}</p>
                <p className="mt-1 text-sm text-[var(--dim)]">
                  {[pick.city, pick.district, pick.cuisine].filter(Boolean).join(" · ")}
                  {pick.pricePerPerson != null && ` · 人均 ¥${pick.pricePerPerson}`}
                  {pick.signature && ` · 招牌：${pick.signature}`}
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <a
                    href={mapsUrl(pick)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-full bg-[var(--accent)] px-4 py-2 font-semibold text-white"
                  >
                    在地图打开
                  </a>
                  <button
                    type="button"
                    onClick={drawPick}
                    className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 font-medium"
                  >
                    再抽一次
                  </button>
                  <button
                    type="button"
                    onClick={() => setPick(null)}
                    className="rounded-full px-4 py-2 font-medium text-[var(--dim)]"
                  >
                    收起
                  </button>
                </div>
              </>
            ) : null}
          </section>
        )}

        {notice && (
          <p role="status" className="mt-4 rounded-xl bg-[var(--surface-alt)] px-4 py-2.5 text-sm">
            {notice}
          </p>
        )}

        {/* Tabs + search + sort */}
        <section className="mt-6">
          <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="按状态筛选">
            {(
              [
                ["all", `全部 ${restaurants.length}`],
                ["want", `想去 ${stats.want}`],
                ["visited", `去过 ${stats.visited}`],
              ] as [Tab, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                onClick={() => setTab(key)}
                className={`rounded-full px-4 py-2 font-medium ${
                  tab === key
                    ? "bg-[var(--ink)] text-white dark:bg-[var(--accent)]"
                    : "border border-[var(--border)] bg-[var(--surface)]"
                }`}
              >
                {label}
              </button>
            ))}
            <label className="ml-auto flex cursor-pointer items-center gap-2 text-sm text-[var(--dim)]">
              <input
                type="checkbox"
                checked={groupByCity}
                onChange={(e) => setGroupByCity(e.target.checked)}
                className="h-5 w-5 accent-[#c73e2e]"
              />
              按城市分组
            </label>
          </div>

          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input
              aria-label="搜索餐厅、菜系、招牌菜或标签"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜店名、招牌菜、标签…"
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 outline-none focus:border-[var(--accent)]"
            />
            <select
              aria-label="排序方式"
              value={sort}
              onChange={(e) => setSort(e.target.value as SortKey)}
              className="w-full shrink-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 sm:w-48"
            >
              <option value="priority">想吃程度优先</option>
              <option value="rating">评分最高</option>
              <option value="priceAsc">人均从低到高</option>
              <option value="priceDesc">人均从高到低</option>
              <option value="newest">最近收藏</option>
            </select>
          </div>

          {cityOptions.length > 0 && (
            <ChipRow
              label="城市"
              options={cityOptions}
              value={cityFilter}
              onChange={setCityFilter}
            />
          )}
          {cuisineOptions.length > 0 && (
            <ChipRow
              label="菜系"
              options={cuisineOptions}
              value={cuisineFilter}
              onChange={setCuisineFilter}
            />
          )}
        </section>

        {/* List */}
        <section className="mt-5">
          {list.isPending ? (
            <p className="py-10 text-center text-[var(--dim)]">正在翻你的美食地图…</p>
          ) : list.error ? (
            <div className="py-10 text-center">
              <p className="text-[var(--dim)]">收藏没加载出来。</p>
              <button
                type="button"
                onClick={() => list.refetch()}
                className="mt-3 rounded-full bg-[var(--accent)] px-5 py-2 font-semibold text-white"
              >
                重新加载
              </button>
            </div>
          ) : restaurants.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-12 text-center">
              <p className="font-display text-2xl font-bold">地图上还没有图钉</p>
              <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-[var(--dim)]">
                刷到想吃的店、朋友推荐的馆子、旅行要打卡的老字号，先收藏进来，
                标上城市和菜系，下次纠结吃什么时翻出来或随机抽一家。
              </p>
              <button
                type="button"
                onClick={openAdd}
                className="mt-5 rounded-full bg-[var(--accent)] px-6 py-2.5 font-semibold text-white"
              >
                收藏第一家店
              </button>
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-10 text-center">
              <p className="font-display text-xl font-bold">这个筛选下没有店</p>
              <p className="mt-1 text-sm text-[var(--dim)]">换个城市或菜系看看，或者清掉筛选。</p>
              {hasFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch("");
                    setCityFilter("");
                    setCuisineFilter("");
                    setTab("all");
                  }}
                  className="mt-4 rounded-full border border-[var(--border)] px-5 py-2 font-medium"
                >
                  清除筛选
                </button>
              )}
            </div>
          ) : grouped ? (
            grouped.map(([city, rows]) => (
              <div key={city} className="mb-7">
                <h2 className="font-display flex items-baseline gap-2 text-xl font-bold">
                  <span aria-hidden="true" className="text-[var(--accent)]">●</span>
                  {city}
                  <span className="text-sm font-normal text-[var(--dim)]">{rows.length} 家</span>
                </h2>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {rows.map((r) => (
                    <RestaurantCard key={r.id} {...cardProps(r)} />
                  ))}
                </div>
              </div>
            ))
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {filtered.map((r) => (
                <RestaurantCard key={r.id} {...cardProps(r)} />
              ))}
            </div>
          )}
        </section>
      </main>

      {/* Form sheet */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-label={editing ? "编辑餐厅" : "收藏餐厅"}
        >
          <form
            onSubmit={submitForm}
            className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-[var(--surface)] p-5 pb-safe sm:rounded-3xl sm:p-6"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl font-bold">
                {editing ? "编辑这家店" : "收藏一家店"}
              </h2>
              <button
                type="button"
                aria-label="关闭"
                onClick={() => setFormOpen(false)}
                className="rounded-full border border-[var(--border)] px-3 py-1 text-lg leading-none"
              >
                ×
              </button>
            </div>

            <div className="mt-4 grid gap-3">
              <Field label="餐厅名 *">
                <input
                  {...FIELDS.addRestaurant.name}
                  aria-label="餐厅名"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="比如：老街称盘麻辣烫"
                  className={inputCls}
                />
              </Field>

              <div className="grid grid-cols-2 gap-2" role="group" aria-label="状态">
                {(
                  [
                    ["want", "想去"],
                    ["visited", "去过"],
                  ] as [Status, string][]
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={form.status === key}
                    onClick={() =>
                      setForm({
                        ...form,
                        status: key,
                        visitedDate:
                          key === "visited" && !form.visitedDate
                            ? todayStr()
                            : form.visitedDate,
                      })
                    }
                    className={`rounded-xl py-2.5 font-semibold ${
                      form.status === key
                        ? key === "want"
                          ? "bg-[var(--accent)] text-white"
                          : "bg-[var(--green)] text-white"
                        : "border border-[var(--border)]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Field label="城市">
                  <input
                    {...FIELDS.addRestaurant.city}
                    aria-label="城市"
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                    placeholder="成都"
                    className={inputCls}
                  />
                </Field>
                <Field label="区域 / 商圈">
                  <input
                    {...FIELDS.addRestaurant.district}
                    aria-label="区域或商圈"
                    value={form.district}
                    onChange={(e) => setForm({ ...form, district: e.target.value })}
                    placeholder="春熙路"
                    className={inputCls}
                  />
                </Field>
              </div>

              <Field label="菜系">
                <input
                  {...FIELDS.addRestaurant.cuisine}
                  aria-label="菜系"
                  value={form.cuisine}
                  onChange={(e) => setForm({ ...form, cuisine: e.target.value })}
                  placeholder="选下面现成的，或自己填"
                  className={inputCls}
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {CUISINE_PRESETS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-pressed={form.cuisine === c}
                      onClick={() => setForm({ ...form, cuisine: c })}
                      className={`rounded-full px-3 py-1 text-sm ${
                        form.cuisine === c
                          ? "bg-[var(--mustard)] font-semibold text-[#221c18]"
                          : "border border-[var(--border)]"
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </Field>

              {form.status === "want" ? (
                <Field label="想吃程度">
                  <div className="grid grid-cols-3 gap-2" role="group" aria-label="想吃程度">
                    {[1, 2, 3].map((p) => (
                      <button
                        key={p}
                        type="button"
                        aria-pressed={form.priority === p}
                        onClick={() => setForm({ ...form, priority: p })}
                        className={`rounded-xl py-2 font-medium ${
                          form.priority === p
                            ? "bg-[var(--accent)] text-white"
                            : "border border-[var(--border)]"
                        }`}
                      >
                        {PRIORITY_LABELS[p]}
                      </button>
                    ))}
                  </div>
                </Field>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="探店日期">
                      <input
                        type="date"
                        aria-label="探店日期"
                        value={form.visitedDate}
                        onChange={(e) => setForm({ ...form, visitedDate: e.target.value })}
                        className={inputCls}
                      />
                    </Field>
                    <Field label="我的评分">
                      <div className="flex items-center gap-1" role="group" aria-label="我的评分">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <button
                            key={n}
                            type="button"
                            aria-label={`打 ${n} 星`}
                            aria-pressed={form.rating === n}
                            onClick={() =>
                              setForm({ ...form, rating: form.rating === n ? 0 : n })
                            }
                            className={`px-1 text-2xl leading-none ${
                              n <= form.rating ? "text-[var(--mustard)]" : "text-[var(--dim)]"
                            }`}
                          >
                            ★
                          </button>
                        ))}
                      </div>
                    </Field>
                  </div>
                  <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={form.revisit}
                      onChange={(e) => setForm({ ...form, revisit: e.target.checked })}
                      className="h-5 w-5 accent-[#4c7a57]"
                    />
                    还想再去（回头客认证）
                  </label>
                </>
              )}

              <div className="grid grid-cols-2 gap-3">
                <Field label="人均（元）">
                  <input
                    {...FIELDS.addRestaurant.pricePerPerson}
                    aria-label="人均消费，元"
                    inputMode="numeric"
                    value={form.price}
                    onChange={(e) => setForm({ ...form, price: e.target.value })}
                    placeholder="120"
                    className={inputCls}
                  />
                </Field>
                <Field label="标签">
                  <input
                    {...FIELDS.addRestaurant.tags}
                    aria-label="标签，用空格分隔"
                    value={form.tags}
                    onChange={(e) => setForm({ ...form, tags: e.target.value })}
                    placeholder="排队王 适合约会"
                    className={inputCls}
                  />
                </Field>
              </div>

              <Field label="招牌菜">
                <input
                  {...FIELDS.addRestaurant.signature}
                  aria-label="招牌菜"
                  value={form.signature}
                  onChange={(e) => setForm({ ...form, signature: e.target.value })}
                  placeholder="冒烤鸭、冰汤圆"
                  className={inputCls}
                />
              </Field>
              <Field label="地址">
                <input
                  {...FIELDS.addRestaurant.address}
                  aria-label="地址"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  placeholder="填了就能一键在地图打开"
                  className={inputCls}
                />
              </Field>
              <Field label="备注">
                <textarea
                  {...FIELDS.addRestaurant.notes}
                  aria-label="备注"
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="谁推荐的、要提前订位、避开周末之类"
                  rows={3}
                  className={`${inputCls} resize-none`}
                />
              </Field>
            </div>

            {formError && (
              <p role="alert" className="mt-3 rounded-xl bg-red-50 px-4 py-2.5 text-sm text-red-700 dark:bg-red-950 dark:text-red-200">
                {formError}
              </p>
            )}

            <div className="mt-5 flex gap-2 pb-2">
              <button
                type="submit"
                disabled={save.isPending}
                className="flex-1 rounded-full bg-[var(--accent)] py-3 font-semibold text-white disabled:opacity-60"
              >
                {save.isPending ? "保存中…" : editing ? "保存修改" : "收藏这家店"}
              </button>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="rounded-full border border-[var(--border)] px-5 py-3 font-medium"
              >
                取消
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );

  function cardProps(r: Restaurant) {
    return {
      r,
      confirmDelete: confirmDeleteId === r.id,
      onEdit: () => openEdit(r),
      onToggleStatus: () =>
        setStatus.mutate({
          id: r.id,
          status: r.status === "want" ? "visited" : "want",
          visitedDate: r.status === "want" ? todayStr() : "",
        }),
      onAskDelete: () => setConfirmDeleteId(r.id),
      onCancelDelete: () => setConfirmDeleteId(null),
      onConfirmDelete: () => remove.mutate(r.id),
      busy: setStatus.isPending || remove.isPending,
    };
  }
}

function statusRank(r: Restaurant): number {
  return r.status === "want" ? 0 : 1;
}

function countBy(values: string[]): [string, number][] {
  const map = new Map<string, number>();
  for (const v of values) {
    if (!v) continue;
    map.set(v, (map.get(v) ?? 0) + 1);
  }
  return [...map.entries()].sort((a, b) => b[1] - a[1]);
}

const inputCls =
  "w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 outline-none focus:border-[var(--accent)]";

function StatChip({ label, value }: { label: string; value: number | string }) {
  return (
    <span className="rounded-full bg-black/45 px-3.5 py-1.5 backdrop-blur-sm">
      {label} <strong className="font-display text-base">{value}</strong>
    </span>
  );
}

function ChipRow({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: [string, number][];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-1.5" aria-label={`按${label}筛选`}>
      <span className="mr-1 text-sm font-medium text-[var(--dim)]">{label}</span>
      <button
        type="button"
        aria-pressed={value === ""}
        onClick={() => onChange("")}
        className={`rounded-full px-3 py-1.5 text-sm ${
          value === ""
            ? "bg-[var(--accent)] font-semibold text-white"
            : "border border-[var(--border)] bg-[var(--surface)]"
        }`}
      >
        全部
      </button>
      {options.map(([name, count]) => (
        <button
          key={name}
          type="button"
          aria-pressed={value === name}
          onClick={() => onChange(value === name ? "" : name)}
          className={`rounded-full px-3 py-1.5 text-sm ${
            value === name
              ? "bg-[var(--accent)] font-semibold text-white"
              : "border border-[var(--border)] bg-[var(--surface)]"
          }`}
        >
          {name} {count}
        </button>
      ))}
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <span className="mb-1.5 block text-sm font-medium text-[var(--dim)]">{label}</span>
      {children}
    </div>
  );
}

function RestaurantCard({
  r,
  confirmDelete,
  onEdit,
  onToggleStatus,
  onAskDelete,
  onCancelDelete,
  onConfirmDelete,
  busy,
}: {
  r: Restaurant;
  confirmDelete: boolean;
  onEdit: () => void;
  onToggleStatus: () => void;
  onAskDelete: () => void;
  onCancelDelete: () => void;
  onConfirmDelete: () => void;
  busy: boolean;
}) {
  const place = [r.city, r.district].filter(Boolean).join(" · ");
  const tags = r.tags.split(/[\s,，、]+/).filter(Boolean);
  return (
    <article className="flex flex-col rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <h3 className="font-display text-lg font-bold leading-snug">{r.name}</h3>
        <span
          className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold text-white ${
            r.status === "want" ? "bg-[var(--accent)]" : "bg-[var(--green)]"
          }`}
        >
          {r.status === "want" ? `想去 · ${PRIORITY_LABELS[r.priority] ?? "想吃"}` : "去过"}
        </span>
      </div>

      <p className="mt-1 text-sm text-[var(--dim)]">
        {[place, r.cuisine].filter(Boolean).join(" · ") || "还没标城市和菜系"}
        {r.pricePerPerson != null && ` · 人均 ¥${r.pricePerPerson}`}
      </p>

      {r.status === "visited" && (
        <p className="mt-1.5 text-sm">
          {r.rating > 0 ? (
            <span className="tracking-wide text-[var(--mustard)]" aria-label={`评分 ${r.rating} 星`}>
              {stars(r.rating)}
            </span>
          ) : (
            <span className="text-[var(--dim)]">还没打分</span>
          )}
          {r.visitedDate && <span className="text-[var(--dim)]"> · {r.visitedDate} 探店</span>}
          {r.revisit && (
            <span className="ml-2 rounded-full bg-[var(--surface-alt)] px-2 py-0.5 text-xs font-medium text-[var(--green)]">
              还想再去
            </span>
          )}
        </p>
      )}

      {r.signature && (
        <p className="mt-2 text-sm">
          <span className="font-medium text-[var(--accent)]">招牌</span> {r.signature}
        </p>
      )}
      {r.address && <p className="mt-1 text-sm text-[var(--dim)]">{r.address}</p>}
      {r.notes && <p className="mt-1.5 text-sm leading-relaxed text-[var(--dim)]">{r.notes}</p>}
      {tags.length > 0 && (
        <p className="mt-2 flex flex-wrap gap-1.5">
          {tags.map((t) => (
            <span key={t} className="rounded-full bg-[var(--surface-alt)] px-2.5 py-0.5 text-xs">
              {t}
            </span>
          ))}
        </p>
      )}

      <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-4">
        <button
          type="button"
          onClick={onToggleStatus}
          disabled={busy}
          className={`rounded-full px-3.5 py-1.5 text-sm font-semibold text-white disabled:opacity-60 ${
            r.status === "want" ? "bg-[var(--green)]" : "bg-[var(--accent)]"
          }`}
        >
          {r.status === "want" ? "吃过了 ✓" : "放回想去"}
        </button>
        <a
          href={mapsUrl(r)}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`在地图打开 ${r.name}`}
          className="rounded-full border border-[var(--border)] px-3.5 py-1.5 text-sm font-medium leading-6"
        >
          在地图打开
        </a>
        <button
          type="button"
          onClick={onEdit}
          aria-label={`编辑 ${r.name}`}
          className="rounded-full border border-[var(--border)] px-3.5 py-1.5 text-sm font-medium"
        >
          编辑
        </button>
        {confirmDelete ? (
          <>
            <button
              type="button"
              onClick={onConfirmDelete}
              disabled={busy}
              className="rounded-full bg-red-600 px-3.5 py-1.5 text-sm font-semibold text-white disabled:opacity-60"
            >
              确认删除
            </button>
            <button
              type="button"
              onClick={onCancelDelete}
              className="rounded-full px-3 py-1.5 text-sm text-[var(--dim)]"
            >
              取消
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={onAskDelete}
            aria-label={`删除 ${r.name}`}
            className="rounded-full px-3 py-1.5 text-sm text-[var(--dim)]"
          >
            删除
          </button>
        )}
      </div>
    </article>
  );
}
