import { pgTable, text, timestamp, serial, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const feedbackTable = pgTable("feedback", {
  id: serial("id").primaryKey(),
  reportId: text("report_id").notNull(),
  originalDiagnosis: text("original_diagnosis").notNull(),
  doctorCorrection: text("doctor_correction"),
  doctorNotes: text("doctor_notes"),
  imageHash: text("image_hash"),
  status: text("status").default("pending"), // 'pending', 'reviewed', 'retrained'
  metadata: jsonb("metadata"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertFeedbackSchema = createInsertSchema(feedbackTable).omit({ id: true, createdAt: true });
export type InsertFeedback = z.infer<typeof insertFeedbackSchema>;
export type Feedback = typeof feedbackTable.$inferSelect;
