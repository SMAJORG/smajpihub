import { createHash, randomBytes } from "crypto";
import { ObjectId } from "mongodb";
import { Request, Response, Router } from "express";
import { resolveCurrentUser } from "../services/auth";
import { createNotification } from "../services/notifications";
import { uploadImageToCloudinary } from "../services/imageStorage";
import { DEFAULT_GROUP_SETTINGS, type GroupMemberDocument } from "../services/groupSchema";

const MAX_GROUP_NAME = 60;
const MAX_GROUP_DESCRIPTION = 240;
const MAX_GROUP_MEMBERS = 100;
const MAX_GROUP_IMAGE_BYTES = 5 * 1024 * 1024;
const GROUP_IMAGE_DATA_PATTERN = /^data:image\/(png|jpe?g|webp);base64,/i;

const displayNameFor = (user: Record<string, any>) =>
  String(user?.displayName || user?.piUsername || user?.username || "SMAJ user").trim();

const serializeDoc = (doc: Record<string, any>) => ({ ...doc, _id: String(doc._id) });

const runInTransaction = async <T>(locals: Record<string, any>, work: (session?: any) => Promise<T>): Promise<T> => {
  if (!locals?.mongoClient?.startSession) return work(undefined);
  const session = locals.mongoClient.startSession();
  try {
    return await session.withTransaction(() => work(session), {
      readConcern: { level: "snapshot" },
      writeConcern: { w: "majority" },
    });
  } finally {
    await session.endSession();
  }
};

