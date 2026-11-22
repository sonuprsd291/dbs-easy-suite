import db, { getDb, type FullLead } from "@/lib/db";

/** Only signed-in, interactive CRM routes call these functions. Inbound intake and automations use db.lead. */
function record(actorId: string, before: FullLead | null, after: FullLead) {
  const insert = getDb().prepare("INSERT INTO ManualLeadEvent (leadId, actorId, kind, assigneeId, value, createdAt) VALUES (?, ?, ?, ?, ?, ?)");
  const at = after.updatedAt;

  if (!before) insert.run(after.id, actorId, "created", null, null, at);
  if ((before?.assignedTo ?? null) !== after.assignedTo) {
    insert.run(after.id, actorId, "assigned", after.assignedTo, null, at);
  }
  if (before?.stageId === after.stageId) return;
  const previousType = before ? db.stage.findById(before.stageId)?.type : null;
  const nextType = db.stage.findById(after.stageId)?.type;
  if (previousType === nextType) return;
  if (nextType === "won" || nextType === "lost") {
    insert.run(after.id, actorId, nextType, null, nextType === "won" ? after.value : null, at);
  } else if (previousType === "won" || previousType === "lost") {
    insert.run(after.id, actorId, "reopened", null, null, at);
  }
}

export const manualLead = {
  create(actorId: string, data: Parameters<typeof db.lead.create>[0]) {
    return getDb().transaction(() => {
      const lead = db.lead.create(data);
      record(actorId, null, lead);
      return lead;
    }).immediate();
  },

  update(actorId: string, id: string, data: Parameters<typeof db.lead.update>[1]) {
    return getDb().transaction(() => {
      const before = db.lead.findById(id);
      const updated = db.lead.update(id, data);
      if (before && updated) record(actorId, before, updated);
      return updated;
    }).immediate();
  },

  reassignAll(actorId: string, from: string, to: string | null) {
    return getDb().transaction(() => {
      if (from !== to) getDb().prepare(`
        INSERT INTO ManualLeadEvent (leadId, actorId, kind, assigneeId, createdAt)
        SELECT id, ?, 'assigned', ?, ? FROM Lead WHERE assignedTo = ?
      `).run(actorId, to, new Date().toISOString(), from);
      return db.lead.reassignAll(from, to);
    }).immediate();
  },
};
