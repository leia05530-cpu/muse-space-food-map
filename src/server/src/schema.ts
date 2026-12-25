import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const restaurants = sqliteTable("restaurants", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  city: text("city").notNull().default(""),
  district: text("district").notNull().default(""),
  cuisine: text("cuisine").notNull().default(""),
  status: text("status", { enum: ["want", "visited"] }).notNull().default("want"),
  priority: integer("priority").notNull().default(2),
  rating: integer("rating").notNull().default(0),
  pricePerPerson: integer("price_per_person"),
  address: text("address").notNull().default(""),
  signature: text("signature").notNull().default(""),
  notes: text("notes").notNull().default(""),
  tags: text("tags").notNull().default(""),
  visitedDate: text("visited_date").notNull().default(""),
  revisit: integer("revisit").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
