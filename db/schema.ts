import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const notes = sqliteTable(
  "notes",
  {
    ownerId: text("owner_id").notNull(),
    id: text("id").notNull(),
    title: text("title").notNull(),
    content: text("content").notNull(),
    version: integer("version").notNull(),
    deletedAt: text("deleted_at"),
    updatedAt: text("updated_at").notNull(),
    updatedByDevice: text("updated_by_device").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.ownerId, table.id] }),
    index("idx_notes_owner_deleted").on(table.ownerId, table.deletedAt),
  ],
);

export const noteVersions = sqliteTable(
  "note_versions",
  {
    seq: integer("seq").primaryKey({ autoIncrement: true }),
    ownerId: text("owner_id").notNull(),
    noteId: text("note_id").notNull(),
    version: integer("version").notNull(),
    title: text("title").notNull(),
    content: text("content").notNull(),
    deleted: integer("deleted", { mode: "boolean" }).notNull(),
    createdAt: text("created_at").notNull(),
    deviceId: text("device_id").notNull(),
  },
  (table) => [
    uniqueIndex("idx_note_versions_owner_note_version").on(table.ownerId, table.noteId, table.version),
    index("idx_note_versions_owner_note_seq").on(table.ownerId, table.noteId, table.seq),
  ],
);

export const syncOperations = sqliteTable(
  "sync_operations",
  {
    ownerId: text("owner_id").notNull(),
    operationId: text("operation_id").notNull(),
    noteId: text("note_id").notNull(),
    resultJson: text("result_json").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.ownerId, table.operationId] }),
    index("idx_sync_operations_owner_created").on(table.ownerId, table.createdAt),
  ],
);
