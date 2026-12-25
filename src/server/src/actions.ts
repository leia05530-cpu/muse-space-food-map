import { defineAction, z, type ActionsModule } from "@hatch/space-sdk";
import { desc, eq } from "drizzle-orm";
import * as schema from "./schema";

const restaurantShape = z.object({
  id: z.number(),
  name: z.string(),
  city: z.string(),
  district: z.string(),
  cuisine: z.string(),
  status: z.enum(["want", "visited"]),
  priority: z.number(),
  rating: z.number(),
  pricePerPerson: z.number().nullable(),
  address: z.string(),
  signature: z.string(),
  notes: z.string(),
  tags: z.string(),
  visitedDate: z.string(),
  revisit: z.boolean(),
  createdAt: z.string(),
});

const restaurantInput = {
  name: z.string().trim().min(1, "先填餐厅名").max(60),
  city: z.string().trim().max(30).default(""),
  district: z.string().trim().max(30).default(""),
  cuisine: z.string().trim().max(30).default(""),
  status: z.enum(["want", "visited"]).default("want"),
  priority: z.number().int().min(1).max(3).default(2),
  rating: z.number().int().min(0).max(5).default(0),
  pricePerPerson: z.number().int().min(0).max(100000).nullable().default(null),
  address: z.string().trim().max(120).default(""),
  signature: z.string().trim().max(120).default(""),
  notes: z.string().trim().max(500).default(""),
  tags: z.string().trim().max(120).default(""),
  visitedDate: z
    .string()
    .trim()
    .regex(/^(\d{4}-\d{2}-\d{2})?$/, "日期格式不对")
    .default(""),
  revisit: z.boolean().default(false),
};

type Row = typeof schema.restaurants.$inferSelect;

function toClient(row: Row): z.infer<typeof restaurantShape> {
  return {
    id: row.id,
    name: row.name,
    city: row.city,
    district: row.district,
    cuisine: row.cuisine,
    status: row.status,
    priority: row.priority,
    rating: row.rating,
    pricePerPerson: row.pricePerPerson,
    address: row.address,
    signature: row.signature,
    notes: row.notes,
    tags: row.tags,
    visitedDate: row.visitedDate,
    revisit: row.revisit === 1,
    createdAt: row.createdAt.toISOString(),
  };
}

function toValues(args: z.infer<z.ZodObject<typeof restaurantInput>>) {
  return {
    name: args.name,
    city: args.city,
    district: args.district,
    cuisine: args.cuisine,
    status: args.status,
    priority: args.priority,
    rating: args.status === "visited" ? args.rating : 0,
    pricePerPerson: args.pricePerPerson,
    address: args.address,
    signature: args.signature,
    notes: args.notes,
    tags: args.tags,
    visitedDate: args.status === "visited" ? args.visitedDate : "",
    revisit: args.status === "visited" && args.revisit ? 1 : 0,
    updatedAt: new Date(),
  };
}

export const Actions = {
  listRestaurants: defineAction({
    description: "列出收藏的全部餐厅，最新添加在前。",
    request: z.object({}),
    response: z.object({ restaurants: z.array(restaurantShape) }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.restaurants)
        .orderBy(desc(schema.restaurants.id));
      return { restaurants: rows.map(toClient) };
    },
  }),

  addRestaurant: defineAction({
    description: "收藏一家新餐厅，可标记想去或去过，并填城市、菜系、人均与招牌菜。",
    request: z.object(restaurantInput),
    response: z.object({ restaurant: restaurantShape }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .insert(schema.restaurants)
        .values(toValues(args))
        .returning();
      if (!row) throw new Error("收藏失败，再试一次");
      ctx.invalidateQueries();
      return { restaurant: toClient(row) };
    },
  }),

  updateRestaurant: defineAction({
    description: "修改一家已收藏餐厅的全部信息。",
    request: z.object({ id: z.number().int().positive(), ...restaurantInput }),
    response: z.object({ restaurant: restaurantShape }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const { id, ...rest } = args;
      const [row] = await db
        .update(schema.restaurants)
        .set(toValues(rest))
        .where(eq(schema.restaurants.id, id))
        .returning();
      if (!row) throw new Error("这家餐厅已经不在收藏里了");
      ctx.invalidateQueries();
      return { restaurant: toClient(row) };
    },
  }),

  setStatus: defineAction({
    description: "把一家餐厅在想去和去过之间切换，去过时可带探店日期。",
    request: z.object({
      id: z.number().int().positive(),
      status: z.enum(["want", "visited"]),
      visitedDate: z
        .string()
        .trim()
        .regex(/^(\d{4}-\d{2}-\d{2})?$/, "日期格式不对")
        .default(""),
    }),
    response: z.object({ restaurant: restaurantShape }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [existing] = await db
        .select()
        .from(schema.restaurants)
        .where(eq(schema.restaurants.id, args.id));
      if (!existing) throw new Error("这家餐厅已经不在收藏里了");
      const [row] = await db
        .update(schema.restaurants)
        .set({
          status: args.status,
          visitedDate:
            args.status === "visited"
              ? args.visitedDate || existing.visitedDate
              : "",
          rating: args.status === "visited" ? existing.rating : 0,
          revisit: args.status === "visited" ? existing.revisit : 0,
          updatedAt: new Date(),
        })
        .where(eq(schema.restaurants.id, args.id))
        .returning();
      if (!row) throw new Error("更新失败，再试一次");
      ctx.invalidateQueries();
      return { restaurant: toClient(row) };
    },
  }),

  deleteRestaurant: defineAction({
    description: "从收藏里删除一家餐厅。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.restaurants)
        .where(eq(schema.restaurants.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