export default function mountGroupEndpoints(router: Router) {
  router.get("/", async (req: Request, res: Response) => {
    const user = await resolveCurrentUser(req);
    if (!user) return res.status(401).json({ error: "unauthorized" });
    const groups = await req.app.locals.communityGroupCollection
      .find({ memberIds: user.uid, status: { $ne: "deleted" } })
      .sort({ updatedAt: -1, createdAt: -1 })
      .limit(100)
      .toArray();
    return res.json({ groups: groups.map(serializeDoc) });
  });

  router.post("/", async (req: Request, res: Response) => {
    const user = await resolveCurrentUser(req);
    if (!user) return res.status(401).json({ error: "unauthorized" });
    if (user.blocked) return res.status(403).json({ error: "account_unavailable" });

    const name = String(req.body?.name ?? "").trim();
    const description = String(req.body?.description ?? "").trim();
    if (name.length < 2 || name.length > MAX_GROUP_NAME) {
      return res.status(400).json({
        error: "invalid_group_name",
        message: `Group name must be between 2 and ${MAX_GROUP_NAME} characters.`,
      });
    }
    if (description.length > MAX_GROUP_DESCRIPTION) {
      return res.status(400).json({
        error: "invalid_group_description",
        message: `Description must be ${MAX_GROUP_DESCRIPTION} characters or fewer.`,
      });
    }

    const rawMemberIds = Array.isArray(req.body?.memberIds) ? req.body.memberIds : [];
    const requestedOthers = [...new Set(
      rawMemberIds
        .map((id: unknown) => String(id || "").trim())
        .filter((id: string) => Boolean(id) && id !== user.uid),
    )] as string[];

    if (requestedOthers.length + 1 > MAX_GROUP_MEMBERS) {
      return res.status(400).json({
        error: "too_many_members",
        message: `A group can have at most ${MAX_GROUP_MEMBERS} members.`,
      });
    }

    if (requestedOthers.length) {
      const eligible = await req.app.locals.userCollection
        .find({ uid: { $in: requestedOthers }, blocked: { $ne: true } })
        .project({ uid: 1 })
        .toArray();
      if (eligible.length !== requestedOthers.length) {
        return res.status(400).json({
          error: "invalid_group_members",
          message: "All selected participants must be active registered users.",
        });
      }
    }

    let imageUrl = "";
    const imageDataUrl = typeof req.body?.imageDataUrl === "string" ? req.body.imageDataUrl.trim() : "";
    const rawImageUrl = typeof req.body?.imageUrl === "string" ? req.body.imageUrl.trim() : "";
    if (imageDataUrl) {
      if (!GROUP_IMAGE_DATA_PATTERN.test(imageDataUrl)) {
        return res.status(400).json({
          error: "invalid_group_image",
          message: "Group image must be a PNG, JPG, or WebP file.",
        });
      }
      const bytes = Buffer.from(imageDataUrl.split(",")[1] || "", "base64").length;
      if (bytes > MAX_GROUP_IMAGE_BYTES) {
        return res.status(400).json({
          error: "image_too_large",
          message: "Group image must be 5 MB or smaller.",
        });
      }
      const uploaded = await uploadImageToCloudinary(imageDataUrl, "community-group");
      imageUrl = uploaded.url;
    } else if (rawImageUrl && /^https:\/\//i.test(rawImageUrl)) {
      imageUrl = rawImageUrl.slice(0, 1200);
    }

    const memberIds = [user.uid, ...requestedOthers];
    const now = new Date();
    const creatorName = displayNameFor(user);
    const systemMessageText = `${creatorName} created group "${name}"`;

    const created = await runInTransaction(req.app.locals, async (session) => {
      const opts = session ? { session } : {};
      const groupIdObj = new ObjectId();
      const groupId = String(groupIdObj);
      const conversationIdObj = new ObjectId();
      const conversationId = String(conversationIdObj);
      const systemMessageIdObj = new ObjectId();

      const groupDoc = {
        _id: groupIdObj,
        name,
        description,
        imageUrl,
        creatorId: user.uid,
        memberIds,
        settings: { ...DEFAULT_GROUP_SETTINGS },
        status: "active" as const,
        createdAt: now,
        updatedAt: now,
      };
      await req.app.locals.communityGroupCollection.insertOne(groupDoc, opts);

      const memberDocs: GroupMemberDocument[] = memberIds.map((uid) => ({
        groupId,
        userId: uid,
        role: uid === user.uid ? "admin" : "member",
        status: "active",
        addedBy: user.uid,
        joinedAt: now,
        updatedAt: now,
      }));
      if (req.app.locals.groupMemberCollection) {
        await req.app.locals.groupMemberCollection.insertMany(memberDocs, opts);
      }

      const conversationDoc = {
        _id: conversationIdObj,
        pairKey: `group:${groupId}`,
        contextType: "group",
        groupId,
        groupName: name,
        groupImage: imageUrl,
        buyerId: user.uid,
        sellerId: user.uid,
        participants: memberIds,
        lastMessage: systemMessageText,
        lastMessageId: String(systemMessageIdObj),
        unreadBy: requestedOthers,
        archivedBy: [],
        deletedBy: [],
        createdAt: now,
        updatedAt: now,
      };
      await req.app.locals.conversationCollection.insertOne(conversationDoc, opts);

      const messageDoc = {
        _id: systemMessageIdObj,
        conversationId,
        senderId: user.uid,
        senderName: creatorName,
        message: systemMessageText,
        messageType: "system",
        createdAt: now,
      };
      await req.app.locals.messageCollection.insertOne(messageDoc, opts);

      if (req.app.locals.groupAuditLogCollection) {
        await req.app.locals.groupAuditLogCollection.insertOne({
          groupId,
          actorId: user.uid,
          action: "group_created",
          meta: { name, memberCount: memberIds.length },
          createdAt: now,
        }, opts);
      }

      return { groupDoc, conversationDoc, messageDoc };
    });

    await Promise.all(requestedOthers.map((targetUid) =>
      createNotification(req.app, {
        userId: targetUid,
        actorId: user.uid,
        type: "community_group",
        title: "Added to a group",
        message: `${creatorName} added you to "${name}".`,
        relatedId: String(created.conversationDoc._id),
        actionUrl: `/messages?id=${encodeURIComponent(String(created.conversationDoc._id))}`,
      }).catch((err: unknown) => console.error("Group creation notification failed", err)),
    ));

    return res.status(201).json({
      group: serializeDoc(created.groupDoc),
      conversation: {
        ...serializeDoc(created.conversationDoc),
        participantId: "",
        participantName: name,
        profileImage: imageUrl,
        memberCount: memberIds.length,
        unreadCount: 0,
        online: false,
        typing: false,
        archived: false,
      },
      initialMessage: serializeDoc(created.messageDoc),
    });
  });

  const resolveMembership = async (locals: Record<string, any>, groupIdParam: string, uid: string) => {
    if (!ObjectId.isValid(groupIdParam)) return null;
    const group = await locals.communityGroupCollection.findOne({
      _id: new ObjectId(groupIdParam),
      memberIds: uid,
      status: { $ne: "deleted" },
    });
    if (!group) return null;
    const memberDoc = locals.groupMemberCollection
      ? await locals.groupMemberCollection.findOne({ groupId: String(group._id), userId: uid, status: "active" })
      : null;
    const role = group.creatorId === uid || memberDoc?.role === "admin" ? "admin" : "member";
    return { group, groupId: String(group._id), role };
  };

  const appendSystemMessage = async (locals: Record<string, any>, groupId: string, actor: Record<string, any>, text: string) => {
    const conversation = await locals.conversationCollection.findOne({ pairKey: `group:${groupId}` });
    if (!conversation) return;
    const now = new Date();
    const messageIdObj = new ObjectId();
    await locals.messageCollection.insertOne({
      _id: messageIdObj,
      conversationId: String(conversation._id),
      senderId: actor.uid,
      senderName: displayNameFor(actor),
      message: text,
      messageType: "system",
      createdAt: now,
    });
    await locals.conversationCollection.updateOne(
      { _id: conversation._id },
      { $set: { lastMessage: text, lastMessageId: String(messageIdObj), updatedAt: now } },
    );
  };

  router.get("/:groupId", async (req: Request, res: Response) => {
    const user = await resolveCurrentUser(req);
    if (!user) return res.status(401).json({ error: "unauthorized" });
    const ctx = await resolveMembership(req.app.locals, req.params.groupId, user.uid);
    if (!ctx) return res.status(404).json({ error: "group_not_found" });
    const conversation = await req.app.locals.conversationCollection.findOne({ pairKey: `group:${ctx.groupId}` });
    return res.json({
      group: {
        ...serializeDoc(ctx.group),
        settings: { ...DEFAULT_GROUP_SETTINGS, ...(ctx.group.settings || {}) },
        myRole: ctx.role,
        memberCount: Array.isArray(ctx.group.memberIds) ? ctx.group.memberIds.length : 0,
        conversationId: conversation ? String(conversation._id) : null,
      },
    });
  });

  router.get("/:groupId/members", async (req: Request, res: Response) => {
    const user = await resolveCurrentUser(req);
    if (!user) return res.status(401).json({ error: "unauthorized" });
    const ctx = await resolveMembership(req.app.locals, req.params.groupId, user.uid);
    if (!ctx) return res.status(404).json({ error: "group_not_found" });
    const memberIds: string[] = Array.isArray(ctx.group.memberIds) ? ctx.group.memberIds.map(String) : [];
    const [users, memberRecords] = await Promise.all([
      memberIds.length
        ? req.app.locals.userCollection
          .find({ uid: { $in: memberIds } })
          .project({ uid: 1, displayName: 1, username: 1, piUsername: 1, avatar: 1 })
          .toArray()
        : [],
      req.app.locals.groupMemberCollection
        ? req.app.locals.groupMemberCollection.find({ groupId: ctx.groupId, status: "active" }).toArray()
        : [],
    ]);
    const usersById = new Map<string, any>(users.map((u: any) => [String(u.uid), u]));
    const rolesById = new Map<string, any>(memberRecords.map((m: any) => [String(m.userId), m]));
    const members = memberIds.map((uid) => {
      const u = usersById.get(uid);
      const m = rolesById.get(uid);
      return {
        uid,
        displayName: u ? displayNameFor(u) : "SMAJ user",
        username: u?.username || "",
        piUsername: u?.piUsername || "",
        avatar: u?.avatar || "",
        role: ctx.group.creatorId === uid || m?.role === "admin" ? "admin" : "member",
        isCreator: ctx.group.creatorId === uid,
        joinedAt: m?.joinedAt || ctx.group.createdAt,
      };
    });
    return res.json({ members, myRole: ctx.role });
  });

  router.post("/:groupId/members", async (req: Request, res: Response) => {
    const user = await resolveCurrentUser(req);
    if (!user) return res.status(401).json({ error: "unauthorized" });
    const ctx = await resolveMembership(req.app.locals, req.params.groupId, user.uid);
    if (!ctx) return res.status(404).json({ error: "group_not_found" });
    const settings = { ...DEFAULT_GROUP_SETTINGS, ...(ctx.group.settings || {}) };
    if (settings.onlyAdminsCanAddMembers && ctx.role !== "admin") {
      return res.status(403).json({ error: "forbidden", message: "Only group admins can add participants." });
    }
    const rawIds = Array.isArray(req.body?.memberIds) ? req.body.memberIds : req.body?.userId ? [req.body.userId] : [];
    const requested = [...new Set(rawIds.map((id: unknown) => String(id || "").trim()).filter(Boolean))] as string[];
    if (!requested.length) return res.status(400).json({ error: "invalid_group_members", message: "Select at least one user to add." });
    const currentIds = new Set<string>((ctx.group.memberIds || []).map(String));
    const additions = requested.filter((uid) => !currentIds.has(uid));
    if (!additions.length) return res.status(200).json({ added: [], memberIds: [...currentIds] });
    if (currentIds.size + additions.length > MAX_GROUP_MEMBERS) {
      return res.status(400).json({ error: "too_many_members", message: `A group can have at most ${MAX_GROUP_MEMBERS} members.` });
    }
    const eligible = await req.app.locals.userCollection
      .find({ uid: { $in: additions }, blocked: { $ne: true } })
      .project({ uid: 1, displayName: 1, username: 1, piUsername: 1 })
      .toArray();
    if (eligible.length !== additions.length) {
      return res.status(400).json({ error: "invalid_group_members", message: "All added users must be active registered accounts." });
    }
    const now = new Date();
    const nextMemberIds = [...currentIds, ...additions];
    await req.app.locals.communityGroupCollection.updateOne(
      { _id: ctx.group._id },
      { $set: { memberIds: nextMemberIds, updatedAt: now } },
    );
    if (req.app.locals.groupMemberCollection) {
      await Promise.all(additions.map((uid) =>
        req.app.locals.groupMemberCollection.updateOne(
          { groupId: ctx.groupId, userId: uid },
          { $set: { role: "member", status: "active", addedBy: user.uid, updatedAt: now }, $setOnInsert: { joinedAt: now } },
          { upsert: true },
        ),
      ));
    }
    await req.app.locals.conversationCollection.updateOne(
      { pairKey: `group:${ctx.groupId}` },
      { $set: { participants: nextMemberIds, updatedAt: now } },
    );
    const addedNames = eligible.map((u: any) => displayNameFor(u)).join(", ");
    await appendSystemMessage(req.app.locals, ctx.groupId, user, `${displayNameFor(user)} added ${addedNames}`);
    if (req.app.locals.groupAuditLogCollection) {
      await req.app.locals.groupAuditLogCollection.insertOne({
        groupId: ctx.groupId,
        actorId: user.uid,
        action: "member_added",
        meta: { addedUserIds: additions },
        createdAt: now,
      });
    }
    await Promise.all(additions.map((targetUid) =>
      createNotification(req.app, {
        userId: targetUid,
        actorId: user.uid,
        type: "community_group",
        title: "Added to a group",
        message: `${displayNameFor(user)} added you to "${ctx.group.name}".`,
        relatedId: ctx.groupId,
        actionUrl: `/community/feed?tab=groups`,
      }).catch(() => undefined),
    ));
    return res.status(200).json({ added: additions, memberIds: nextMemberIds });
  });

  router.delete("/:groupId/members/:userId", async (req: Request, res: Response) => {
    const user = await resolveCurrentUser(req);
    if (!user) return res.status(401).json({ error: "unauthorized" });
    const ctx = await resolveMembership(req.app.locals, req.params.groupId, user.uid);
    if (!ctx) return res.status(404).json({ error: "group_not_found" });
    const targetUid = String(req.params.userId || "").trim();
    if (!targetUid || targetUid === ctx.group.creatorId) {
      return res.status(400).json({ error: "cannot_remove_creator", message: "The group creator cannot be removed." });
    }
    if (ctx.role !== "admin" && targetUid !== user.uid) {
      return res.status(403).json({ error: "forbidden", message: "Only group admins can remove other participants." });
    }
    const now = new Date();
    const nextMemberIds = (ctx.group.memberIds || []).map(String).filter((uid: string) => uid !== targetUid);
    await req.app.locals.communityGroupCollection.updateOne(
      { _id: ctx.group._id },
      { $set: { memberIds: nextMemberIds, updatedAt: now } },
    );
    if (req.app.locals.groupMemberCollection) {
      await req.app.locals.groupMemberCollection.updateOne(
        { groupId: ctx.groupId, userId: targetUid },
        { $set: { status: targetUid === user.uid ? "left" : "removed", updatedAt: now } },
      );
    }
    await req.app.locals.conversationCollection.updateOne(
      { pairKey: `group:${ctx.groupId}` },
      { $set: { participants: nextMemberIds, updatedAt: now } },
    );
    const targetUser = await req.app.locals.userCollection.findOne({ uid: targetUid });
    const targetName = targetUser ? displayNameFor(targetUser) : "A member";
    await appendSystemMessage(
      req.app.locals,
      ctx.groupId,
      user,
      targetUid === user.uid ? `${displayNameFor(user)} left` : `${displayNameFor(user)} removed ${targetName}`,
    );
    if (req.app.locals.groupAuditLogCollection) {
      await req.app.locals.groupAuditLogCollection.insertOne({
        groupId: ctx.groupId,
        actorId: user.uid,
        action: targetUid === user.uid ? "member_left" : "member_removed",
        targetId: targetUid,
        createdAt: now,
      });
    }
    return res.status(200).json({ removed: targetUid, memberIds: nextMemberIds });
  });

  router.post("/:groupId/leave", async (req: Request, res: Response) => {
    const user = await resolveCurrentUser(req);
    if (!user) return res.status(401).json({ error: "unauthorized" });
    const ctx = await resolveMembership(req.app.locals, req.params.groupId, user.uid);
    if (!ctx) return res.status(404).json({ error: "group_not_found" });
    const now = new Date();
    const nextMemberIds = (ctx.group.memberIds || []).map(String).filter((uid: string) => uid !== user.uid);
    const nextCreatorId = ctx.group.creatorId === user.uid ? (nextMemberIds[0] || user.uid) : ctx.group.creatorId;
    await req.app.locals.communityGroupCollection.updateOne(
      { _id: ctx.group._id },
      { $set: { memberIds: nextMemberIds, creatorId: nextCreatorId, updatedAt: now } },
    );
    if (req.app.locals.groupMemberCollection) {
      await req.app.locals.groupMemberCollection.updateOne(
        { groupId: ctx.groupId, userId: user.uid },
        { $set: { status: "left", updatedAt: now } },
      );
      if (ctx.group.creatorId === user.uid && nextMemberIds[0]) {
        await req.app.locals.groupMemberCollection.updateOne(
          { groupId: ctx.groupId, userId: nextMemberIds[0] },
          { $set: { role: "admin", updatedAt: now } },
        );
      }
    }
    await req.app.locals.conversationCollection.updateOne(
      { pairKey: `group:${ctx.groupId}` },
      { $set: { participants: nextMemberIds, updatedAt: now } },
    );
    await appendSystemMessage(req.app.locals, ctx.groupId, user, `${displayNameFor(user)} left`);
    if (req.app.locals.groupAuditLogCollection) {
      await req.app.locals.groupAuditLogCollection.insertOne({
        groupId: ctx.groupId,
        actorId: user.uid,
        action: "member_left",
        targetId: user.uid,
        createdAt: now,
      });
    }
    return res.status(200).json({ left: true, groupId: ctx.groupId, nextCreatorId });
  });

  router.patch("/:groupId", async (req: Request, res: Response) => {
    const user = await resolveCurrentUser(req);
    if (!user) return res.status(401).json({ error: "unauthorized" });
    const ctx = await resolveMembership(req.app.locals, req.params.groupId, user.uid);
    if (!ctx) return res.status(404).json({ error: "group_not_found" });

    const currentSettings = { ...DEFAULT_GROUP_SETTINGS, ...(ctx.group.settings || {}) };
    const hasInfoUpdate = req.body?.name !== undefined || req.body?.description !== undefined || req.body?.imageDataUrl !== undefined || req.body?.imageUrl !== undefined;
    const hasSettingsUpdate = req.body?.settings && typeof req.body.settings === "object";

    if (hasInfoUpdate && currentSettings.onlyAdminsCanEditInfo && ctx.role !== "admin") {
      return res.status(403).json({ error: "forbidden", message: "Only group admins can edit group information." });
    }
    if (hasSettingsUpdate && ctx.role !== "admin") {
      return res.status(403).json({ error: "forbidden", message: "Only group admins can change group permissions." });
    }

    const updates: Record<string, any> = {};
    const convUpdates: Record<string, any> = {};

    if (req.body?.name !== undefined) {
      const name = String(req.body.name || "").trim();
      if (name.length < 2 || name.length > MAX_GROUP_NAME) {
        return res.status(400).json({ error: "invalid_group_name", message: `Group name must be between 2 and ${MAX_GROUP_NAME} characters.` });
      }
      updates.name = name;
      convUpdates.groupName = name;
    }

    if (req.body?.description !== undefined) {
      const description = String(req.body.description || "").trim();
      if (description.length > MAX_GROUP_DESCRIPTION) {
        return res.status(400).json({ error: "invalid_group_description", message: `Description must be ${MAX_GROUP_DESCRIPTION} characters or fewer.` });
      }
      updates.description = description;
    }

    if (typeof req.body?.imageDataUrl === "string" && req.body.imageDataUrl.trim()) {
      const imageDataUrl = req.body.imageDataUrl.trim();
      if (!GROUP_IMAGE_DATA_PATTERN.test(imageDataUrl)) {
        return res.status(400).json({ error: "invalid_group_image", message: "Group image must be a PNG, JPG, or WebP file." });
      }
      const bytes = Buffer.from(imageDataUrl.split(",")[1] || "", "base64").length;
      if (bytes > MAX_GROUP_IMAGE_BYTES) {
        return res.status(400).json({ error: "image_too_large", message: "Group image must be 5 MB or smaller." });
      }
      const uploaded = await uploadImageToCloudinary(imageDataUrl, "community-group");
      updates.imageUrl = uploaded.url;
      convUpdates.groupImage = uploaded.url;
    } else if (req.body?.imageUrl === "") {
      updates.imageUrl = "";
      convUpdates.groupImage = "";
    }

    if (hasSettingsUpdate) {
      const nextSettings = {
        onlyAdminsCanSend: typeof req.body.settings.onlyAdminsCanSend === "boolean" ? req.body.settings.onlyAdminsCanSend : currentSettings.onlyAdminsCanSend,
        onlyAdminsCanEditInfo: typeof req.body.settings.onlyAdminsCanEditInfo === "boolean" ? req.body.settings.onlyAdminsCanEditInfo : currentSettings.onlyAdminsCanEditInfo,
        onlyAdminsCanAddMembers: typeof req.body.settings.onlyAdminsCanAddMembers === "boolean" ? req.body.settings.onlyAdminsCanAddMembers : currentSettings.onlyAdminsCanAddMembers,
      };
      updates.settings = nextSettings;
    }

    if (!Object.keys(updates).length) {
      return res.json({ group: { ...serializeDoc(ctx.group), settings: currentSettings, myRole: ctx.role } });
    }

    const now = new Date();
    updates.updatedAt = now;
    await req.app.locals.communityGroupCollection.updateOne({ _id: ctx.group._id }, { $set: updates });
    await req.app.locals.conversationCollection.updateOne(
      { pairKey: `group:${ctx.groupId}` },
      { $set: { ...convUpdates, updatedAt: now } },
    );

    if (updates.name && updates.name !== ctx.group.name) {
      await appendSystemMessage(req.app.locals, ctx.groupId, user, `${displayNameFor(user)} changed the group name to "${updates.name}"`);
    } else if (hasSettingsUpdate) {
      await appendSystemMessage(req.app.locals, ctx.groupId, user, `${displayNameFor(user)} updated group settings`);
    }

    if (req.app.locals.groupAuditLogCollection) {
      await req.app.locals.groupAuditLogCollection.insertOne({
        groupId: ctx.groupId,
        actorId: user.uid,
        action: hasSettingsUpdate && !hasInfoUpdate ? "settings_updated" : "group_updated",
        meta: { fields: Object.keys(updates).filter((k) => k !== "updatedAt") },
        createdAt: now,
      });
    }

    const merged = { ...ctx.group, ...updates, settings: updates.settings || currentSettings };
    return res.json({
      group: {
        ...serializeDoc(merged),
        myRole: ctx.role,
        memberCount: Array.isArray(merged.memberIds) ? merged.memberIds.length : 0,
      },
    });
  });

  router.patch("/:groupId/members/:userId", async (req: Request, res: Response) => {
    const user = await resolveCurrentUser(req);
    if (!user) return res.status(401).json({ error: "unauthorized" });
    const ctx = await resolveMembership(req.app.locals, req.params.groupId, user.uid);
    if (!ctx) return res.status(404).json({ error: "group_not_found" });
    if (ctx.role !== "admin") {
      return res.status(403).json({ error: "forbidden", message: "Only group admins can change member roles." });
    }
    const targetUid = String(req.params.userId || "").trim();
    const role = req.body?.role === "admin" ? "admin" : req.body?.role === "member" ? "member" : null;
    if (!role) return res.status(400).json({ error: "invalid_role", message: "Role must be admin or member." });
    if (!targetUid || !(ctx.group.memberIds || []).map(String).includes(targetUid)) {
      return res.status(404).json({ error: "member_not_found" });
    }
    if (targetUid === ctx.group.creatorId && role === "member") {
      return res.status(400).json({ error: "cannot_demote_creator", message: "The group creator cannot be demoted." });
    }
    const now = new Date();
    if (req.app.locals.groupMemberCollection) {
      await req.app.locals.groupMemberCollection.updateOne(
        { groupId: ctx.groupId, userId: targetUid },
        { $set: { role, status: "active", updatedAt: now }, $setOnInsert: { addedBy: user.uid, joinedAt: now } },
        { upsert: true },
      );
    }
    const targetUser = await req.app.locals.userCollection.findOne({ uid: targetUid });
    const targetName = targetUser ? displayNameFor(targetUser) : "Member";
    await appendSystemMessage(
      req.app.locals,
      ctx.groupId,
      user,
      role === "admin" ? `${displayNameFor(user)} made ${targetName} an admin` : `${displayNameFor(user)} removed admin role from ${targetName}`,
    );
    if (req.app.locals.groupAuditLogCollection) {
      await req.app.locals.groupAuditLogCollection.insertOne({
        groupId: ctx.groupId,
        actorId: user.uid,
        action: "role_changed",
        targetId: targetUid,
        meta: { role },
        createdAt: now,
      });
    }
    return res.json({ userId: targetUid, role });
  });

  router.post("/:groupId/invitations", async (req: Request, res: Response) => {
    const user = await resolveCurrentUser(req);
    if (!user) return res.status(401).json({ error: "unauthorized" });
    const ctx = await resolveMembership(req.app.locals, req.params.groupId, user.uid);
    if (!ctx) return res.status(404).json({ error: "group_not_found" });
    if (ctx.role !== "admin") {
      return res.status(403).json({ error: "forbidden", message: "Only group admins can create invitation links." });
    }
    if (!req.app.locals.groupInvitationCollection) {
      return res.status(503).json({ error: "invitations_unavailable" });
    }
    const token = randomBytes(24).toString("base64url");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const hours = Math.max(1, Math.min(720, Number(req.body?.expiresInHours) || 168));
    const maxUsesRaw = req.body?.maxUses !== undefined ? Number(req.body.maxUses) : null;
    const maxUses = maxUsesRaw && Number.isFinite(maxUsesRaw) && maxUsesRaw > 0 ? Math.floor(maxUsesRaw) : null;
    const now = new Date();
    const expiresAt = new Date(now.getTime() + hours * 3600 * 1000);
    const inviteDoc = {
      groupId: ctx.groupId,
      tokenHash,
      createdBy: user.uid,
      maxUses,
      usedCount: 0,
      expiresAt,
      revokedAt: null,
      revokedBy: null,
      createdAt: now,
    };
    const inserted = await req.app.locals.groupInvitationCollection.insertOne(inviteDoc);
    if (req.app.locals.groupAuditLogCollection) {
      await req.app.locals.groupAuditLogCollection.insertOne({
        groupId: ctx.groupId,
        actorId: user.uid,
        action: "invite_created",
        targetId: String(inserted.insertedId),
        meta: { expiresAt, maxUses },
        createdAt: now,
      });
    }
    return res.status(201).json({
      invitation: {
        _id: String(inserted.insertedId),
        groupId: ctx.groupId,
        expiresAt,
        maxUses,
        usedCount: 0,
        createdAt: now,
      },
      token,
    });
  });

  router.delete("/:groupId/invitations/:invitationId", async (req: Request, res: Response) => {
    const user = await resolveCurrentUser(req);
    if (!user) return res.status(401).json({ error: "unauthorized" });
    const ctx = await resolveMembership(req.app.locals, req.params.groupId, user.uid);
    if (!ctx) return res.status(404).json({ error: "group_not_found" });
    if (ctx.role !== "admin") {
      return res.status(403).json({ error: "forbidden", message: "Only group admins can revoke invitation links." });
    }
    if (!ObjectId.isValid(req.params.invitationId)) {
      return res.status(404).json({ error: "invitation_not_found" });
    }
    const now = new Date();
    const result = await req.app.locals.groupInvitationCollection.updateOne(
      { _id: new ObjectId(req.params.invitationId), groupId: ctx.groupId, revokedAt: null },
      { $set: { revokedAt: now, revokedBy: user.uid } },
    );
    if (!result.matchedCount) return res.status(404).json({ error: "invitation_not_found" });
    if (req.app.locals.groupAuditLogCollection) {
      await req.app.locals.groupAuditLogCollection.insertOne({
        groupId: ctx.groupId,
        actorId: user.uid,
        action: "invite_revoked",
        targetId: req.params.invitationId,
        createdAt: now,
      });
    }
    return res.json({ revoked: true, invitationId: req.params.invitationId });
  });

  router.post("/join/:token", async (req: Request, res: Response) => {
    const user = await resolveCurrentUser(req);
    if (!user) return res.status(401).json({ error: "unauthorized" });
    if (user.blocked) return res.status(403).json({ error: "account_unavailable" });
    const token = String(req.params.token || "").trim();
    if (!token || token.length < 16 || !req.app.locals.groupInvitationCollection) {
      return res.status(400).json({ error: "invalid_invitation", message: "Invalid invitation link." });
    }
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const invite = await req.app.locals.groupInvitationCollection.findOne({ tokenHash });
    if (!invite || invite.revokedAt) {
      return res.status(404).json({ error: "invalid_invitation", message: "Invitation link is invalid or revoked." });
    }
    if (invite.expiresAt && new Date(invite.expiresAt).getTime() < Date.now()) {
      return res.status(410).json({ error: "invitation_expired", message: "Invitation link has expired." });
    }
    if (invite.maxUses && Number(invite.usedCount || 0) >= Number(invite.maxUses)) {
      return res.status(410).json({ error: "invitation_exhausted", message: "Invitation link has reached its usage limit." });
    }
    if (!ObjectId.isValid(invite.groupId)) return res.status(404).json({ error: "group_not_found" });
    const group = await req.app.locals.communityGroupCollection.findOne({ _id: new ObjectId(invite.groupId), status: { $ne: "deleted" } });
    if (!group) return res.status(404).json({ error: "group_not_found" });
    const conversation = await req.app.locals.conversationCollection.findOne({ pairKey: `group:${invite.groupId}` });
    const currentIds = new Set<string>((group.memberIds || []).map(String));
    if (currentIds.has(user.uid)) {
      return res.json({ joined: true, alreadyMember: true, groupId: invite.groupId, conversationId: conversation ? String(conversation._id) : null });
    }
    if (currentIds.size >= MAX_GROUP_MEMBERS) {
      return res.status(400).json({ error: "too_many_members", message: `A group can have at most ${MAX_GROUP_MEMBERS} members.` });
    }
    const now = new Date();
    const nextMemberIds = [...currentIds, user.uid];
    await req.app.locals.communityGroupCollection.updateOne({ _id: group._id }, { $set: { memberIds: nextMemberIds, updatedAt: now } });
    if (req.app.locals.groupMemberCollection) {
      await req.app.locals.groupMemberCollection.updateOne(
        { groupId: invite.groupId, userId: user.uid },
        { $set: { role: "member", status: "active", addedBy: invite.createdBy, updatedAt: now }, $setOnInsert: { joinedAt: now } },
        { upsert: true },
      );
    }
    await req.app.locals.conversationCollection.updateOne(
      { pairKey: `group:${invite.groupId}` },
      { $set: { participants: nextMemberIds, updatedAt: now } },
    );
    await req.app.locals.groupInvitationCollection.updateOne(
      { _id: invite._id },
      { $inc: { usedCount: 1 } },
    );
    await appendSystemMessage(req.app.locals, invite.groupId, user, `${displayNameFor(user)} joined using an invite link`);
    if (req.app.locals.groupAuditLogCollection) {
      await req.app.locals.groupAuditLogCollection.insertOne({
        groupId: invite.groupId,
        actorId: user.uid,
        action: "invite_joined",
        targetId: String(invite._id),
        createdAt: now,
      });
    }
    return res.json({ joined: true, groupId: invite.groupId, conversationId: conversation ? String(conversation._id) : null });
  });
}
